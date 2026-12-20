"""
main.py — Daily Outreach Radar orchestrator.
Usage:
  python main.py --dry-run
  python main.py --source all|rss|hiring [--json]
"""

import os
import sys
import json
import argparse
from contextlib import redirect_stdout
from datetime import datetime, timezone, timedelta
from pathlib import Path

# Ensure pipeline/ is on sys.path regardless of cwd
PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import OutreachDB
from sources.rss_funding import fetch_funding_signals
from sources.hiring_posts import fetch_hiring_posts, normalize_serper_results
from llm_parser import qualify_signal
from email_finder import resolve_contacts_emails


def get_mock_dry_run_signals() -> list:
    now = datetime.now(timezone.utc)
    serper_mock = {
        "organic": [
            {
                "title": "Rohan Kapoor — Hiring Founding Edge AI Engineer at AeroSight Robotics",
                "link": "https://www.linkedin.com/posts/demo-aerosight-edge-ai",
                "snippet": "We're hiring a Founding Edge AI / Computer Vision Engineer in Bengaluru! Need TFLite/ONNX quantization and <50ms mobile/drone inference. Email rohan@aerosight.ai to apply.",
            },
            {
                "title": "We are hiring a Staff Engineering Manager (8+ years) at LegacyCorp",
                "link": "https://www.linkedin.com/posts/demo-legacycorp-staff",
                "snippet": "Hiring Staff Engineering Manager with 8+ years experience in Java enterprise systems.",
            },
        ]
    }
    rss_mock = [
        {
            "signal_type": "seed_funding",
            "source_platform": "inc42",
            "source_url": "https://inc42.com/buzz/demo-swarvoice-seed-2026",
            "title": "SwarVoice Labs raises $1.5M seed round for Indic Voice AI",
            "raw_snippet": "Co-founder Priya Nair shared that Bengaluru-based SwarVoice Labs (swarvoice.in) raised $1.5M pre-seed/seed for offline Hinglish voice agents.",
            "published_at": (now - timedelta(hours=4)).isoformat(),
        }
    ]
    return normalize_serper_results(serper_mock, now=now) + rss_mock


def run_pipeline(source: str = "all", dry_run: bool = False, db: OutreachDB = None) -> dict:
    db = db or OutreachDB()
    raw_signals = []

    if dry_run:
        raw_signals = get_mock_dry_run_signals()
    else:
        if source in ("all", "rss"):
            raw_signals.extend(fetch_funding_signals())
        if source in ("all", "hiring"):
            raw_signals.extend(fetch_hiring_posts(db_client=db))

    qualified_results = []
    skipped_low_score = 0
    deduped = 0

    for raw in raw_signals:
        url = (raw.get("source_url") or "").strip()
        if not dry_run and url and db.signal_exists(url):
            deduped += 1
            continue

        qual = qualify_signal(raw, db_client=None if dry_run else db, dry_run=dry_run)
        score = int(qual.get("relevance_score") or 0)
        if score < 7:
            skipped_low_score += 1
            continue

        raw_blob = f"{raw.get('title', '')}\n{raw.get('raw_snippet', '')}"
        contacts, pattern = resolve_contacts_emails(
            qual.get("contacts") or [],
            raw_text=raw_blob,
            domain=qual.get("company_domain"),
            db_client=None if dry_run else db,
            known_pattern=db.get_known_pattern_for_domain(qual.get("company_domain") or ""),
            dry_run=dry_run,
        )

        if not dry_run:
            db.upsert_qualified_lead(raw, qual, contacts, pattern)

        qualified_results.append({
            "title": raw.get("title"),
            "source_platform": raw.get("source_platform"),
            "source_url": url,
            "company_name": qual.get("company_name"),
            "company_domain": qual.get("company_domain"),
            "signal_type": qual.get("signal_type"),
            "relevance_score": score,
            "role_mentioned": qual.get("role_mentioned"),
            "matched_proof_hook": qual.get("matched_proof_hook"),
            "contacts": contacts,
        })

    return {
        "ok": True,
        "dry_run": dry_run,
        "source": source,
        "raw_count": len(raw_signals),
        "qualified_count": len(qualified_results),
        "skipped_low_score": skipped_low_score,
        "deduped": deduped,
        "leads": qualified_results,
    }


def main():
    parser = argparse.ArgumentParser(description="Outreach Radar Python Ingestion & Enrichment Pipeline")
    parser.add_argument("--dry-run", action="store_true", help="Run offline with realistic mock RSS & Serper payloads")
    parser.add_argument("--source", choices=["all", "rss", "hiring"], default="all", help="Lead source filter")
    parser.add_argument("--json", action="store_true", help="Emit JSON output only")
    args = parser.parse_args()

    if args.json:
        with redirect_stdout(sys.stderr):
            summary = run_pipeline(source=args.source, dry_run=args.dry_run)
        print(json.dumps(summary, indent=2))
    else:
        summary = run_pipeline(source=args.source, dry_run=args.dry_run)
        print(f"Outreach Radar ({'DRY-RUN' if args.dry_run else 'LIVE'} | source={args.source})")
        print(f"Raw signals: {summary['raw_count']} | Qualified (>=7): {summary['qualified_count']} | Rejected (<7): {summary['skipped_low_score']} | Deduped: {summary['deduped']}")
        for idx, lead in enumerate(summary["leads"], 1):
            print(f"\n[{idx}] {lead['company_name']} ({lead['signal_type']} | {lead['source_platform']}) — Score: {lead['relevance_score']}/10")
            print(f"    Role: {lead['role_mentioned']}")
            print(f"    Hook: {lead['matched_proof_hook']}")
            for ct in lead["contacts"]:
                print(f"    - {ct['name']} ({ct['role']}): {ct['email'] or 'N/A'} [{ct['email_source']} / {ct['confidence']}]")


if __name__ == "__main__":
    main()
