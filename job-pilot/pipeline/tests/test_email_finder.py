import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from email_finder import (
    scrape_emails_from_text,
    infer_email_pattern,
    resolve_contacts_emails,
)


def test_scrape_emails_filters_generic_addresses():
    text = "Contact support@startup.ai or info@startup.ai or founder rohan@startup.ai (noreply@startup.ai)"
    found = scrape_emails_from_text(text)
    assert found == ["rohan@startup.ai"]


def test_waterfall_step1_scrape_and_step2_pattern_reuse():
    contacts = [
        {"name": "Rohan Verma", "role": "Co-founder & CTO"},
        {"name": "Ananya Nair", "role": "Co-founder & CEO"},
    ]
    enriched, pattern = resolve_contacts_emails(
        contacts,
        raw_text="Reach out to rohan@vayuedge.ai for founding edge CV roles!",
        domain="vayuedge.ai",
        dry_run=True,
    )
    assert pattern == "first@domain"
    assert enriched[0]["email"] == "rohan@vayuedge.ai"
    assert enriched[0]["email_source"] == "scraped"
    assert enriched[0]["confidence"] == "scraped"

    assert enriched[1]["email"] == "ananya@vayuedge.ai"
    assert enriched[1]["email_source"] == "pattern_reuse"
    assert enriched[1]["confidence"] == "likely"


def test_waterfall_step4_mx_guess_when_mx_exists():
    contacts = [{"name": "Meera Kulkarni", "role": "Co-founder"}]
    enriched, _ = resolve_contacts_emails(
        contacts,
        raw_text="Seed round raised by Nidaan Imaging",
        domain="nidaanimaging.com",
        mx_checker=lambda d: d == "nidaanimaging.com",
        dry_run=True,
    )
    assert enriched[0]["email"] == "meera@nidaanimaging.com"
    assert enriched[0]["email_source"] == "mx_guess"
    assert enriched[0]["confidence"] == "guessed"


def test_infer_email_pattern_variants():
    assert infer_email_pattern("meera.kulkarni@acme.ai", "Dr. Meera Kulkarni") == "first.last@domain"
    assert infer_email_pattern("rohan@acme.ai", "Rohan Verma") == "first@domain"
