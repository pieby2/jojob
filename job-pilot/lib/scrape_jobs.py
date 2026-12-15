#!/usr/bin/env python3
"""
Job scraper combining JobSpy, Wellfound, and Y Combinator (Work at a Startup),
integrated with ai-job-search posting_guard and accurate multi-portal experience parsing.

Supported sites:
- indeed, linkedin, naukri, glassdoor, zip_recruiter (via JobSpy)
- wellfound (AngelList Talent startup jobs)
- yc (Y Combinator Work at a Startup)
"""

import sys
import os
import re
import json
import argparse
from datetime import datetime

# Integrate ai-job-search tools
AI_JOB_SEARCH_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "ai-job-search"))
if AI_JOB_SEARCH_DIR not in sys.path:
    sys.path.insert(0, AI_JOB_SEARCH_DIR)

try:
    from tools.posting_guard import guard as posting_guard
except ImportError:
    posting_guard = None

from concurrent.futures import ThreadPoolExecutor, wait

# Integrate startup & multi-platform scrapers
sys.path.insert(0, os.path.dirname(__file__))
from startup_scrapers import scrape_wellfound, scrape_yc
from platform_scrapers import (
    scrape_simplify_github,
    scrape_unstop,
    scrape_remote_boards,
    scrape_wttj,
    scrape_internshala,
    is_direct_ats_url,
)

try:
    from jobspy import scrape_jobs
except Exception as e:
    scrape_jobs = None


def detect_job_role(title="", desc=""):
    """Detect matching candidate target role category from title and description."""
    t = f"{title} {desc}".lower()
    if any(k in t for k in ["forward deployed", "forward-deployed", "fde", "solutions engineer", "field ai engineer", "customer engineer"]):
        return "Forward Deployed Engineer"
    if any(k in t for k in ["computer vision", "opencv", "yolo", "image processing", "perception", "segmentation", "camera", "video analytics"]):
        return "Computer Vision Engineer"
    if any(k in t for k in ["edge ai", "embedded ml", "tensorrt", "tflite", "quantization", "on-device", "edge device", "sub-100ms", "cuda"]):
        return "Edge AI / Embedded ML Engineer"
    if any(k in t for k in ["deep learning", "neural network", "transformer", "diffusion", "llm", "large language", "generative ai"]):
        return "Deep Learning / Generative AI Engineer"
    if any(k in t for k in ["mlops", "model serving", "triton", "pipeline", "infrastructure", "kubeflow"]):
        return "MLOps / AI Platform Engineer"
    if any(k in t for k in ["machine learning", "ml engineer", "data scientist"]):
        return "Machine Learning Engineer"
    if any(k in t for k in ["data engineer", "etl", "spark", "sql", "airflow"]):
        return "Data / ML Systems Engineer"
    if any(k in t for k in ["full stack", "software engineer", "backend", "python developer", "developer"]):
        return "Software / AI Systems Engineer"
    return "Machine Learning / AI Engineer"


def clean_jd_for_experience(text):
    """
    Remove company boilerplate, degree mentions, and office hour numbers
    that create false positive experience ranges.
    """
    if not text:
        return ""
    # Strip degree mentions like "4-year degree", "3 or 4 year Bachelor's degree"
    t = re.sub(r"\b(?:\d+|three|four|five)[- ]year(?:s)?\s+(?:degree|bachelor|program|diploma|college|university)\b", " [DEGREE] ", text, flags=re.IGNORECASE)
    # Strip company age e.g. "We have 15+ years of experience in IT", "Founded 20 years ago", "Over 10 years in business"
    t = re.sub(r"\b(?:we\s+have|our\s+team\s+has|with|delivering|established|founded|in\s+the\s+industry|in\s+business|track\s+record\s+of)\s+(?:over|more\s+than|approximately)?\s*\d+\+?\s*years(?:\s+of\s+(?:industry\s+)?experience)?\b", " [COMPANY_HISTORY] ", t, flags=re.IGNORECASE)
    t = re.sub(r"\b(?:\d+\+?)\s*(?:years?|yrs?)\s+of\s+(?:company|industry|business|market|corporate)\s+(?:presence|history|excellence|leadership)\b", " [COMPANY_AGE] ", t, flags=re.IGNORECASE)
    # Strip work schedule numbers e.g. "2-3 days remote", "3 to 4 days in office"
    t = re.sub(r"\b\d+\s*(?:[-–]|to)\s*\d+\s*days?\s*(?:per\s*week|a\s*week|in\s*office|remote|onsite)\b", " [SCHEDULE] ", t, flags=re.IGNORECASE)
    # Strip weekly hours e.g. "40 hours per week"
    t = re.sub(r"\b[2-5][0-9]\s*(?:hours?|hrs?)\s*(?:per\s*week|\/week)?\b", " [HOURS] ", t, flags=re.IGNORECASE)
    return t


