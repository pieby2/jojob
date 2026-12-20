"""
llm_parser.py — Gemini API (JSON mode) lead qualifier & matched_proof_hook generator.
Strictly NEVER generates AI cold-email bodies — only picks the single strongest resume proof hook.
"""

import os
import re
import sys
import json
from typing import List, Optional
from pydantic import BaseModel, Field

from config import CANDIDATE, PROOF_POINTS, MONTHLY_LIMITS

try:
    from google import genai
    from google.genai import types
except Exception:
    genai = None
    types = None


class ContactCandidate(BaseModel):
    name: str
    role: str = "Founder / Hiring Lead"


class QualifiedSignal(BaseModel):
    relevance_score: int = Field(ge=0, le=10)
    reject_reason: Optional[str] = None
    signal_type: str
    company_name: str
    company_domain: Optional[str] = None
    one_line_summary: str
    role_mentioned: str
    matched_proof_hook: str
    contacts: List[ContactCandidate] = Field(default_factory=list, max_length=3)


SYSTEM_PROMPT = f"""You are a strict technical recruiting filter for {CANDIDATE['name']} ({CANDIDATE['level']}).
Target roles: {', '.join(CANDIDATE['target_roles'])} (0-2 YOE).
Preferred locations: {', '.join(CANDIDATE['preferred_locations'])}.

Candidate Proof Points (pick ONE for matched_proof_hook, max 15 words):
1. Edge AI & On-Device CV: {PROOF_POINTS[0]['summary']}
2. Offline Voice & Indic NLP: {PROOF_POINTS[1]['summary']}
3. Applied GenAI, Backend & MLOps: {PROOF_POINTS[2]['summary']}
4. Quant / Time-Series ML & Research: {PROOF_POINTS[3]['summary']}

SCORING RULES:
- REJECT (score <= 4) if:
  * Explicitly requires 4+ YOE, Staff, Principal, Manager, or Director.
  * Third-party staffing/recruiting agency, consultancy, unpaid internship, or training institute.
  * Non-technical or pure frontend role.
  * Strict on-site role outside India.
- BOOST (score 8-10) if:
  * Seed / Pre-seed / YC startup building Computer Vision, Edge/Mobile AI, Robotics, Voice/Indic AI, Healthtech/Medical Imaging, Edtech AI, Fintech/Quant ML, or Applied GenAI/Agents.
  * Direct founder, CTO, or engineering-lead hiring post.

STRICT OUTPUT RULES:
- Return ONLY valid JSON matching the schema.
- one_line_summary MUST be <= 18 words.
- matched_proof_hook MUST be <= 15 words and cite the single strongest matching metric/project.
- NEVER generate an email body, greeting, or outreach message.
- Extract up to 3 contacts (prioritize post author, CTO, Co-Founders).
"""


def _truncate_words(text: str, max_words: int) -> str:
    words = str(text or "").strip().split()
    if len(words) <= max_words:
        return " ".join(words)
    return " ".join(words[:max_words])


def _extract_domain_hint(title: str, snippet: str, url: str) -> Optional[str]:
    blob = f"{title} {snippet}"
    # 1. Domain from an email address in text
    email_m = re.search(r"[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})", blob)
    if email_m:
        dom = email_m.group(1).lower()
        if dom not in ("gmail.com", "yahoo.com", "outlook.com", "hotmail.com"):
            return dom
    # 2. Explicit URL in text excluding social/news platforms
    for m in re.findall(r"https?://([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})", blob):
        host = m.lower().lstrip("www.")
        if not any(s in host for s in ("linkedin.com", "x.com", "twitter.com", "inc42.com", "entrackr.com", "yourstory.com", "techcrunch.com")):
            return host
    # 3. Domain mention like startup.ai / startup.in / startup.io / startup.dev
    dom_m = re.search(r"\b([a-z0-9-]{2,}\.(?:ai|io|in|dev|tech))\b", blob.lower())
    if dom_m:
        return dom_m.group(1)
    return None


def _pick_best_proof_hook(blob_lower: str) -> tuple[str, int]:
    best = PROOF_POINTS[0]
    best_hits = -1
    for p in PROOF_POINTS:
        hits = sum(1 for kw in p["keywords"] if kw in blob_lower)
        if hits > best_hits:
            best_hits = hits
            best = p
    return best["short_hook"], best_hits


def _extract_contacts_heuristic(title: str, snippet: str, company: str) -> list:
    contacts = []
    seen = set()
    text = f"{title}\n{snippet}"
    # Pattern: "Rohan Verma (Co-founder & CTO)" or "By Rohan Verma" or "Founder Rohan Verma"
    patterns = [
        r"^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s*(?:—|\|)\s*(?:Hiring|We're|Looking)",
        r"(?:by|from|posted by|author[:\s]+)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})",
        r"([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s*(?:\(|—|-|,)\s*(?:Co-?[Ff]ounder|Founder|CTO|CEO|VP Engineering|Engineering Lead)[^)\n]*",
        r"(?:Co-?[Ff]ounder|Founder|CTO|CEO)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})",
    ]
    for pat in patterns:
        for m in re.finditer(pat, text):
            name = m.group(1).strip()
            if name.lower() == company.lower() or name.lower() in seen:
                continue
            seen.add(name.lower())
            role = "Co-founder & CTO" if "cto" in m.group(0).lower() else ("Founder" if "founder" in m.group(0).lower() else "Hiring Lead")
            contacts.append({"name": name, "role": role})
            if len(contacts) >= 3:
                return contacts
    if not contacts:
        contacts.append({"name": f"{company} Hiring Team", "role": "Founder / CTO"})
    return contacts


