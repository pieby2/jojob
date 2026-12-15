"""
platform_scrapers.py — Multi-platform zero-cost job & internship scrapers
Covers community-vetted platforms from 2025-2026 career forums:
- SimplifyJobs GitHub (Summer Internships & New Grad direct ATS trackers)
- Unstop (India paid internships, fresher jobs, and hiring challenges)
- Welcome to the Jungle / Otta (curated tech & scale-up roles)
- Remotive, Arbeitnow, Himalayas (direct remote & tech job feeds)
- Internshala (India student & fresher internships)
"""

import sys
import re
import json
import urllib.request
import urllib.parse
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, wait
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as cffi_requests
except ImportError:
    cffi_requests = None

try:
    import requests as std_requests
except ImportError:
    std_requests = None

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json, text/html,application/xhtml+xml,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

DIRECT_ATS_DOMAINS = (
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "myworkdayjobs.com",
    "workday.com",
    "smartrecruiters.com",
    "icims.com",
    "bamboohr.com",
    "workable.com",
    "jobvite.com",
    "rippling.com",
    "dover.com",
    "gem.com",
    "pinpointhq.com",
    "teamtailor.com",
    "recruitee.com",
    "eightfold.ai",
)


def is_direct_ats_url(url: str) -> bool:
    u = (url or "").lower()
    return any(dom in u for dom in DIRECT_ATS_DOMAINS) or "/careers" in u or "/jobs/" in u


def _http_get_text(url: str, timeout: int = 10, headers: dict = None, use_cffi: bool = False):
    hdrs = dict(HEADERS)
    if headers:
        hdrs.update(headers)
    if use_cffi and cffi_requests is not None:
        r = cffi_requests.get(url, headers=hdrs, impersonate="chrome124", timeout=timeout)
        if r.status_code >= 400:
            raise RuntimeError(f"HTTP {r.status_code}")
        return r.text
    if std_requests is not None:
        r = std_requests.get(url, headers=hdrs, timeout=timeout)
        r.raise_for_status()
        return r.text
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def _http_get_json(url: str, timeout: int = 10, headers: dict = None, use_cffi: bool = False):
    txt = _http_get_text(url, timeout=timeout, headers=headers, use_cffi=use_cffi)
    return json.loads(txt)


def _extract_query_tokens(query: str):
    q = (query or "").strip().lower()
    if not q or q in ("all", "all roles", "all target roles"):
        return [
            "machine learning", "ml", "ai", "computer vision", "vision",
            "deep learning", "data", "software", "backend", "python",
            "forward deployed", "edge", "robotics", "perception", "mlops",
            "intern", "research", "quant", "nlp", "llm",
        ]
    stop = {"engineer", "developer", "role", "roles", "and", "or", "for", "the"}
    tokens = [w for w in re.split(r"[^a-z0-9+#]+", q) if len(w) >= 2 and w not in stop]
    return tokens or ["ai", "ml", "software"]


def _matches_query(text: str, tokens: list) -> int:
    t = (text or "").lower()
    score = 0
    for tok in tokens:
        if len(tok) <= 3:
            if re.search(rf"(?<![a-z0-9]){re.escape(tok)}(?![a-z0-9])", t):
                score += 2
        else:
            if tok in t:
                score += 2
    return score


def _matches_location(loc_str: str, location: str) -> int:
    """Return bonus score for location match; never hard-reject remote/global roles."""
    loc = (location or "").strip().lower()
    target = (loc_str or "").lower()
    if not loc or loc == "all":
        return 1
    if "remote" in target or "anywhere" in target or "worldwide" in target or "global" in target:
        return 2
    if "india" in loc and any(c in target for c in ("india", "bengaluru", "bangalore", "delhi", "hyderabad", "pune", "mumbai", "noida", "gurgaon", "chennai")):
        return 4
    if loc in target:
        return 4
    return 0