def detect_experience(job_record):
    """
    Extract exact years of experience required from native portal fields,
    URL slugs (e.g., Naukri 4-to-7-years), title seniority keywords, and JD text.
    Handles Unicode en-dash, em-dash, and never falls back to hallucinated values.
    """
    title = str(job_record.get("title") or "")
    desc = str(job_record.get("description") or "")
    url = str(job_record.get("job_url") or job_record.get("link") or "")
    job_type = str(job_record.get("job_type") or "").lower()

    # 0. Native fields from portal (Wellfound, etc.)
    w_min = job_record.get("yearsExperienceMin")
    w_max = job_record.get("yearsExperienceMax")
    if w_min is not None or w_max is not None:
        if w_min is not None and w_max is not None:
            lvl = "entry" if w_max <= 2 else ("mid" if w_min < 5 else "senior")
            badge = "Ideal Match (0-2 yrs)" if w_min <= 1 else ("Good Match (1-3 yrs)" if w_min <= 2 else ("Mid Level (3-5 yrs)" if w_min < 5 else "Senior Level (5+ yrs)"))
            return {"text": f"{w_min}-{w_max} yrs", "min": w_min, "max": w_max, "level": lvl, "matchBadge": badge}
        elif w_min is not None:
            lvl = "entry" if w_min <= 2 else ("mid" if w_min < 5 else "senior")
            badge = "Ideal Match (0-2 yrs)" if w_min <= 1 else ("Good Match (1-3 yrs)" if w_min <= 2 else ("Mid Level (3-5 yrs)" if w_min < 5 else "Senior Level (5+ yrs)"))
            return {"text": f"{w_min}+ yrs", "min": w_min, "max": w_min + 3, "level": lvl, "matchBadge": badge}

    # 1. URL slug range (e.g., Naukri '4-to-7-years', '9-to-13-years')
    url_m = re.search(r"(\d+)-to-(\d+)-years", url, re.IGNORECASE)
    if url_m:
        mn = int(url_m.group(1))
        mx = int(url_m.group(2))
        lvl = "entry" if mx <= 2 else ("senior" if mn >= 5 else "mid")
        badge = "Ideal Match (0-2 yrs)" if mn <= 1 else ("Good Match (1-3 yrs)" if mn <= 2 else ("Senior Level (5+ yrs)" if mn >= 5 else "Mid Level (3-5 yrs)"))
        return {"text": f"{mn}-{mx} yrs", "min": mn, "max": mx, "level": lvl, "matchBadge": badge}

    t_lower = title.lower()

    # 2. Check title / job_type for Fresher / Intern / Campus Hire
    if "intern" in job_type or any(w in t_lower for w in ["intern", "internship", "trainee", "fresher", "graduate engineer", "campus hire"]):
        return {"text": "0-1 yrs (Fresher / Intern)", "min": 0, "max": 1, "level": "entry", "matchBadge": "Ideal Match (0-2 yrs)"}

    # Clean description to eliminate company age and degree false positives
    full_text = f"{title}\n{desc}"
    clean_text = clean_jd_for_experience(full_text)

    # 3. Search Candidate Requirements Section specifically if available
    req_section = ""
    req_match = re.search(r"(?:requirements|qualifications|eligibility|what\s+you(?:'ll)?\s+need|must\s+have|basic\s+qualifications|minimum\s+qualifications|who\s+you\s+are|key\s+skills)(?:[:\n\r]+)([\s\S]{1,1500})", clean_text, re.IGNORECASE)
    if req_match:
        req_section = req_match.group(1)

    text_to_search = req_section if req_section else clean_text

    # 4. Explicit range with ASCII dash, Unicode en-dash (\u2013), em-dash (\u2014), 'to', or '/'
    # e.g., '3–6 Years', '2–5 Years', '0-2 years', '4 to 7 years'
    range_match = re.search(r"\b([0-9]|1[0-9])\s*(?:-|–|—|to|\/)\s*([0-9]|[1-2][0-9])\s*\+?\s*(?:years?|yrs?)(?:\s*(?:of\s*)?(?:relevant|industry|work|hands-on|professional)?\s*experience)?\b", text_to_search, re.IGNORECASE)
    if range_match:
        mn = int(range_match.group(1))
        mx = int(range_match.group(2))
        if mn < mx and mx <= 30:
            lvl = "entry" if mx <= 2 else ("senior" if mn >= 5 else "mid")
            badge = "Ideal Match (0-2 yrs)" if mn <= 1 else ("Good Match (1-3 yrs)" if mn <= 2 else ("Senior Level (5+ yrs)" if mn >= 5 else "Mid Level (3-5 yrs)"))
            return {"text": f"{mn}-{mx} yrs", "min": mn, "max": mx, "level": lvl, "matchBadge": badge}

    # 5. At least / minimum N years
    min_match = re.search(r"\b(?:at\s*least|minimum|min\.?)\s*([0-9]|1[0-9])\s*(?:years?|yrs?)(?:\s*(?:of\s*)?(?:relevant|industry|work|hands-on)?\s*experience)?\b", text_to_search, re.IGNORECASE)
    if min_match:
        mn = int(min_match.group(1))
        if mn <= 25:
            lvl = "entry" if mn <= 2 else ("mid" if mn < 5 else "senior")
            badge = "Ideal Match (0-2 yrs)" if mn <= 1 else ("Good Match (1-3 yrs)" if mn <= 2 else ("Senior Level (5+ yrs)" if mn >= 5 else "Mid Level (3-5 yrs)"))
            return {"text": f"{mn}+ yrs", "min": mn, "max": mn + 3, "level": lvl, "matchBadge": badge}

    # 6. Explicit plus pattern: e.g., '3+ years of experience', '5+ yrs relevant experience'
    plus_match = re.search(r"\b([0-9]|1[0-9])\s*\+\s*(?:years?|yrs?)\s+(?:of\s+)?(?:relevant|industry|work|hands-on|professional)?\s*experience\b", text_to_search, re.IGNORECASE)
    if plus_match:
        mn = int(plus_match.group(1))
        if mn <= 25:
            lvl = "entry" if mn <= 2 else ("mid" if mn < 5 else "senior")
            badge = "Ideal Match (0-2 yrs)" if mn <= 1 else ("Good Match (1-3 yrs)" if mn <= 2 else ("Senior Level (5+ yrs)" if mn >= 5 else "Mid Level (3-5 yrs)"))
            return {"text": f"{mn}+ yrs", "min": mn, "max": mn + 3, "level": lvl, "matchBadge": badge}

    # 7. 'N years of experience' or 'experience: N years'
    of_exp = re.search(r"\b([0-9]|1[0-9])\s*(?:years?|yrs?)\s+(?:of\s+)?(?:relevant|industry|work|hands-on)?\s*experience\b", text_to_search, re.IGNORECASE)
    if not of_exp:
        of_exp = re.search(r"\b(?:experience|exp)[\s:]+([0-9]|1[0-9])\+?\s*(?:years?|yrs?)\b", text_to_search, re.IGNORECASE)
    if of_exp:
        mn = int(of_exp.group(1))
        if mn <= 25:
            lvl = "entry" if mn <= 2 else ("mid" if mn < 5 else "senior")
            badge = "Ideal Match (0-2 yrs)" if mn <= 1 else ("Good Match (1-3 yrs)" if mn <= 2 else ("Senior Level (5+ yrs)" if mn >= 5 else "Mid Level (3-5 yrs)"))
            return {"text": f"{mn}+ yrs", "min": mn, "max": mn + 2, "level": lvl, "matchBadge": badge}

    # 8. Check for Fresher / Entry Level in description
    if re.search(r"\b(fresher|freshers|campus\s+hire|entry[- ]level|no\s+experience\s+required|0\s*years?)\b", text_to_search, re.IGNORECASE):
        if not re.search(r"mentor\s+(?:junior|entry|intern)", text_to_search, re.IGNORECASE):
            return {"text": "0-1 yrs (Fresher / Entry)", "min": 0, "max": 1, "level": "entry", "matchBadge": "Ideal Match (0-2 yrs)"}

    # 9. Seniority heuristics from title (when JD does not specify explicit years)
    if re.search(r"(?:^|[\s_-])(?:lead|principal|staff|director|architect|head\s+of)(?:$|[\s_-])", t_lower):
        return {"text": "6+ yrs (Lead / Senior)", "min": 6, "max": 12, "level": "senior", "matchBadge": "Senior Level (6+ yrs)"}
    if re.search(r"(?:^|[\s_-])(?:senior|sr\.?)(?:[a-z\s_-]|$)", t_lower) or "senior" in t_lower:
        return {"text": "4+ yrs (Senior)", "min": 4, "max": 8, "level": "senior", "matchBadge": "Senior Level (4+ yrs)"}
    if re.search(r"\b(?:engineer\s*3|engineer\s*iii|sde\s*3|sde\s*iii|level\s*3|l3)\b", t_lower):
        return {"text": "4+ yrs (Level 3 / Senior)", "min": 4, "max": 8, "level": "senior", "matchBadge": "Senior Level (4+ yrs)"}
    if re.search(r"\b(?:engineer\s*2|engineer\s*ii|sde\s*2|sde\s*ii|level\s*2|l2)\b", t_lower):
        return {"text": "2-5 yrs (Mid Level)", "min": 2, "max": 5, "level": "mid", "matchBadge": "Mid Level (2-5 yrs)"}
    if re.search(r"\b(junior|jr\.?|associate)\b", t_lower):
        return {"text": "0-2 yrs (Junior)", "min": 0, "max": 2, "level": "entry", "matchBadge": "Ideal Match (0-2 yrs)"}

    # 10. Conservative fallback: Do NOT hallucinate '1-3 yrs (Standard)'
    return {"text": "Not specified", "min": None, "max": None, "level": "unspecified", "matchBadge": "Check JD"}


