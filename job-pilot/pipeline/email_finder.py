"""
email_finder.py — Free 4-step ₹0 email discovery waterfall for leads with relevance_score >= 7:
  1. Regex scrape (free)
  2. Same-domain pattern reuse (free)
  3. Free-tier API waterfall: Prospeo -> Apollo -> Hunter -> Snov (strictly within monthly caps)
  4. Founder pattern guess + live MX check via dnspython (free)
"""

import os
import re
import requests

try:
    import dns.resolver
except ImportError:
    dns = None

from config import MONTHLY_LIMITS


IGNORED_PREFIXES = (
    "noreply@",
    "no-reply@",
    "support@",
    "info@",
    "press@",
    "hello@",
    "jobs@",
    "careers@",
    "notifications@",
)

EMAIL_RE = re.compile(r"\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b")


def scrape_emails_from_text(text: str) -> list:
    found = []
    seen = set()
    for match in EMAIL_RE.findall(str(text or "")):
        em = match.strip().lower()
        if any(em.startswith(p) for p in IGNORED_PREFIXES):
            continue
        if em not in seen:
            seen.add(em)
            found.append(em)
    return found


def split_name(full_name: str) -> tuple[str, str]:
    clean = re.sub(r"^(dr|mr|ms|mrs|prof)\.?\s+", "", str(full_name or "").strip(), flags=re.IGNORECASE)
    parts = [re.sub(r"[^a-z]", "", p.lower()) for p in clean.split() if p.strip()]
    parts = [p for p in parts if p]
    if not parts:
        return "", ""
    if len(parts) == 1:
        return parts[0], ""
    return parts[0], parts[-1]


def infer_email_pattern(email: str, full_name: str) -> str:
    if "@" not in (email or ""):
        return "first@domain"
    local = email.split("@", 1)[0].lower()
    first, last = split_name(full_name)
    if first and last:
        if local == f"{first}.{last}":
            return "first.last@domain"
        if local == f"{first[0]}{last}":
            return "flast@domain"
        if local == f"{first}{last}":
            return "firstlast@domain"
    return "first@domain"


def apply_email_pattern(full_name: str, domain: str, pattern: str = "first@domain") -> str | None:
    first, last = split_name(full_name)
    if not first or not domain:
        return None
    dom = domain.lower().strip()
    if pattern == "first.last@domain" and last:
        return f"{first}.{last}@{dom}"
    if pattern == "flast@domain" and last:
        return f"{first[0]}{last}@{dom}"
    if pattern == "firstlast@domain" and last:
        return f"{first}{last}@{dom}"
    return f"{first}@{dom}"


def check_mx_record(domain: str) -> bool:
    if not domain or dns is None:
        return False
    try:
        answers = dns.resolver.resolve(domain.strip(), "MX", lifetime=4.0)
        return len(answers) > 0
    except Exception:
        return False


def _lookup_prospeo(name: str, domain: str, api_key: str) -> str | None:
    first, last = split_name(name)
    if not first or not last:
        return None
    resp = requests.post(
        "https://api.prospeo.io/email-finder",
        headers={"X-KEY": api_key, "Content-Type": "application/json"},
        json={"first_name": first, "last_name": last, "company": domain},
        timeout=10,
    )
    if resp.status_code >= 400:
        return None
    data = resp.json()
    return (data.get("response") or {}).get("email") or data.get("email")


def _lookup_apollo(name: str, domain: str, api_key: str) -> str | None:
    first, last = split_name(name)
    if not first:
        return None
    resp = requests.post(
        "https://api.apollo.io/v1/people/match",
        headers={"X-Api-Key": api_key, "Content-Type": "application/json"},
        json={"first_name": first, "last_name": last, "organization_domain": domain},
        timeout=10,
    )
    if resp.status_code >= 400:
        return None
    person = resp.json().get("person") or {}
    return person.get("email")


def _lookup_hunter(name: str, domain: str, api_key: str) -> str | None:
    first, last = split_name(name)
    if not first or not last:
        return None
    resp = requests.get(
        "https://api.hunter.io/v2/email-finder",
        params={"domain": domain, "first_name": first, "last_name": last, "api_key": api_key},
        timeout=10,
    )
    if resp.status_code >= 400:
        return None
    return (resp.json().get("data") or {}).get("email")