def _ts_to_iso_date(val) -> str:
    if isinstance(val, (int, float)) and val > 0:
        try:
            ts = val / 1000.0 if val > 1e12 else float(val)
            return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
        except Exception:
            pass
    if isinstance(val, str) and val.strip():
        s = val.strip()
        m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
        if m:
            return m.group(1)
        try:
            return datetime.fromisoformat(s.replace("Z", "+00:00")).strftime("%Y-%m-%d")
        except Exception:
            pass
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ---------------------------------------------------------------------------
# 1. SimplifyJobs & Pitt CSC GitHub Trackers (Internships + New Grad)
# ---------------------------------------------------------------------------
SIMPLIFY_FEEDS = [
    (
        "internship",
        "https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/.github/scripts/listings.json",
        "https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/README.md",
    ),
    (
        "full-time",
        "https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json",
        "https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/README.md",
    ),
]


def _parse_simplify_readme(md_text: str, feed_type: str, tokens: list, location: str, seen_urls: set):
    """Fast fallback parser for SimplifyJobs README HTML/Markdown tables."""
    out = []
    soup = BeautifulSoup(md_text, "html.parser")
    for tr in soup.find_all("tr"):
        tds = tr.find_all("td")
        if len(tds) < 4:
            continue
        company = tds[0].get_text(" ", strip=True)
        title = tds[1].get_text(" ", strip=True)
        loc_str = tds[2].get_text(" ", strip=True) or "Remote / US"
        link_el = tds[3].find("a", href=True)
        if not link_el:
            continue
        url = link_el["href"].strip()
        if not url.startswith("http") or url in seen_urls:
            continue
        rel = _matches_query(f"{title} {company}", tokens)
        if rel == 0:
            continue
        seen_urls.add(url)
        loc_bonus = _matches_location(loc_str, location)
        out.append({
            "_rank": (rel * 3) + (loc_bonus * 2) + (2 if feed_type == "internship" else 1),
            "_ts": 0,
            "site": "simplify_github",
            "title": title,
            "company": company or "Company",
            "company_name": company or "Company",
            "location": loc_str,
            "job_url": url,
            "job_url_direct": url,
            "is_direct_ats": True,
            "is_remote": "remote" in loc_str.lower(),
            "job_type": feed_type,
            "yearsExperienceMin": 0,
            "yearsExperienceMax": 1 if feed_type == "internship" else 2,
            "date_posted": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "description": f"Direct employer ATS listing from SimplifyJobs GitHub tracker.\nCompany: {company}\nLocation: {loc_str}\nRole: {title}",
        })
        if len(out) >= 30:
            break
    return out


