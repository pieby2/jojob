"""
directories.py — ₹0/month Live Directories & Public Email Enrichment:
1. YC Summer 2026 Startups & Real Founders (yc-oss.github.io + ycombinator.com/companies/{slug})
2. AI Startup Directory (1,200+ real AI/ML/CV/GenAI startups via yc-oss.github.io tags + recent batches)
3. Public Website Founder Email Scanner + 4-step free waterfall (scraped -> pattern_reuse -> capped APIs -> mx_guess)
4. AI Research Directory (100 real AI/CV/Edge/Medical/ML researchers at labs abroad via OpenAlex + optional public-page apply instructions)

Ethical & accuracy rules:
- Only uses public APIs & publicly published emails.
- Never invents emails or marks guessed emails as verified.
- All diagnostic logs go to sys.stderr so --json stdout stays 100% pure JSON.
"""

import os
import re
import sys
import json
import argparse
import urllib.parse
from contextlib import redirect_stdout
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from config import PROOF_POINTS
from email_finder import resolve_contacts_emails, scrape_emails_from_text, check_mx_record, infer_email_pattern
from db import OutreachDB

DIRECTORIES_FILE = PIPELINE_DIR.parent / "data" / "directories.json"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/json,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

OPENALEX_HEADERS = {
    "User-Agent": "OutreachRadar/1.0 (https://github.com/pieby2; mailto:prakharpragyan1000@gmail.com)",
}

BAD_EMAIL_SUBSTRINGS = (
    ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js",
    "sentry.io", "wixpress.com", "example.com", "domain.com", "email.com",
    "yoursite.com", "schema.org", "w3.org", "cloudflare", "amazonaws.com",
    "privacy@", "legal@", "security@", "abuse@", "dmca@", "compliance@",
    "noreply@", "no-reply@", "donotreply@", "postmaster@", "webmaster@",
    "mailer-daemon@", "billing@", "accounting@", "press@", "media@",
    "support@", "help@", "info@", "sales@", "marketing@", "feedback@",
    "unsubscribe@", "notifications@", "admin@",
)

AI_TAG_URLS = [
    "https://yc-oss.github.io/api/tags/artificial-intelligence.json",
    "https://yc-oss.github.io/api/tags/generative-ai.json",
    "https://yc-oss.github.io/api/tags/machine-learning.json",
    "https://yc-oss.github.io/api/tags/computer-vision.json",
]

RECENT_BATCH_URLS = [
    ("Summer 2026", "https://yc-oss.github.io/api/batches/summer-2026.json"),
    ("Spring 2026", "https://yc-oss.github.io/api/batches/spring-2026.json"),
    ("Winter 2026", "https://yc-oss.github.io/api/batches/winter-2026.json"),
    ("Fall 2025", "https://yc-oss.github.io/api/batches/fall-2025.json"),
    ("Summer 2025", "https://yc-oss.github.io/api/batches/summer-2025.json"),
]

RESEARCH_TOPICS = [
    ("Edge AI & Quantization", "edge computer vision quantization inference"),
    ("Medical Imaging", "medical image fusion segmentation CT MRI deep learning"),
    ("3D Perception & Vision", "3D hand tracking pose estimation computer vision"),
    ("Voice & Speech AI", "low-resource speech recognition multilingual ASR"),
    ("Robotics & Autonomy", "vision language action robotics perception"),
    ("Efficient LLMs & Agents", "efficient language model pruning inference agents"),
    ("Time-Series & State-Space ML", "mamba state space time series forecasting"),
]


def _extract_domain(url: str) -> str:
    if not url:
        return ""
    u = str(url).strip()
    if not u.startswith(("http://", "https://")):
        u = "https://" + u
    try:
        host = urllib.parse.urlparse(u).netloc.lower()
        return host.removeprefix("www.")
    except Exception:
        return ""


def _pick_proof_hook(blob: str) -> str:
    b = (blob or "").lower()
    best = PROOF_POINTS[0]
    best_hits = -1
    for p in PROOF_POINTS:
        hits = sum(1 for kw in p["keywords"] if kw in b)
        if hits > best_hits:
            best_hits = hits
            best = p
    return best["short_hook"]