def sanitize_with_guard(text):
    """Run text through ai-job-search posting_guard."""
    if not text or not posting_guard:
        return text, {"verdict": "guard_unavailable", "invisible_flagged": 0}
    try:
        clean_text, findings = posting_guard(text, "text")
        return clean_text, {
            "verdict": findings.get("verdict", "posting_guard: clean"),
            "invisible_flagged": findings.get("invisible_flagged", 0),
            "hidden_blocks": len(findings.get("hidden_blocks", [])),
            "instruction_like": len(findings.get("instruction_like", [])),
        }
    except Exception as e:
        return text, {"verdict": f"guard_error: {str(e)}", "invisible_flagged": 0}


def main():
    parser = argparse.ArgumentParser(description="Scrape and guard job listings")
    parser.add_argument("--search", default="all", help="Search query or 'all' for all target roles")
    parser.add_argument("--location", default="India", help="Location filter")
    parser.add_argument("--results", type=int, default=15, help="Max results per site")
    parser.add_argument("--sites", default="indeed,linkedin,naukri,wellfound,yc,simplify,unstop,remote_boards,internshala,wttj", help="Comma-separated sites")
    parser.add_argument("--hours-old", type=int, default=72, help="Max age of listings in hours")
    args = parser.parse_args()

    site_list = [s.strip().lower() for s in args.sites.split(",") if s.strip()]

    search_queries = [args.search]
    if args.search.lower() in ("all", "all roles", "all target roles"):
        search_queries = [
            "Machine Learning Engineer",
            "Computer Vision Engineer",
            "Forward Deployed Engineer",
            "AI Machine Learning Intern",
            "Software Engineer Intern",
            "AI ML Contract Engineer",
        ]

    all_records = []
    seen_urls = set()

    # Define isolated workers so each portal family runs in parallel without starving others
    def run_wellfound():
        if "wellfound" not in site_list:
            return []
        try:
            wf_jobs = scrape_wellfound(args.search, args.location, args.results)
            loc_lower = args.location.lower()
            if ("india" in loc_lower or "remote" in loc_lower) and len(wf_jobs) < args.results:
                remote_wf = scrape_wellfound(args.search, "remote", max_results=max(5, args.results - len(wf_jobs)))
                wf_jobs.extend(remote_wf)
            return wf_jobs
        except Exception as e:
            print(f"[Wellfound] worker error: {e}", file=sys.stderr)
            return []

    def run_yc():
        if not any(s in site_list for s in ("yc", "workatastartup", "ycombinator")):
            return []
        try:
            return scrape_yc(args.search, args.location, args.results)
        except Exception as e:
            print(f"[YC] worker error: {e}", file=sys.stderr)
            return []

    def run_simplify():
        if not any(s in site_list for s in ("simplify", "simplify_github", "github")):
            return []
        try:
            return scrape_simplify_github(args.search, args.location, max(args.results, 20))
        except Exception as e:
            print(f"[SimplifyGitHub] worker error: {e}", file=sys.stderr)
            return []

    def run_unstop():
        if "unstop" not in site_list:
            return []
        try:
            return scrape_unstop(args.search, args.location, max(args.results, 15))
        except Exception as e:
            print(f"[Unstop] worker error: {e}", file=sys.stderr)
            return []

    def run_remote_boards():
        if not any(s in site_list for s in ("remote_boards", "remotive", "arbeitnow", "himalayas")):
            return []
        try:
            return scrape_remote_boards(args.search, args.location, max(args.results, 15))
        except Exception as e:
            print(f"[RemoteBoards] worker error: {e}", file=sys.stderr)
            return []

    def run_wttj():
        if not any(s in site_list for s in ("wttj", "otta", "welcometothejungle")):
            return []
        try:
            return scrape_wttj(args.search, args.location, args.results)
        except Exception as e:
            print(f"[WTTJ] worker error: {e}", file=sys.stderr)
            return []

    def run_internshala():
        if not any(s in site_list for s in ("internshala", "aicte")):
            return []
        try:
            return scrape_internshala(args.search, args.location, args.results)
        except Exception as e:
            print(f"[Internshala] worker error: {e}", file=sys.stderr)
            return []

    def run_jobspy():
        jobspy_supported = {"indeed", "linkedin", "naukri", "glassdoor", "zip_recruiter", "google", "bayt"}
        jobspy_sites = [s for s in site_list if s in jobspy_supported]
        if not jobspy_sites or not scrape_jobs:
            if not scrape_jobs:
                print("[JobSpy] Not installed or unavailable; continuing with startup/direct portals.", file=sys.stderr)
            return []

        loc_lower = args.location.lower()
        indian_locations = ["india", "bengaluru", "bangalore", "delhi", "ncr", "hyderabad", "pune", "mumbai", "noida", "gurgaon", "remote"]
        is_india = any(city in loc_lower for city in indian_locations)
        records = []

        def _query_one(query):
            q_records = []
            try:
                per_query_results = max(5, min(10, args.results))
                q_lower = query.lower()
                jobspy_kwargs = {
                    "site_name": jobspy_sites,
                    "search_term": query,
                    "location": args.location,
                    "results_wanted": per_query_results,
                    "hours_old": args.hours_old,
                    "country_indeed": "India" if is_india else args.location,
                }
                # Only set job_type for contract; do NOT restrict internship queries by job_type
                # because Naukri/LinkedIn frequently omit the structured internship tag.
                if "contract" in q_lower or "freelance" in q_lower:
                    jobspy_kwargs["job_type"] = "contract"
                jobs = scrape_jobs(**jobspy_kwargs)

                if not jobs.empty:
                    for _, row in jobs.iterrows():
                        record = {}
                        for col in jobs.columns:
                            val = row[col]
                            if hasattr(val, "isoformat"):
                                record[col] = val.isoformat()
                            elif isinstance(val, float) and (val != val):
                                record[col] = None
                            else:
                                record[col] = val
                        q_records.append(record)
            except Exception as e:
                print(f"[JobSpy] worker error for '{query}': {e}", file=sys.stderr)
            return q_records

        # Run ALL search queries concurrently so internships & FDE are never skipped
        with ThreadPoolExecutor(max_workers=min(4, max(1, len(search_queries)))) as q_ex:
            q_futures = [q_ex.submit(_query_one, q) for q in search_queries]
            done_q, _ = wait(q_futures, timeout=24)
            for f in done_q:
                try:
                    records.extend(f.result())
                except Exception:
                    pass
        return records

    # Run all portal categories concurrently with a 28-second ceiling
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = [
            executor.submit(run_simplify),
            executor.submit(run_unstop),
            executor.submit(run_remote_boards),
            executor.submit(run_internshala),
            executor.submit(run_wttj),
            executor.submit(run_wellfound),
            executor.submit(run_yc),
            executor.submit(run_jobspy),
        ]
        done, not_done = wait(futures, timeout=28)

    for future in futures:
        try:
            if future in done:
                res = future.result()
                for j in res:
                    url = j.get("job_url") or j.get("link")
                    if url and url not in seen_urls:
                        seen_urls.add(url)
                        all_records.append(j)
                    elif not url:
                        all_records.append(j)
        except Exception as e:
            print(f"[Scraper Aggregator] Error collecting worker results: {e}", file=sys.stderr)

    # 4. Annotate role category, experience, direct ATS flag, and run security sanitization
    for record in all_records:
        # Normalize company name
        c_name = record.get("company_name") or record.get("company") or "Company"
        record["company"] = c_name
        record["company_name"] = c_name

        title = record.get("title") or ""
        raw_desc = record.get("description") or ""
        clean_desc, sec_report = sanitize_with_guard(raw_desc)
        record["description"] = clean_desc
        record["_security"] = sec_report
        record["target_role"] = detect_job_role(title, clean_desc)

        direct_url = record.get("job_url_direct") or record.get("job_url") or record.get("link") or ""
        if "is_direct_ats" not in record:
            record["is_direct_ats"] = is_direct_ats_url(direct_url)

        raw_jt = str(record.get("job_type") or "").lower()
        combined_jt = f"{raw_jt} {title}".lower()
        if "intern" in combined_jt:
            record["job_type"] = "internship"
        elif any(k in combined_jt for k in ["contract", "freelance", "consultant"]):
            record["job_type"] = "contract"
        elif not raw_jt or raw_jt in ("none", "nan"):
            record["job_type"] = "full-time"

        exp = detect_experience(record)
        record["experience_required"] = exp["text"]
        record["experience_min"] = exp["min"]
        record["experience_max"] = exp["max"]
        record["experience_level"] = exp["level"]
        record["experience_match"] = exp["matchBadge"]

    # Ensure UTF-8 output
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(all_records, default=str, ensure_ascii=False))


if __name__ == "__main__":
    main()