def qualify_signal_heuristic(raw_signal: dict) -> dict:
    """Deterministic local qualification used in --dry-run or when Gemini key is absent."""
    title = raw_signal.get("title") or ""
    snippet = raw_signal.get("raw_snippet") or ""
    url = raw_signal.get("source_url") or ""
    sig_type = raw_signal.get("signal_type") or "hiring_post"
    blob = f"{title} {snippet}".lower()

    # Check hard reject rules
    reject_reason = None
    if re.search(r"\b(?:[4-9]|1[0-9])\+?\s*(?:years?|yrs?)\b", blob):
        reject_reason = "Requires 4+ years of experience"
    elif any(w in blob for w in ("staff engineer", "principal engineer", "engineering manager", "director of engineering")):
        reject_reason = "Senior / management title (Staff/Principal/Director)"
    elif any(w in blob for w in ("staffing agency", "recruiting agency", "consultancy", "unpaid internship", "training institute")):
        reject_reason = "Agency, consultancy, unpaid, or training post"
    elif "pure frontend" in blob or ("react only" in blob and "ai" not in blob and "ml" not in blob):
        reject_reason = "Non-AI / pure frontend role"
    elif any(city in blob for city in ("san francisco only", "nyc only", "london only", "onsite in us", "on-site in san francisco")) and "remote" not in blob and "india" not in blob:
        reject_reason = "Strict on-site outside India"

    hook, kw_hits = _pick_best_proof_hook(blob)

    if reject_reason:
        score = 3
    else:
        score = 6
        if any(k in blob for k in ("seed", "pre-seed", "yc", "y combinator", "founding", "just raised", "raises")):
            score += 2
        if kw_hits >= 1:
            score += 1
        if kw_hits >= 2 or any(k in blob for k in ("computer vision", "edge ai", "tflite", "onnx", "mediapipe", "hinglish", "medical", "quant", "pytorch", "fastapi")):
            score += 1
        if any(k in blob for k in ("0-2", "1-2", "early career", "fresher", "founder", "cto", "dm me", "email me")):
            score += 1
        score = min(10, score)

    # Extract company name cleanly
    company = "AI Startup"
    m_raise = re.match(r"^([A-Z][A-Za-z0-9&.\- ]{1,35}?)\s+(?:raises|secures|closes|bags|lands)\b", title)
    m_at = re.search(r"\bat\s+([A-Z][A-Za-z0-9&.\- ]{1,30})", title)
    m_dash = re.match(r"^([A-Z][A-Za-z0-9&.\- ]{1,28}?)\s*(?:\||—|-|:)", title)
    if m_raise:
        company = m_raise.group(1).strip()
    elif m_at:
        company = m_at.group(1).strip()
    elif m_dash and not any(x in m_dash.group(1).lower() for x in ("hiring", "we're", "looking", "yc")):
        company = m_dash.group(1).strip()

    role_mentioned = "AI / ML Engineer"
    for candidate_role in CANDIDATE["target_roles"]:
        if candidate_role.lower().split("/")[0].strip() in blob:
            role_mentioned = candidate_role
            break
    if "computer vision" in blob or "cv" in blob.split():
        role_mentioned = "Computer Vision Engineer"
    elif "edge" in blob or "on-device" in blob or "tflite" in blob:
        role_mentioned = "Edge / On-Device ML Engineer"
    elif "founding" in blob:
        role_mentioned = "Founding AI Engineer"

    return {
        "relevance_score": score,
        "reject_reason": reject_reason,
        "signal_type": sig_type if sig_type in ("hiring_post", "seed_funding") else "hiring_post",
        "company_name": company,
        "company_domain": _extract_domain_hint(title, snippet, url),
        "one_line_summary": _truncate_words(title or snippet, 18),
        "role_mentioned": role_mentioned,
        "matched_proof_hook": _truncate_words(hook, 15),
        "contacts": _extract_contacts_heuristic(title, snippet, company),
    }


def qualify_signal(raw_signal: dict, db_client=None, dry_run: bool = False) -> dict:
    """
    Qualify a lead using Gemini structured JSON (or heuristic fallback in dry-run / missing key).
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"

    if dry_run or not api_key or genai is None or types is None:
        return qualify_signal_heuristic(raw_signal)

    if db_client is not None and not db_client.can_use_api("gemini", MONTHLY_LIMITS["gemini"]):
        print("[llm_parser] Monthly Gemini cap reached; using heuristic qualification.", file=sys.stderr)
        return qualify_signal_heuristic(raw_signal)

    user_content = (
        f"Signal Type: {raw_signal.get('signal_type', 'hiring_post')}\n"
        f"Platform: {raw_signal.get('source_platform', 'linkedin')}\n"
        f"URL: {raw_signal.get('source_url', '')}\n"
        f"Title: {raw_signal.get('title', '')}\n"
        f"Snippet:\n{raw_signal.get('raw_snippet', '')}\n"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=model,
            contents=user_content,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=QualifiedSignal,
                temperature=0.1,
            ),
        )
        if db_client is not None:
            db_client.increment_api_usage("gemini", MONTHLY_LIMITS["gemini"])

        parsed = json.loads(response.text)
        parsed["one_line_summary"] = _truncate_words(parsed.get("one_line_summary", ""), 18)
        parsed["matched_proof_hook"] = _truncate_words(parsed.get("matched_proof_hook", ""), 15)
        parsed["contacts"] = (parsed.get("contacts") or [])[:3]
        return parsed
    except Exception as e:
        print(f"[llm_parser] Gemini call failed ({e}); falling back to heuristic parser.", file=sys.stderr)
        return qualify_signal_heuristic(raw_signal)