def _normalize_yc_company(c: dict) -> dict:
    website = (c.get("website") or "").strip()
    domain = _extract_domain(website)
    slug = (c.get("slug") or "").strip()
    one_liner = (c.get("one_liner") or "").strip()
    long_desc = (c.get("long_description") or "").strip()
    logo = (c.get("small_logo_thumb_url") or "").strip()
    if logo.startswith("/"):
        logo = ""
    return {
        "id": str(c.get("id") or slug),
        "name": (c.get("name") or slug).strip(),
        "slug": slug,
        "batch": (c.get("batch") or "").strip(),
        "website": website,
        "domain": domain,
        "one_liner": one_liner,
        "long_description": long_desc[:600],
        "team_size": c.get("team_size") or 0,
        "is_hiring": bool(c.get("isHiring")),
        "locations": (c.get("all_locations") or "").strip(),
        "industry": (c.get("industry") or "").strip(),
        "subindustry": (c.get("subindustry") or "").strip(),
        "tags": (c.get("tags") or [])[:8],
        "yc_url": (c.get("url") or f"https://www.ycombinator.com/companies/{slug}").strip(),
        "logo_url": logo,
        "matched_proof_hook": _pick_proof_hook(f"{one_liner} {long_desc} {' '.join(c.get('tags') or [])}"),
    }


def _clean_public_emails(raw_emails: list, target_domain: str = "") -> list:
    out = []
    seen = set()
    dom = (target_domain or "").lower().removeprefix("www.")
    for e in raw_emails:
        em = str(e or "").strip().lower().strip(".,;:<>\"'()[]{}")
        if "@" not in em or len(em) > 90:
            continue
        if any(bad in em for bad in BAD_EMAIL_SUBSTRINGS):
            continue
        if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$", em):
            continue
        if em not in seen:
            seen.add(em)
            out.append(em)
    # Prioritize emails matching the company's own domain
    if dom:
        out.sort(key=lambda x: (0 if x.endswith("@" + dom) or x.endswith("." + dom) else 1, x))
    return out


def scrape_public_site_emails(website: str, timeout: int = 5) -> list:
    """Best-effort scrape of publicly published emails on a startup's public pages."""
    if not website:
        return []
    base = website.strip()
    if not base.startswith(("http://", "https://")):
        base = "https://" + base
    base = base.rstrip("/")
    dom = _extract_domain(base)
    if not dom:
        return []

    found = []
    paths = ["", "/contact", "/about", "/team"]
    for p in paths:
        if len(found) >= 5:
            break
        url = f"{base}{p}"
        try:
            r = requests.get(url, headers=HEADERS, timeout=timeout, allow_redirects=True)
            if r.status_code >= 400 or "text/html" not in (r.headers.get("content-type") or "").lower():
                continue
            html = r.text[:250000]
            soup = BeautifulSoup(html, "html.parser")
            for a in soup.select('a[href^="mailto:"]'):
                href = (a.get("href") or "").replace("mailto:", "").split("?")[0]
                found.extend(scrape_emails_from_text(href))
            text = soup.get_text(" ", strip=True)
            found.extend(scrape_emails_from_text(text))
            cleaned = _clean_public_emails(found, dom)
            if any(em.endswith("@" + dom) for em in cleaned):
                return cleaned
        except Exception:
            continue
    return _clean_public_emails(found, dom)


def fetch_yc_company_founders(slug: str, timeout: int = 8) -> list:
    """Fetch public founder names, titles, LinkedIn & X links from ycombinator.com/companies/{slug}."""
    if not slug:
        return []
    url = f"https://www.ycombinator.com/companies/{slug}"
    try:
        r = requests.get(url, headers=HEADERS, timeout=timeout)
        if r.status_code >= 400:
            return []
        soup = BeautifulSoup(r.text, "html.parser")
        dp = soup.find(attrs={"data-page": True})
        if not dp:
            return []
        obj = json.loads(dp["data-page"])
        co = obj.get("props", {}).get("company", {})
        founders = []
        for f in (co.get("founders") or [])[:4]:
            full_name = (f.get("full_name") or "").strip()
            if not full_name:
                continue
            founders.append({
                "name": full_name,
                "role": (f.get("title") or "Founder").strip(),
                "linkedin_url": (f.get("linkedin_url") or "").strip(),
                "twitter_url": (f.get("twitter_url") or "").strip(),
            })
        return founders
    except Exception as e:
        print(f"[directories] YC founders fetch notice ({slug}): {e}", file=sys.stderr)
        return []