def scrape_simplify_github(query="all", location="India", max_results=20):
    """
    Fetch active, verified direct-ATS internships and new grad positions from
    SimplifyJobs/Summer2026-Internships and SimplifyJobs/New-Grad-Positions.
    """
    tokens = _extract_query_tokens(query)
    q_lower = (query or "").lower()
    want_intern_only = "intern" in q_lower and q_lower not in ("all", "all roles", "all target roles")

    candidates = []
    seen_urls = set()

    def _fetch_one(feed_type, feed_url, readme_url):
        local_out = []
        try:
            items = _http_get_json(feed_url, timeout=18)
            if isinstance(items, list):
                items_sorted = sorted(
                    (it for it in items if isinstance(it, dict) and it.get("active", True) and it.get("is_visible", True)),
                    key=lambda x: x.get("date_posted") or x.get("date_updated") or 0,
                    reverse=True,
                )
                for item in items_sorted[:800]:
                    url = (item.get("url") or "").strip()
                    if not url or url in seen_urls:
                        continue
                    title = (item.get("title") or "").strip()
                    company = (item.get("company_name") or "Company").strip()
                    category = (item.get("category") or "").strip()
                    locs = item.get("locations") or []
                    loc_str = ", ".join(locs[:4]) if isinstance(locs, list) and locs else "Remote / Global"
                    sponsorship = item.get("sponsorship") or ""
                    terms = item.get("terms") or []
                    degrees = item.get("degrees") or []

                    blob = f"{title} {category} {company}"
                    rel = _matches_query(blob, tokens)
                    if rel == 0 and category.lower() not in ("ai/ml/data", "software", "quant", "hardware"):
                        continue

                    loc_bonus = _matches_location(loc_str, location)
                    seen_urls.add(url)

                    desc_parts = [
                        f"Direct employer ATS listing sourced from SimplifyJobs GitHub tracker ({category or 'Tech'}).",
                        f"Company: {company}",
                        f"Locations: {loc_str}",
                    ]
                    if terms:
                        desc_parts.append(f"Terms: {', '.join(str(t) for t in terms)}")
                    if degrees:
                        desc_parts.append(f"Eligible Degrees: {', '.join(str(d) for d in degrees)}")
                    if sponsorship:
                        desc_parts.append(f"Visa Sponsorship: {sponsorship}")
                    if feed_type == "internship":
                        desc_parts.append("0-1 years experience (Internship / Student / Fresher eligible).")
                    else:
                        desc_parts.append("0-2 years experience (New Grad / Entry-Level eligible).")

                    local_out.append({
                        "_rank": (rel * 3) + (loc_bonus * 2) + (2 if feed_type == "internship" else 1),
                        "_ts": item.get("date_posted") or item.get("date_updated") or 0,
                        "site": "simplify_github",
                        "title": title,
                        "company": company,
                        "company_name": company,
                        "location": loc_str,
                        "job_url": url,
                        "job_url_direct": url,
                        "is_direct_ats": True,
                        "is_remote": "remote" in loc_str.lower(),
                        "job_type": feed_type,
                        "yearsExperienceMin": 0,
                        "yearsExperienceMax": 1 if feed_type == "internship" else 2,
                        "date_posted": _ts_to_iso_date(item.get("date_posted") or item.get("date_updated")),
                        "description": "\n".join(desc_parts),
                        "sponsorship": sponsorship,
                    })
                return local_out
        except Exception as e:
            print(f"[SimplifyGitHub] JSON feed fallback to README for {feed_type}: {e}", file=sys.stderr)
        try:
            md = _http_get_text(readme_url, timeout=12)
            return _parse_simplify_readme(md, feed_type, tokens, location, seen_urls)
        except Exception as e2:
            print(f"[SimplifyGitHub] README fallback failed for {feed_type}: {e2}", file=sys.stderr)
        return local_out

    feeds = [f for f in SIMPLIFY_FEEDS if not (want_intern_only and f[0] != "internship")]
    with ThreadPoolExecutor(max_workers=len(feeds)) as ex:
        futs = [ex.submit(_fetch_one, ft, fu, ru) for ft, fu, ru in feeds]
        done, _ = wait(futs, timeout=22)
        for fut in done:
            try:
                candidates.extend(fut.result())
            except Exception:
                pass

    candidates.sort(key=lambda x: (x["_rank"], x["_ts"]), reverse=True)
    results = []
    for c in candidates[:max_results]:
        c.pop("_rank", None)
        c.pop("_ts", None)
        results.append(c)
    return results


