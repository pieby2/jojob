import sys
from pathlib import Path
from datetime import datetime, timezone, timedelta

PIPELINE_DIR = Path(__file__).resolve().parent.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from sources.rss_funding import filter_funding_entries, parse_rss_xml_fallback
from sources.hiring_posts import normalize_serper_results, infer_platform_from_url


def test_filter_funding_entries_keeps_recent_seed_and_drops_old_or_unrelated():
    now = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
    recent_str = (now - timedelta(hours=6)).strftime("%a, %d %b %Y %H:%M:%S +0000")
    old_str = (now - timedelta(hours=72)).strftime("%a, %d %b %Y %H:%M:%S +0000")

    raw_entries = [
        {
            "title": "VayuEdge raises $1.5M seed round for Edge AI",
            "link": "https://inc42.com/buzz/vayuedge-seed",
            "summary": "Seed funding led by angels",
            "published": recent_str,
        },
        {
            "title": "OldCorp raises $2M seed round",
            "link": "https://inc42.com/buzz/oldcorp-seed",
            "summary": "Too old",
            "published": old_str,
        },
        {
            "title": "Top 10 Smartphones in India 2026",
            "link": "https://inc42.com/buzz/phones",
            "summary": "Consumer gadget review",
            "published": recent_str,
        },
    ]

    kept = filter_funding_entries(raw_entries, "inc42", max_age_hours=48, now=now)
    assert len(kept) == 1
    assert kept[0]["signal_type"] == "seed_funding"
    assert kept[0]["source_platform"] == "inc42"
    assert kept[0]["source_url"] == "https://inc42.com/buzz/vayuedge-seed"


def test_parse_rss_xml_fallback():
    xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0">
      <channel>
        <item>
          <title>BhashaVoice raises pre-seed funding</title>
          <link>https://entrackr.com/bhashavoice</link>
          <description>Indic voice AI startup</description>
          <pubDate>Wed, 16 Dec 2026 08:00:00 +0000</pubDate>
        </item>
      </channel>
    </rss>"""
    entries = parse_rss_xml_fallback(xml)
    assert len(entries) == 1
    assert "BhashaVoice" in entries[0]["title"]


def test_normalize_serper_results_and_platform_inference():
    assert infer_platform_from_url("https://x.com/founder/status/123") == "x"
    assert infer_platform_from_url("https://www.linkedin.com/posts/abc") == "linkedin"

    payload = {
        "organic": [
            {
                "title": "We're hiring a Founding CV Engineer",
                "link": "https://x.com/builder/status/999",
                "snippet": "Edge AI with TFLite and PyTorch in Bengaluru",
            }
        ]
    }
    res = normalize_serper_results(payload)
    assert len(res) == 1
    assert res[0]["source_platform"] == "x"
    assert res[0]["signal_type"] == "hiring_post"