def load_directories() -> dict:
    if DIRECTORIES_FILE.exists():
        try:
            data = json.loads(DIRECTORIES_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data.setdefault("yc_s26", [])
                data.setdefault("ai_startups", [])
                data.setdefault("founder_contacts", [])
                data.setdefault("researchers", [])
                data.setdefault("last_synced", {})
                return data
        except Exception:
            pass
    return {
        "yc_s26": [],
        "ai_startups": [],
        "founder_contacts": [],
        "researchers": [],
        "last_synced": {},
    }


def save_directories(data: dict):
    DIRECTORIES_FILE.parent.mkdir(parents=True, exist_ok=True)
    DIRECTORIES_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def sync_yc_summer_2026(data: dict) -> int:
    url = "https://yc-oss.github.io/api/batches/summer-2026.json"
    r = requests.get(url, headers=HEADERS, timeout=20)
    r.raise_for_status()
    raw = r.json()
    companies = [_normalize_yc_company(c) for c in raw if isinstance(c, dict)]
    # Sort hiring first, then AI-related, then name
    def _sort_key(c):
        blob = f"{c['one_liner']} {c['industry']} {c['subindustry']} {' '.join(c['tags'])}".lower()
        is_ai = any(k in blob for k in ("ai", "artificial intelligence", "machine learning", "llm", "vision", "robot", "voice", "agent"))
        return (0 if c["is_hiring"] else 1, 0 if is_ai else 1, c["name"].lower())
    companies.sort(key=_sort_key)
    data["yc_s26"] = companies
    data["last_synced"]["yc_s26"] = datetime.now(timezone.utc).isoformat()
    print(f"[directories] Synced {len(companies)} YC Summer 2026 startups.", file=sys.stderr)
    return len(companies)


def sync_ai_startups(data: dict) -> int:
    by_slug = {}
    for url in AI_TAG_URLS:
        try:
            r = requests.get(url, headers=HEADERS, timeout=20)
            if r.status_code != 200:
                continue
            for c in r.json():
                if not isinstance(c, dict):
                    continue
                norm = _normalize_yc_company(c)
                if norm["slug"]:
                    by_slug[norm["slug"]] = norm
        except Exception as e:
            print(f"[directories] Warning fetching AI tag {url}: {e}", file=sys.stderr)

    # Also include recent 2025-2026 AI-tagged startups from batch feeds
    for batch_label, url in RECENT_BATCH_URLS:
        try:
            r = requests.get(url, headers=HEADERS, timeout=20)
            if r.status_code != 200:
                continue
            for c in r.json():
                if not isinstance(c, dict):
                    continue
                blob = f"{c.get('one_liner','')} {c.get('long_description','')} {c.get('industry','')} {c.get('subindustry','')} {' '.join(c.get('tags') or [])}".lower()
                if any(k in blob for k in ("artificial intelligence", "machine learning", "generative ai", "computer vision", "llm", "voice ai", "robotics", "agentic", " ai ", "ai-powered", "ai native")):
                    norm = _normalize_yc_company(c)
                    if norm["slug"]:
                        by_slug[norm["slug"]] = norm
        except Exception as e:
            print(f"[directories] Warning fetching batch {batch_label}: {e}", file=sys.stderr)

    def _batch_rank(b: str) -> int:
        order = {
            "Summer 2026": 0, "Spring 2026": 1, "Winter 2026": 2,
            "Fall 2025": 3, "Summer 2025": 4, "Spring 2025": 5, "Winter 2025": 6,
            "Fall 2024": 7, "Summer 2024": 8, "Winter 2024": 9,
        }
        return order.get(b, 20)

    items = list(by_slug.values())
    items.sort(key=lambda c: (_batch_rank(c["batch"]), 0 if c["is_hiring"] else 1, c["name"].lower()))
    data["ai_startups"] = items
    data["last_synced"]["ai_startups"] = datetime.now(timezone.utc).isoformat()
    print(f"[directories] Synced {len(items)} unique AI startups.", file=sys.stderr)
    return len(items)


def _enrich_one_company(comp: dict, db: OutreachDB) -> list:
    slug = comp.get("slug") or ""
    name = comp.get("name") or slug
    website = comp.get("website") or ""
    domain = comp.get("domain") or _extract_domain(website)

    founders = fetch_yc_company_founders(slug)
    site_emails = scrape_public_site_emails(website)

    # Also build raw text blob containing scraped site emails so email_finder step 1 captures them cleanly
    raw_text = " ".join(site_emails)

    if not founders:
        if site_emails:
            return [{
                "id": f"fc-{slug}-team",
                "company_name": name,
                "company_slug": slug,
                "company_domain": domain,
                "website": website,
                "yc_url": comp.get("yc_url") or "",
                "batch": comp.get("batch") or "",
                "one_liner": comp.get("one_liner") or "",
                "is_hiring": bool(comp.get("is_hiring")),
                "name": f"{name} Team",
                "role": "Published Contact",
                "email": site_emails[0],
                "email_source": "scraped",
                "confidence": "scraped",
                "linkedin_url": "",
                "twitter_url": "",
                "matched_proof_hook": comp.get("matched_proof_hook") or PROOF_POINTS[0]["short_hook"],
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }]
        return []

    enriched_contacts, pattern = resolve_contacts_emails(
        [{"name": f["name"], "role": f["role"]} for f in founders],
        raw_text=raw_text,
        domain=domain or None,
        db_client=db,
        known_pattern=db.get_known_pattern_for_domain(domain) if domain else None,
        mx_checker=check_mx_record,
        dry_run=False,
    )

    out = []
    for f, ec in zip(founders, enriched_contacts):
        fid = f"fc-{slug}-{re.sub(r'[^a-z0-9]+', '-', f['name'].lower()).strip('-')}"
        out.append({
            "id": fid,
            "company_name": name,
            "company_slug": slug,
            "company_domain": domain,
            "website": website,
            "yc_url": comp.get("yc_url") or "",
            "batch": comp.get("batch") or "",
            "one_liner": comp.get("one_liner") or "",
            "is_hiring": bool(comp.get("is_hiring")),
            "name": f["name"],
            "role": f["role"],
            "email": ec.get("email"),
            "email_source": ec.get("email_source") or "none",
            "confidence": ec.get("confidence") or "missing",
            "linkedin_url": f.get("linkedin_url") or "",
            "twitter_url": f.get("twitter_url") or "",
            "matched_proof_hook": comp.get("matched_proof_hook") or PROOF_POINTS[0]["short_hook"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
    return out


def enrich_companies_batch(data: dict, pool_key: str = "yc_s26", limit: int = 35, force_slug: str = "") -> list:
    db = OutreachDB()
    pool = data.get(pool_key) or []
    existing_by_id = {c["id"]: c for c in (data.get("founder_contacts") or [])}
    enriched_slugs = {c.get("company_slug") for c in existing_by_id.values() if c.get("email")}

    if force_slug:
        targets = [c for c in pool if c.get("slug") == force_slug]
        if not targets:
            # Check the other pool too
            other = "ai_startups" if pool_key == "yc_s26" else "yc_s26"
            targets = [c for c in (data.get(other) or []) if c.get("slug") == force_slug]
    else:
        targets = [c for c in pool if c.get("slug") and c.get("slug") not in enriched_slugs][:limit]

    added = []
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(_enrich_one_company, comp, db): comp for comp in targets}
        for fut in as_completed(futs):
            try:
                rows = fut.result()
                for row in rows:
                    existing_by_id[row["id"]] = row
                    added.append(row)
            except Exception as e:
                print(f"[directories] Enrich error: {e}", file=sys.stderr)

    contacts_list = list(existing_by_id.values())
    conf_order = {"verified": 0, "scraped": 1, "likely": 2, "guessed": 3, "missing": 4}
    contacts_list.sort(key=lambda c: (conf_order.get(c.get("confidence", "missing"), 5), 0 if c.get("is_hiring") else 1, c.get("company_name", "")))
    data["founder_contacts"] = contacts_list
    data["last_synced"]["founder_contacts"] = datetime.now(timezone.utc).isoformat()
    print(f"[directories] Enriched {len(added)} founder contacts across {len(targets)} companies.", file=sys.stderr)
    return added


def _build_apply_note(topic: str, inst: str) -> str:
    return f"Check {inst} faculty/lab page for prospective student / RA instructions; attach CV + GitHub & cite your matching paper/app."


def sync_ai_researchers(data: dict, target_count: int = 100) -> int:
    """Pull real active AI/CV/Edge/Medical/ML PIs at universities abroad via OpenAlex (free, no key)."""
    seen_ids = set()
    researchers = []
    per_topic = max(15, (target_count // len(RESEARCH_TOPICS)) + 8)

    for topic_label, search_q in RESEARCH_TOPICS:
        if len(researchers) >= target_count:
            break
        try:
            r = requests.get(
                "https://api.openalex.org/works",
                params={
                    "search": search_q,
                    "filter": "publication_year:2025-2026",
                    "per-page": min(40, per_topic),
                    "sort": "cited_by_count:desc",
                },
                headers=OPENALEX_HEADERS,
                timeout=15,
            )
            if r.status_code != 200:
                continue
            for w in (r.json().get("results") or []):
                auths = w.get("authorships") or []
                if not auths:
                    continue
                # Pick last author (typically PI / lab lead), fallback to first with institution
                chosen = None
                for candidate in ([auths[-1]] + auths[:-1]):
                    insts = candidate.get("institutions") or []
                    if not insts:
                        continue
                    inst = insts[0]
                    cc = (inst.get("country_code") or "").upper()
                    itype = (inst.get("type") or "").lower()
                    # Prefer universities / research labs abroad (exclude IN for "labs abroad")
                    if cc and cc != "IN" and itype in ("education", "facility", "nonprofit", "government", ""):
                        chosen = (candidate, inst)
                        break
                if not chosen:
                    continue

                cand, inst = chosen
                auth = cand.get("author") or {}
                aid = (auth.get("id") or "").split("/")[-1]
                name = (auth.get("display_name") or "").strip()
                if not aid or not name or aid in seen_ids:
                    continue
                seen_ids.add(aid)

                inst_name = (inst.get("display_name") or "University Lab").strip()
                country = (inst.get("country_code") or "").upper()
                paper_title = (w.get("title") or "").strip()
                paper_year = w.get("publication_year") or 2026
                paper_url = (w.get("doi") or w.get("id") or "").strip()
                orcid = (auth.get("orcid") or "").strip()
                search_url = f"https://www.google.com/search?q={urllib.parse.quote(name + ' ' + inst_name + ' lab prospective students email')}"

                researchers.append({
                    "id": f"oa-{aid}",
                    "name": name,
                    "institution": inst_name,
                    "country": country,
                    "topic": topic_label,
                    "recent_paper": paper_title[:160],
                    "paper_year": paper_year,
                    "paper_url": paper_url,
                    "openalex_url": auth.get("id") or "",
                    "orcid": orcid,
                    "email": "",
                    "email_source": "none",
                    "confidence": "missing",
                    "lab_url": search_url,
                    "how_to_apply": _build_apply_note(topic_label, inst_name),
                    "matched_proof_hook": _pick_proof_hook(f"{topic_label} {paper_title}"),
                    "citations": w.get("cited_by_count") or 0,
                })
                if len(researchers) >= target_count:
                    break
        except Exception as e:
            print(f"[directories] OpenAlex warning ({topic_label}): {e}", file=sys.stderr)

    data["researchers"] = researchers[:target_count]
    data["last_synced"]["researchers"] = datetime.now(timezone.utc).isoformat()
    print(f"[directories] Synced {len(data['researchers'])} AI researchers abroad from OpenAlex.", file=sys.stderr)
    return len(data["researchers"])


def enrich_single_researcher(data: dict, researcher_id: str) -> dict | None:
    """Best-effort lookup of a researcher's public .edu/.ac.* email & prospective-student instructions using Serper if configured."""
    rec = next((x for x in (data.get("researchers") or []) if x.get("id") == researcher_id), None)
    if not rec:
        return None
    serper_key = os.environ.get("SERPER_API_KEY", "").strip()
    if not serper_key:
        return rec

    q = f'"{rec["name"]}" "{rec["institution"]}" (email OR "prospective students" OR "join my lab")'
    try:
        r = requests.post(
            "https://google.serper.dev/search",
            headers={"X-API-KEY": serper_key, "Content-Type": "application/json"},
            json={"q": q, "num": 5},
            timeout=10,
        )
        if r.status_code != 200:
            return rec
        organic = r.json().get("organic") or []
        for item in organic[:3]:
            link = (item.get("link") or "").strip()
            if not link or any(x in link.lower() for x in ("linkedin.com", "researchgate.net", "scholar.google", "semanticscholar.org")):
                continue
            try:
                page = requests.get(link, headers=HEADERS, timeout=6)
                if page.status_code >= 400 or "text/html" not in (page.headers.get("content-type") or "").lower():
                    continue
                soup = BeautifulSoup(page.text[:250000], "html.parser")
                emails = []
                for a in soup.select('a[href^="mailto:"]'):
                    emails.extend(scrape_emails_from_text((a.get("href") or "").replace("mailto:", "").split("?")[0]))
                text = soup.get_text(" ", strip=True)
                emails.extend(scrape_emails_from_text(text))
                cleaned = _clean_public_emails(emails, _extract_domain(link))
                if cleaned:
                    rec["email"] = cleaned[0]
                    rec["email_source"] = "scraped"
                    rec["confidence"] = "scraped"
                    rec["lab_url"] = link
                # Extract verbatim prospective-student instruction sentence if present
                sentences = re.split(r"(?<=[.!?])\s+", text)
                for sent in sentences:
                    s_low = sent.lower()
                    if any(k in s_low for k in ("prospective student", "interested in joining", "if you are interested in working", "email me with", "attach your cv")) and 25 <= len(sent) <= 280:
                        rec["how_to_apply"] = sent.strip()
                        rec["lab_url"] = link
                        break
                if rec.get("email"):
                    break
            except Exception:
                continue
    except Exception as e:
        print(f"[directories] Researcher enrich notice: {e}", file=sys.stderr)
    return rec


def main():
    parser = argparse.ArgumentParser(description="Live YC S26, AI Startups & AI Research Directory Sync")
    parser.add_argument(
        "--task",
        choices=["sync-all", "sync-yc-s26", "sync-ai-startups", "enrich-yc-s26", "enrich-ai-founders", "enrich-company", "sync-research", "enrich-researcher"],
        default="sync-all",
    )
    parser.add_argument("--limit", type=int, default=35)
    parser.add_argument("--slug", default="")
    parser.add_argument("--name", default="")
    parser.add_argument("--website", default="")
    parser.add_argument("--batch", default="")
    parser.add_argument("--researcher-id", default="")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    def _run():
        data = load_directories()
        summary = {"ok": True, "task": args.task}

        if args.task == "sync-all":
            summary["yc_s26"] = sync_yc_summer_2026(data)
            summary["ai_startups"] = sync_ai_startups(data)
            summary["enriched_contacts"] = len(enrich_companies_batch(data, "yc_s26", limit=min(40, args.limit)))
            summary["researchers"] = sync_ai_researchers(data, target_count=100)
        elif args.task == "sync-yc-s26":
            summary["yc_s26"] = sync_yc_summer_2026(data)
        elif args.task == "sync-ai-startups":
            summary["ai_startups"] = sync_ai_startups(data)
        elif args.task == "enrich-yc-s26":
            summary["enriched_contacts"] = len(enrich_companies_batch(data, "yc_s26", limit=args.limit))
        elif args.task == "enrich-ai-founders":
            summary["enriched_contacts"] = len(enrich_companies_batch(data, "ai_startups", limit=args.limit))
        elif args.task == "enrich-company":
            comp = {
                "slug": args.slug,
                "name": args.name or args.slug,
                "website": args.website,
                "domain": _extract_domain(args.website),
                "batch": args.batch,
                "yc_url": f"https://www.ycombinator.com/companies/{args.slug}" if args.slug else "",
                "one_liner": "",
                "is_hiring": False,
                "matched_proof_hook": PROOF_POINTS[0]["short_hook"],
            }
            existing_match = next(
                (x for x in (data.get("yc_s26", []) + data.get("ai_startups", [])) if x.get("slug") == args.slug),
                None,
            )
            if existing_match:
                comp = existing_match
            db = OutreachDB()
            rows = _enrich_one_company(comp, db)
            by_id = {c["id"]: c for c in (data.get("founder_contacts") or [])}
            for row in rows:
                by_id[row["id"]] = row
            data["founder_contacts"] = list(by_id.values())
            summary["contacts"] = rows
        elif args.task == "sync-research":
            summary["researchers"] = sync_ai_researchers(data, target_count=max(20, args.limit if args.limit > 35 else 100))
        elif args.task == "enrich-researcher":
            summary["researcher"] = enrich_single_researcher(data, args.researcher_id)

        save_directories(data)
        summary["counts"] = {
            "yc_s26": len(data.get("yc_s26") or []),
            "ai_startups": len(data.get("ai_startups") or []),
            "founder_contacts": len(data.get("founder_contacts") or []),
            "founder_emails": sum(1 for c in (data.get("founder_contacts") or []) if c.get("email")),
            "researchers": len(data.get("researchers") or []),
        }
        return summary

    if args.json:
        with redirect_stdout(sys.stderr):
            res = _run()
        print(json.dumps(res))
    else:
        res = _run()
        print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