def _lookup_snov(name: str, domain: str, api_key: str) -> str | None:
    first, last = split_name(name)
    if not first or not last:
        return None
    resp = requests.post(
        "https://api.snov.io/v1/get-emails-from-names",
        json={"domain": domain, "firstName": first, "lastName": last, "access_token": api_key},
        timeout=10,
    )
    if resp.status_code >= 400:
        return None
    emails = (resp.json().get("data") or {}).get("emails") or []
    return emails[0].get("email") if emails and isinstance(emails[0], dict) else None


API_WATERFALL = [
    ("prospeo", "PROSPEO_API_KEY", _lookup_prospeo),
    ("apollo", "APOLLO_API_KEY", _lookup_apollo),
    ("hunter", "HUNTER_API_KEY", _lookup_hunter),
    ("snov", "SNOV_API_KEY", _lookup_snov),
]


def resolve_contacts_emails(
    contacts: list,
    raw_text: str,
    domain: str | None,
    db_client=None,
    known_pattern: str | None = None,
    mx_checker=None,
    dry_run: bool = False,
) -> tuple[list, str | None]:
    """
    Execute the 4-step free email waterfall across up to 3 contacts for a qualified lead.
    Returns (enriched_contacts, discovered_pattern).
    """
    mx_fn = mx_checker or check_mx_record
    scraped_emails = scrape_emails_from_text(raw_text)
    pattern = known_pattern

    if not pattern and domain and db_client is not None:
        pattern = db_client.get_known_pattern_for_domain(domain)

    # Check if scraped email matches any contact or domain to seed pattern
    if scraped_emails and not pattern and domain:
        for em in scraped_emails:
            if em.endswith(f"@{domain.lower()}"):
                if contacts:
                    pattern = infer_email_pattern(em, contacts[0].get("name", ""))
                break

    enriched = []
    mx_ok = None

    for idx, c in enumerate(contacts[:3]):
        name = (c.get("name") or "").strip()
        role = (c.get("role") or "Founder / Hiring Lead").strip()
        first, _ = split_name(name)

        email = None
        source = "none"
        confidence = "missing"

        # Step 1: Regex Scrape (₹0)
        if scraped_emails:
            # Prefer email matching contact's first name, else give first contact the primary scraped email
            matched = next((em for em in scraped_emails if first and first in em.split("@")[0]), None)
            if matched:
                email = matched
            elif idx == 0:
                email = scraped_emails[0]
            if email:
                source = "scraped"
                confidence = "scraped"
                if domain and email.endswith(f"@{domain.lower()}") and not pattern:
                    pattern = infer_email_pattern(email, name)

        # Step 2: Same-Domain Pattern Reuse (₹0)
        if not email and domain and pattern and "hiring team" not in name.lower():
            reused = apply_email_pattern(name, domain, pattern)
            if reused:
                email = reused
                source = "pattern_reuse"
                confidence = "likely"

        # Step 3: Free API Waterfall (₹0 within monthly caps)
        if not email and domain and not dry_run and "hiring team" not in name.lower():
            for provider, env_var, lookup_fn in API_WATERFALL:
                api_key = os.environ.get(env_var, "").strip()
                if not api_key:
                    continue
                if db_client is not None and not db_client.can_use_api(provider, MONTHLY_LIMITS[provider]):
                    continue
                try:
                    found = lookup_fn(name, domain, api_key)
                    if db_client is not None:
                        db_client.increment_api_usage(provider, MONTHLY_LIMITS[provider])
                    if found:
                        email = found.strip().lower()
                        source = provider
                        confidence = "verified"
                        pattern = infer_email_pattern(email, name)
                        break
                except Exception:
                    continue

        # Step 4: Founder Pattern Guess + Live MX Check (₹0)
        if not email and domain and "hiring team" not in name.lower():
            if mx_ok is None:
                mx_ok = False if dry_run and mx_checker is None else mx_fn(domain)
            if mx_ok:
                guessed = apply_email_pattern(name, domain, pattern or "first@domain")
                if guessed:
                    email = guessed
                    source = "mx_guess"
                    confidence = "guessed"

        enriched.append({
            "name": name,
            "role": role,
            "email": email,
            "email_source": source,
            "confidence": confidence,
            "status": "new",
            "notes": "",
        })

    return enriched, pattern