# ---------------------------------------------------------------------------
# 2. Unstop (India Internships, Fresher Jobs & Hiring Hackathons)
# ---------------------------------------------------------------------------
def scrape_unstop(query="all", location="India", max_results=20):
    """
    Query Unstop's public search API concurrently for India internships, fresher jobs, and hiring challenges.
    """
    q = (query or "").strip()
    if not q or q.lower() in ("all", "all roles", "all target roles"):
        search_terms = ["machine learning", "ai"]
    else:
        search_terms = [q]

    opportunities = ["internships", "jobs"]
    q_lower = q.lower()
    if "intern" in q_lower:
        opportunities = ["internships", "hackathons"]

    tasks = [(opp, term) for opp in opportunities for term in search_terms[:2]]
    jobs = []
    seen_urls = set()

    def _query_unstop(opp, term):
        out = []
        api_url = (
            "https://unstop.com/api/public/opportunity/search-result"
            f"?opportunity={urllib.parse.quote(opp)}&per_page={min(15, max_results)}&searchTerm={urllib.parse.quote(term)}"
        )
        try:
            data = _http_get_json(api_url, timeout=14, use_cffi=True)
            rows = data.get("data", {}).get("data", [])
            if not isinstance(rows, list):
                return out
            for row in rows:
                if not isinstance(row, dict):
                    continue
                seo_url = (row.get("seo_url") or "").strip()
                if not seo_url:
                    pub_url = (row.get("public_url") or "").strip().lstrip("/")
                    seo_url = f"https://unstop.com/{pub_url}" if pub_url else ""
                if not seo_url:
                    continue

                title = (row.get("title") or "Engineering Role").strip()
                org = row.get("organisation") or {}
                company = (org.get("name") or "").strip()
                if not company or "not listed here" in company.lower():
                    company = "Unstop Hiring Partner"
                logo = org.get("logoUrl") or org.get("logoUrl2") or None

                locs = row.get("locations") or []
                if isinstance(locs, list) and locs:
                    loc_names = [l.get("city") or l.get("name") or str(l) if isinstance(l, dict) else str(l) for l in locs]
                    loc_str = ", ".join([x for x in loc_names if x]) or "India"
                else:
                    loc_str = "India / Remote" if row.get("region") == "online" else "India"

                skills = row.get("required_skills") or []
                skill_names = [s.get("skill_name") or s.get("name") or str(s) if isinstance(s, dict) else str(s) for s in skills]

                job_detail = row.get("jobDetail") or {}
                min_sal = job_detail.get("min_salary")
                max_sal = job_detail.get("max_salary")
                comp = None
                if min_sal and max_sal:
                    comp = f"₹{min_sal} - ₹{max_sal}"
                elif min_sal or max_sal:
                    comp = f"₹{min_sal or max_sal}"

                end_date = row.get("end_date") or ""
                date_posted = _ts_to_iso_date(row.get("approved_date") or row.get("updated_at"))
                jtype = "internship" if opp == "internships" or "intern" in title.lower() else "full-time"

                desc_lines = [f"Opportunity on Unstop ({opp[:-1].title()}) at {company}."]
                if skill_names:
                    desc_lines.append(f"Required Skills: {', '.join(skill_names[:12])}")
                if comp:
                    desc_lines.append(f"Stipend / Compensation: {comp}")
                if end_date:
                    desc_lines.append(f"Application Deadline: {str(end_date)[:10]}")
                if row.get("details"):
                    clean_det = BeautifulSoup(str(row.get("details")), "html.parser").get_text(" ", strip=True)
                    if clean_det:
                        desc_lines.append(clean_det[:1500])

                out.append({
                    "site": "unstop",
                    "title": title,
                    "company": company,
                    "company_name": company,
                    "company_logo": logo,
                    "location": loc_str,
                    "job_url": seo_url,
                    "job_url_direct": seo_url,
                    "is_remote": "remote" in loc_str.lower() or row.get("region") == "online",
                    "job_type": jtype,
                    "compensation": comp,
                    "yearsExperienceMin": 0,
                    "yearsExperienceMax": 1 if jtype == "internship" else 2,
                    "date_posted": date_posted,
                    "description": "\n".join(desc_lines),
                })
        except Exception as e:
            print(f"[Unstop Scraper] Error querying '{opp}/{term}': {e}", file=sys.stderr)
        return out

    with ThreadPoolExecutor(max_workers=len(tasks)) as ex:
        futs = [ex.submit(_query_unstop, opp, term) for opp, term in tasks]
        done, _ = wait(futs, timeout=16)
        for fut in done:
            try:
                for item in fut.result():
                    if item["job_url"] not in seen_urls:
                        seen_urls.add(item["job_url"])
                        jobs.append(item)
            except Exception:
                pass
    return jobs[:max_results]


