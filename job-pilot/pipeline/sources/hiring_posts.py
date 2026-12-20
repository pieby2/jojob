"""
sources/hiring_posts.py — Discovers <24h "we're hiring" posts on LinkedIn & X via Serper.dev Google Search API.
Never scrapes LinkedIn directly with personal cookies/sessions.
"""

import os
import sys
from datetime import datetime, timezone
import requests

from config import SERPER_QUERIES, MONTHLY_LIMITS


SERPER_ENDPOINT = "https://google.serper.dev/search"


def infer_platform_from_url(url: str) -> str:
    u = (url or "").lower()
    if "x.com" in u or "twitter.com" in u:
        return "x"
    return "linkedin"


def normalize_serper_results(payload: dict, now: datetime = None) -> list:
    now = now or datetime.now(timezone.utc)
    organic = payload.get("organic") or []
    out = []
    for item in organic:
        if not isinstance(item, dict):
            continue
        link = (item.get("link") or "").strip()
        title = (item.get("title") or "").strip()
        snippet = (item.get("snippet") or "").strip()
        if not link or not title:
            continue
        out.append({
            "signal_type": "hiring_post",
            "source_platform": infer_platform_from_url(link),
            "source_url": link,
            "title": title,
            "raw_snippet": snippet[:1200],
            "published_at": now.isoformat(),
        })
    return out


def fetch_hiring_posts(db_client=None, timeout: int = 12) -> list:
    api_key = os.environ.get("SERPER_API_KEY", "").strip()
    if not api_key:
        print("[hiring_posts] SERPER_API_KEY not set; skipping live Serper queries.", file=sys.stderr)
        return []

    all_posts = []
    seen_urls = set()

    for query in SERPER_QUERIES:
        if db_client is not None and not db_client.can_use_api("serper", MONTHLY_LIMITS["serper"]):
            print("[hiring_posts] Monthly Serper quota reached; stopping.", file=sys.stderr)
            break

        try:
            resp = requests.post(
                SERPER_ENDPOINT,
                headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
                json={"q": query, "tbs": "qdr:d", "num": 20},
                timeout=timeout,
            )
            if db_client is not None:
                db_client.increment_api_usage("serper", MONTHLY_LIMITS["serper"])
            if resp.status_code == 429 or resp.status_code >= 400:
                print(f"[hiring_posts] Serper HTTP {resp.status_code}; skipping query.", file=sys.stderr)
                continue

            for post in normalize_serper_results(resp.json()):
                if post["source_url"] not in seen_urls:
                    seen_urls.add(post["source_url"])
                    all_posts.append(post)
        except Exception as e:
            print(f"[hiring_posts] Serper request error: {e}", file=sys.stderr)

    return all_posts
