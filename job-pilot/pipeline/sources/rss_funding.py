"""
sources/rss_funding.py — Fetches seed/pre-seed startup funding news from RSS feeds (last 48h).
Uses feedparser when installed, with standard-library ElementTree fallback.
"""

import re
import sys
import time
import calendar
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from html import unescape

import requests

try:
    import feedparser
except ImportError:
    feedparser = None

from config import RSS_FEEDS, FUNDING_KEYWORDS, get_extra_rss_feeds


HEADERS = {
    "User-Agent": "OutreachRadar/1.0 (+https://github.com/pieby2)",
    "Accept": "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
}


def _strip_html(text: str) -> str:
    cleaned = unescape(str(text or ""))
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_dt(entry_struct=None, raw_str: str = None):
    if entry_struct:
        try:
            ts = calendar.timegm(entry_struct)
            return datetime.fromtimestamp(ts, tz=timezone.utc)
        except Exception:
            pass
    if raw_str:
        try:
            dt = parsedate_to_datetime(raw_str.strip())
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except Exception:
            pass
        try:
            dt = datetime.fromisoformat(raw_str.strip().replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except Exception:
            pass
    return None


def matches_funding_keywords(title: str, snippet: str) -> bool:
    blob = f"{title} {snippet}".lower()
    return any(re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", blob) for kw in FUNDING_KEYWORDS)


def parse_rss_xml_fallback(xml_text: str):
    entries = []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return entries

    # RSS 2.0 <item>
    for item in root.findall(".//item"):
        entries.append({
            "title": (item.findtext("title") or "").strip(),
            "link": (item.findtext("link") or "").strip(),
            "summary": (item.findtext("description") or "").strip(),
            "published": (item.findtext("pubDate") or "").strip(),
        })
    # Atom <entry>
    if not entries:
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        for ent in root.findall(".//atom:entry", ns) or root.findall(".//entry"):
            link_el = ent.find("atom:link", ns) or ent.find("link")
            link = link_el.attrib.get("href", "") if link_el is not None else ""
            title = (ent.findtext("atom:title", default="", namespaces=ns) or ent.findtext("title") or "").strip()
            summary = (ent.findtext("atom:summary", default="", namespaces=ns) or ent.findtext("summary") or ent.findtext("content") or "").strip()
            pub = (ent.findtext("atom:updated", default="", namespaces=ns) or ent.findtext("updated") or ent.findtext("published") or "").strip()
            entries.append({"title": title, "link": link, "summary": summary, "published": pub})
    return entries


def filter_funding_entries(raw_entries: list, source_platform: str, max_age_hours: int = 48, now: datetime = None):
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=max_age_hours)
    results = []
    seen_urls = set()

    for entry in raw_entries:
        url = (entry.get("link") or "").strip()
        title = _strip_html(entry.get("title") or "")
        snippet = _strip_html(entry.get("summary") or entry.get("description") or "")
        if not url or not title or url in seen_urls:
            continue

        pub_dt = _parse_dt(entry.get("published_parsed"), entry.get("published"))
        if pub_dt and pub_dt < cutoff:
            continue

        if not matches_funding_keywords(title, snippet):
            continue

        seen_urls.add(url)
        results.append({
            "signal_type": "seed_funding",
            "source_platform": source_platform,
            "source_url": url,
            "title": title,
            "raw_snippet": snippet[:1200],
            "published_at": (pub_dt or now).isoformat(),
        })
    return results


def fetch_funding_signals(max_age_hours: int = 48, timeout: int = 12):
    feeds = list(RSS_FEEDS) + get_extra_rss_feeds()
    all_signals = []
    seen_urls = set()

    for platform, url in feeds:
        try:
            resp = requests.get(url, headers=HEADERS, timeout=timeout)
            resp.raise_for_status()
            if feedparser is not None:
                parsed = feedparser.parse(resp.text)
                entries = [
                    {
                        "title": e.get("title", ""),
                        "link": e.get("link", ""),
                        "summary": e.get("summary", e.get("description", "")),
                        "published": e.get("published", e.get("updated", "")),
                        "published_parsed": e.get("published_parsed") or e.get("updated_parsed"),
                    }
                    for e in (parsed.entries or [])
                ]
            else:
                entries = parse_rss_xml_fallback(resp.text)

            for sig in filter_funding_entries(entries, platform, max_age_hours=max_age_hours):
                if sig["source_url"] not in seen_urls:
                    seen_urls.add(sig["source_url"])
                    all_signals.append(sig)
        except Exception as e:
            print(f"[rss_funding] Warning fetching {platform} ({url}): {e}", file=sys.stderr)
    return all_signals