# ---------------------------------------------------------------------------
# 3. Remote & Curated Tech Feeds (Remotive, Arbeitnow, Himalayas)
# ---------------------------------------------------------------------------
def _fetch_remotive(tokens, max_results=10):
    jobs = []
    try:
        # Use category software-dev + data for fast smaller JSON payload
        data = _http_get_json("https://remotive.com/api/remote-jobs?limit=60", timeout=10)
        for j in data.get("jobs", []):
            title = (j.get("title") or "").strip()
            url = (j.get("url") or "").strip()
            if not title or not url:
                continue
            blob = f"{title} {j.get('category', '')} {' '.join(j.get('tags') or [])}"
            if _matches_query(blob, tokens) == 0:
                continue
            desc = BeautifulSoup(j.get("description") or "", "html.parser").get_text("\n", strip=True)
            jtype_raw = (j.get("job_type") or "").lower()
            jtype = "internship" if "intern" in f"{title} {jtype_raw}".lower() else ("contract" if "contract" in jtype_raw or "freelance" in jtype_raw else "full-time")
            jobs.append({
                "site": "remotive",
                "title": title,
                "company": (j.get("company_name") or "Remotive Company").strip(),
                "company_name": (j.get("company_name") or "Remotive Company").strip(),
                "company_logo": j.get("company_logo") or None,
                "location": (j.get("candidate_required_location") or "Remote").strip(),
                "job_url": url,
                "job_url_direct": url,
                "is_remote": True,
                "job_type": jtype,
                "compensation": j.get("salary") or None,
                "date_posted": _ts_to_iso_date(j.get("publication_date")),
                "description": desc[:3500],
            })
            if len(jobs) >= max_results:
                break
    except Exception as e:
        print(f"[Remotive Scraper] Error: {e}", file=sys.stderr)
    return jobs


def _fetch_arbeitnow(tokens, max_results=10):
    jobs = []
    try:
        data = _http_get_json("https://www.arbeitnow.com/api/job-board-api?page=1", timeout=10)
        for j in data.get("data", []):
            title = (j.get("title") or "").strip()
            url = (j.get("url") or "").strip()
            if not title or not url:
                continue
            blob = f"{title} {' '.join(j.get('tags') or [])} {' '.join(j.get('job_types') or [])}"
            if _matches_query(blob, tokens) == 0:
                continue
            desc = BeautifulSoup(j.get("description") or "", "html.parser").get_text("\n", strip=True)
            jtypes_str = " ".join(j.get("job_types") or []).lower()
            jtype = "internship" if "intern" in f"{title} {jtypes_str}".lower() else ("contract" if "contract" in jtypes_str or "freelance" in jtypes_str else "full-time")
            loc = (j.get("location") or "Remote").strip()
            if j.get("remote") and "remote" not in loc.lower():
                loc = f"{loc} (Remote)"
            jobs.append({
                "site": "arbeitnow",
                "title": title,
                "company": (j.get("company_name") or "Company").strip(),
                "company_name": (j.get("company_name") or "Company").strip(),
                "location": loc,
                "job_url": url,
                "job_url_direct": url,
                "is_remote": bool(j.get("remote")),
                "job_type": jtype,
                "date_posted": _ts_to_iso_date(j.get("created_at")),
                "description": desc[:3500],
            })
            if len(jobs) >= max_results:
                break
    except Exception as e:
        print(f"[Arbeitnow Scraper] Error: {e}", file=sys.stderr)
    return jobs


def _fetch_himalayas(tokens, max_results=10):
    jobs = []
    try:
        data = _http_get_json("https://himalayas.app/jobs/api?limit=50", timeout=10)
        for j in data.get("jobs", []):
            title = (j.get("title") or "").strip()
            url = (j.get("applicationLink") or j.get("guid") or "").strip()
            if not title or not url:
                continue
            blob = f"{title} {' '.join(j.get('categories') or [])}"
            if _matches_query(blob, tokens) == 0:
                continue
            desc = BeautifulSoup(j.get("description") or j.get("excerpt") or "", "html.parser").get_text("\n", strip=True)
            locs = j.get("locationRestrictions") or []
            loc_str = ", ".join(locs[:3]) if isinstance(locs, list) and locs else "Remote (Worldwide)"
            emp_type = str(j.get("employmentType") or "").lower()
            jtype = "internship" if "intern" in f"{title} {emp_type}".lower() else ("contract" if "contract" in emp_type else "full-time")
            comp = None
            if j.get("minSalary") and j.get("maxSalary"):
                curr = j.get("currency") or "USD"
                comp = f"{curr} {j['minSalary']} - {j['maxSalary']}"
            jobs.append({
                "site": "himalayas",
                "title": title,
                "company": (j.get("companyName") or "Company").strip(),
                "company_name": (j.get("companyName") or "Company").strip(),
                "company_logo": j.get("companyLogo") or None,
                "location": loc_str,
                "job_url": url,
                "job_url_direct": url,
                "is_direct_ats": is_direct_ats_url(url),
                "is_remote": True,
                "job_type": jtype,
                "compensation": comp,
                "date_posted": _ts_to_iso_date(j.get("pubDate")),
                "description": desc[:3500],
            })
            if len(jobs) >= max_results:
                break
    except Exception as e:
        print(f"[Himalayas Scraper] Error: {e}", file=sys.stderr)
    return jobs


def scrape_remote_boards(query="all", location="India", max_results=18):
    tokens = _extract_query_tokens(query)
    per_board = max(4, max_results // 3)
    all_jobs = []
    with ThreadPoolExecutor(max_workers=3) as ex:
        f1 = ex.submit(_fetch_remotive, tokens, per_board)
        f2 = ex.submit(_fetch_arbeitnow, tokens, per_board)
        f3 = ex.submit(_fetch_himalayas, tokens, per_board)
        wait([f1, f2, f3], timeout=12)
        for fut in (f1, f2, f3):
            if fut.done():
                try:
                    all_jobs.extend(fut.result())
                except Exception:
                    pass
    return all_jobs[:max_results]


# ---------------------------------------------------------------------------
# 4. Welcome to the Jungle (formerly Otta) via Algolia public key
# ---------------------------------------------------------------------------
def scrape_wttj(query="all", location="India", max_results=15):
    """
    Scrape Welcome to the Jungle (formerly Otta) tech & scale-up roles and internships.
    """
    if cffi_requests is None:
        return []
    jobs = []
    try:
        env_text = _http_get_text("https://www.welcometothejungle.com/api/env", timeout=8, use_cffi=True)
        start = env_text.find("{")
        end = env_text.rfind("}")
        if start == -1 or end <= start:
            return []
        env = json.loads(env_text[start:end + 1])
        app_id = env.get("PUBLIC_ALGOLIA_APPLICATION_ID", "").strip()
        api_key = env.get("PUBLIC_ALGOLIA_API_KEY_CLIENT", "").strip()
        if not app_id or not api_key:
            return []

        search_q = "machine learning" if not query or query.lower() in ("all", "all roles", "all target roles") else query
        algolia_url = f"https://{app_id}-dsn.algolia.net/1/indexes/wttj_jobs_production_en/query"
        payload = {
            "query": search_q,
            "hitsPerPage": min(20, max_results),
        }
        r = cffi_requests.post(
            algolia_url,
            headers={
                "X-Algolia-Application-Id": app_id,
                "X-Algolia-API-Key": api_key,
                "Referer": "https://www.welcometothejungle.com/",
                "Origin": "https://www.welcometothejungle.com",
                "Content-Type": "application/json",
            },
            json=payload,
            impersonate="chrome124",
            timeout=10,
        )
        if r.status_code != 200:
            return []
        hits = r.json().get("hits", [])
        for h in hits:
            title = (h.get("name") or "").strip()
            slug = (h.get("slug") or "").strip()
            org = h.get("organization") or {}
            org_slug = (org.get("slug") or "").strip()
            company = (org.get("name") or "WTTJ Company").strip()
            if not title or not slug or not org_slug:
                continue

            url = f"https://www.welcometothejungle.com/en/companies/{org_slug}/jobs/{slug}"
            offices = h.get("offices") or []
            loc_parts = []
            if offices and isinstance(offices[0], dict):
                if offices[0].get("city"):
                    loc_parts.append(offices[0]["city"])
                if offices[0].get("country"):
                    loc_parts.append(offices[0]["country"])
            remote_mode = str(h.get("remote") or "").lower()
            if remote_mode == "fulltime":
                loc_parts.append("Remote")
            loc_str = ", ".join(loc_parts) or "Remote / Europe / US"

            ctype = str(h.get("contract_type") or "").lower()
            jtype = "internship" if "intern" in f"{title} {ctype}".lower() else ("contract" if "freelance" in ctype or "contract" in ctype else "full-time")

            comp = None
            if h.get("salary_yearly_minimum"):
                curr = h.get("salary_currency") or "USD"
                smin = h["salary_yearly_minimum"]
                smax = h.get("salary_yearly_maximum") or smin
                comp = f"{curr} {smin} - {smax}/yr"

            exp_min = h.get("experience_level_minimum")
            jobs.append({
                "site": "wttj",
                "title": title,
                "company": company,
                "company_name": company,
                "location": loc_str,
                "job_url": url,
                "job_url_direct": url,
                "is_remote": remote_mode in ("fulltime", "partial"),
                "job_type": jtype,
                "compensation": comp,
                "yearsExperienceMin": exp_min if isinstance(exp_min, (int, float)) else None,
                "date_posted": _ts_to_iso_date(h.get("published_at_timestamp") or h.get("published_at")),
                "description": f"Curated tech / scale-up role on Welcome to the Jungle (Otta): {title} at {company} ({loc_str}). Contract type: {ctype or 'full-time'}.",
            })
            if len(jobs) >= max_results:
                break
    except Exception as e:
        print(f"[WTTJ Scraper] Notice: {e}", file=sys.stderr)
    return jobs


# ---------------------------------------------------------------------------
# 5. Internshala (India Verified Internships & Fresher Roles)
# ---------------------------------------------------------------------------
def scrape_internshala(query="all", location="India", max_results=15):
    """
    Scrape Internshala public internship listings for India tech/AI/ML/CV students & freshers.
    """
    q_lower = (query or "").lower()
    if "vision" in q_lower:
        path = "computer-vision-internship"
    elif "data" in q_lower:
        path = "data-science-internship"
    elif "software" in q_lower or "backend" in q_lower or "full" in q_lower:
        path = "software-development-internship"
    else:
        path = "machine-learning-internship"

    url = f"https://internshala.com/internships/{path}/"
    jobs = []
    try:
        html = _http_get_text(url, timeout=10, use_cffi=True)
        soup = BeautifulSoup(html, "html.parser")
        cards = soup.select(".individual_internship")
        for card in cards:
            title_el = card.select_one("h3.job-internship-name a, .profile h3 a, a.job-title-href")
            comp_el = card.select_one(".company-name, p.company-name")
            loc_el = card.select_one(".locations span a, .location_link")
            stipend_el = card.select_one(".stipend")
            if not title_el:
                continue
            title = title_el.get_text(" ", strip=True)
            href = title_el.get("href") or ""
            job_url = f"https://internshala.com{href}" if href.startswith("/") else href
            if not job_url:
                continue
            company = comp_el.get_text(" ", strip=True) if comp_el else "Company"
            loc_str = loc_el.get_text(" ", strip=True) if loc_el else "India / Work from Home"
            stipend = stipend_el.get_text(" ", strip=True) if stipend_el else None

            jobs.append({
                "site": "internshala",
                "title": f"{title} Intern" if "intern" not in title.lower() else title,
                "company": company,
                "company_name": company,
                "location": loc_str,
                "job_url": job_url,
                "job_url_direct": job_url,
                "is_remote": "work from home" in loc_str.lower() or "remote" in loc_str.lower(),
                "job_type": "internship",
                "compensation": stipend,
                "yearsExperienceMin": 0,
                "yearsExperienceMax": 1,
                "date_posted": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                "description": f"Verified internship on Internshala (AICTE partnered ecosystem) at {company}. Stipend: {stipend or 'Check listing'}. Location: {loc_str}.",
            })
            if len(jobs) >= max_results:
                break
    except Exception as e:
        print(f"[Internshala Scraper] Notice: {e}", file=sys.stderr)
    return jobs
