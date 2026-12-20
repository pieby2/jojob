"""
db.py — Unified Outreach Radar persistence layer.
Persists locally to job-pilot/data/outreach.json (pre-seeded with 8 realistic AI/CV/Seed demo records)
and optionally mirrors to Supabase when SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY are configured.
"""

import os
import sys
import json
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests

from config import MONTHLY_LIMITS


DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "outreach.json"
IST_TZ = timezone(timedelta(hours=5, minutes=30))


def current_month_key(now: datetime = None) -> str:
    now = now or datetime.now(timezone.utc)
    return now.strftime("%Y-%m")


def _default_api_usage(now: datetime = None) -> dict:
    mk = current_month_key(now)
    return {
        prov: {"provider": prov, "month_key": mk, "used_count": 0, "monthly_limit": limit}
        for prov, limit in MONTHLY_LIMITS.items()
    }


def _demo_seed_data() -> dict:
    now = datetime.now(timezone.utc)
    mk = current_month_key(now)

    companies = [
        {"id": "11111111-1111-4111-8111-111111111101", "name": "VayuEdge Robotics", "domain": "vayuedge.ai", "one_line_summary": "Edge vision & autonomous warehouse drone inspection in Bengaluru.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111102", "name": "BhashaVoice AI", "domain": "bhashavoice.in", "one_line_summary": "Low-latency offline Hinglish & Indic voice agents for Bharat commerce.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111103", "name": "Nidaan Imaging", "domain": "nidaanimaging.com", "one_line_summary": "On-device CT-MRI medical scan fusion & point-of-care diagnostics.", "known_email_pattern": "first.last@domain"},
        {"id": "11111111-1111-4111-8111-111111111104", "name": "Kinetix Quant Labs", "domain": "kinetixquant.io", "one_line_summary": "Sub-second systematic equities execution using state-space ML models.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111105", "name": "DrishtiCam Systems", "domain": "drishticam.ai", "one_line_summary": "Mobile camera pose & retail shelf analytics running on Android NNAPI.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111106", "name": "Pragna Tutor AI", "domain": "pragnatutor.in", "one_line_summary": "Adaptive STEM & sign-language computer vision tutor for Tier-2 schools.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111107", "name": "Vortex Inference", "domain": "vortexinference.dev", "one_line_summary": "FastAPI + quantized model serving control plane for edge & cloud GPUs.", "known_email_pattern": "first@domain"},
        {"id": "11111111-1111-4111-8111-111111111108", "name": "Kavach Vision", "domain": "kavachvision.com", "one_line_summary": "YC-backed industrial safety & PPE vision alerts on ruggedized devices.", "known_email_pattern": "first@domain"},
    ]

    signals = [
        {"id": "22222222-2222-4222-8222-222222222201", "company_id": "11111111-1111-4111-8111-111111111101", "signal_type": "hiring_post", "source_platform": "linkedin", "source_url": "https://www.linkedin.com/posts/demo-vayuedge-edge-cv", "title": "Hiring Founding Edge CV Engineer (Bengaluru)", "raw_snippet": "We are hiring a Founding Computer Vision / Edge AI Engineer in Bengaluru to shrink our detection models below 10 MB with TFLite/ONNX. Email rohan@vayuedge.ai or DM.", "role_mentioned": "Founding Edge AI / CV Engineer", "relevance_score": 10, "matched_proof_hook": "Cut SSD MobileNet V2 97.4% & MoveNet 59.4% via uint8 TFLite quantization", "published_at": (now - timedelta(hours=3)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222202", "company_id": "11111111-1111-4111-8111-111111111102", "signal_type": "seed_funding", "source_platform": "inc42", "source_url": "https://inc42.com/buzz/demo-bhashavoice-seed-round", "title": "BhashaVoice AI raises $1.8M seed round for offline Hinglish voice AI", "raw_snippet": "Bengaluru startup BhashaVoice AI raised $1.8M in seed funding to scale offline Hinglish speech recognition on budget smartphones.", "role_mentioned": "Applied ML Engineer (Voice/Indic)", "relevance_score": 9, "matched_proof_hook": "Built offline Hinglish/en-IN voice parser (phonetic/Levenshtein + streaming)", "published_at": (now - timedelta(hours=6)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222203", "company_id": "11111111-1111-4111-8111-111111111103", "signal_type": "seed_funding", "source_platform": "entrackr", "source_url": "https://entrackr.com/demo-nidaan-imaging-pre-seed", "title": "Nidaan Imaging secures $900K pre-seed for portable CT-MRI AI", "raw_snippet": "Healthtech startup Nidaan Imaging closed $900K pre-seed to bring real-time medical image fusion and edge diagnostics to clinics.", "role_mentioned": "Computer Vision Research Engineer", "relevance_score": 9, "matched_proof_hook": "Published INCSTIC 2025 CT-MRI medical image fusion + <50ms edge vision", "published_at": (now - timedelta(hours=11)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222204", "company_id": "11111111-1111-4111-8111-111111111104", "signal_type": "hiring_post", "source_platform": "x", "source_url": "https://x.com/demo_kinetix/status/100004", "title": "We are hiring an ML Engineer for PyTorch time-series models (Remote)", "raw_snippet": "We are hiring an early-career ML Engineer comfortable with PyTorch, Transformers/Mamba, and walk-forward backtesting. Reach out directly.", "role_mentioned": "ML Engineer (Time-Series)", "relevance_score": 9, "matched_proof_hook": "Built AlphaSense AI (TFT + Bi-Mamba + GAT; 67.1% accuracy, 142 trades)", "published_at": (now - timedelta(hours=5)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222205", "company_id": "11111111-1111-4111-8111-111111111105", "signal_type": "hiring_post", "source_platform": "linkedin", "source_url": "https://www.linkedin.com/posts/demo-drishticam-mobile-cv", "title": "Looking for On-Device ML Engineer (Kotlin / Swift / MediaPipe)", "raw_snippet": "Building real-time mobile CV on CameraX & AVFoundation at 20+ FPS. 0-2 YOE builders welcome!", "role_mentioned": "On-Device ML Engineer", "relevance_score": 10, "matched_proof_hook": "Shipped MediaPipe 3D tracking in Kotlin/CameraX & Swift holding <50ms", "published_at": (now - timedelta(hours=8)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222206", "company_id": "11111111-1111-4111-8111-111111111106", "signal_type": "seed_funding", "source_platform": "yourstory", "source_url": "https://yourstory.com/demo-pragna-tutor-seed", "title": "Pragna Tutor AI raises $1.2M seed for multimodal Indic learning", "raw_snippet": "Edtech AI startup Pragna Tutor raised $1.2M to deploy interactive finger-counting and Indic voice tutoring offline.", "role_mentioned": "Founding AI Engineer", "relevance_score": 8, "matched_proof_hook": "Shipped 5 offline AI apps across 11 languages + 2D finger-counting classifier", "published_at": (now - timedelta(hours=18)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222207", "company_id": "11111111-1111-4111-8111-111111111107", "signal_type": "hiring_post", "source_platform": "x", "source_url": "https://x.com/demo_vortex/status/100007", "title": "Hiring Founding AI Backend / MLOps Engineer (FastAPI + Docker)", "raw_snippet": "Just raised pre-seed. Hiring an engineer who knows FastAPI, PyTorch, FAISS, Docker, and CI/CD inside out. Remote India/Global.", "role_mentioned": "Founding AI Backend Engineer", "relevance_score": 8, "matched_proof_hook": "Production FastAPI + PyTorch + FAISS + Docker/K8s/CI/CD pipeline experience", "published_at": (now - timedelta(hours=14)).isoformat()},
        {"id": "22222222-2222-4222-8222-222222222208", "company_id": "11111111-1111-4111-8111-111111111108", "signal_type": "hiring_post", "source_platform": "linkedin", "source_url": "https://www.linkedin.com/posts/demo-kavach-yc-cv", "title": "YC-backed Kavach Vision hiring Computer Vision Engineer (Delhi NCR / Remote)", "raw_snippet": "Fresh off YC, hiring 0-2 YOE Computer Vision Engineer for edge camera streams & SkSL/NNAPI optimization.", "role_mentioned": "Computer Vision Engineer", "relevance_score": 9, "matched_proof_hook": "Shipped 5 offline CV apps at $0 GPU cost + SkSL shader fusion optimization", "published_at": (now - timedelta(hours=2)).isoformat()},
    ]

    contacts = [
        {"id": "33333333-3333-4333-8333-333333333301", "company_id": "11111111-1111-4111-8111-111111111101", "signal_id": "22222222-2222-4222-8222-222222222201", "name": "Rohan Verma", "role": "Co-founder & CTO", "email": "rohan@vayuedge.ai", "email_source": "scraped", "confidence": "scraped", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333302", "company_id": "11111111-1111-4111-8111-111111111101", "signal_id": "22222222-2222-4222-8222-222222222201", "name": "Ananya Nair", "role": "Co-founder & CEO", "email": "ananya@vayuedge.ai", "email_source": "pattern_reuse", "confidence": "likely", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333303", "company_id": "11111111-1111-4111-8111-111111111102", "signal_id": "22222222-2222-4222-8222-222222222202", "name": "Siddharth Rao", "role": "Founder & CEO", "email": "siddharth@bhashavoice.in", "email_source": "hunter", "confidence": "verified", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333304", "company_id": "11111111-1111-4111-8111-111111111103", "signal_id": "22222222-2222-4222-8222-222222222203", "name": "Dr. Meera Kulkarni", "role": "Co-founder & Chief Scientist", "email": "meera.kulkarni@nidaanimaging.com", "email_source": "prospeo", "confidence": "verified", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333305", "company_id": "11111111-1111-4111-8111-111111111104", "signal_id": "22222222-2222-4222-8222-222222222204", "name": "Kabir Malhotra", "role": "Co-founder & Quant Lead", "email": "kabir@kinetixquant.io", "email_source": "mx_guess", "confidence": "guessed", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333306", "company_id": "11111111-1111-4111-8111-111111111105", "signal_id": "22222222-2222-4222-8222-222222222205", "name": "Arjun Deshmukh", "role": "VP Engineering", "email": "arjun@drishticam.ai", "email_source": "apollo", "confidence": "verified", "status": "emailed", "notes": "Sent TFLite quantization metric note", "emailed_at": (now - timedelta(hours=1)).isoformat()},
        {"id": "33333333-3333-4333-8333-333333333307", "company_id": "11111111-1111-4111-8111-111111111106", "signal_id": "22222222-2222-4222-8222-222222222206", "name": "Neha Joshi", "role": "Co-founder & CTO", "email": "neha@pragnatutor.in", "email_source": "mx_guess", "confidence": "guessed", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333308", "company_id": "11111111-1111-4111-8111-111111111107", "signal_id": "22222222-2222-4222-8222-222222222207", "name": "Devansh Kapoor", "role": "Co-founder", "email": "devansh@vortexinference.dev", "email_source": "scraped", "confidence": "scraped", "status": "new", "notes": "", "emailed_at": None},
        {"id": "33333333-3333-4333-8333-333333333309", "company_id": "11111111-1111-4111-8111-111111111108", "signal_id": "22222222-2222-4222-8222-222222222208", "name": "Vikramaditya Sen", "role": "Co-founder & CTO", "email": "vikramaditya@kavachvision.com", "email_source": "mx_guess", "confidence": "guessed", "status": "new", "notes": "", "emailed_at": None},
    ]

    usage = _default_api_usage(now)
    usage["serper"]["used_count"] = 18
    usage["prospeo"]["used_count"] = 4
    usage["apollo"]["used_count"] = 3
    usage["hunter"]["used_count"] = 2
    usage["gemini"]["used_count"] = 12
    for v in usage.values():
        v["month_key"] = mk

    return {"companies": companies, "signals": signals, "contacts": contacts, "api_usage": usage}


class OutreachDB:
    def __init__(self, data_file: Path = DATA_FILE):
        self.data_file = Path(data_file)
        self.supabase_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
        self.supabase_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        self.state = self._load()

    def _load(self) -> dict:
        self.data_file.parent.mkdir(parents=True, exist_ok=True)
        if self.data_file.exists():
            try:
                data = json.loads(self.data_file.read_text(encoding="utf-8"))
                if isinstance(data, dict) and "signals" in data and "contacts" in data:
                    if "api_usage" not in data:
                        data["api_usage"] = _default_api_usage()
                    return data
            except Exception:
                pass
        seed = _demo_seed_data()
        self.data_file.write_text(json.dumps(seed, indent=2), encoding="utf-8")
        return seed

    def save(self):
        self.data_file.parent.mkdir(parents=True, exist_ok=True)
        self.data_file.write_text(json.dumps(self.state, indent=2), encoding="utf-8")

    def _sb_headers(self) -> dict:
        return {
            "apikey": self.supabase_key,
            "Authorization": f"Bearer {self.supabase_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation,resolution=merge-duplicates",
        }

    def _sb_enabled(self) -> bool:
        return bool(self.supabase_url and self.supabase_key)

    def _ensure_usage_row(self, provider: str, monthly_limit: int) -> dict:
        mk = current_month_key()
        usage = self.state.setdefault("api_usage", {})
        row = usage.get(provider)
        if not row or row.get("month_key") != mk:
            row = {"provider": provider, "month_key": mk, "used_count": 0, "monthly_limit": monthly_limit}
            usage[provider] = row
        return row

    def can_use_api(self, provider: str, monthly_limit: int) -> bool:
        row = self._ensure_usage_row(provider, monthly_limit)
        return int(row.get("used_count", 0)) < int(row.get("monthly_limit", monthly_limit))

    def increment_api_usage(self, provider: str, monthly_limit: int):
        row = self._ensure_usage_row(provider, monthly_limit)
        row["used_count"] = int(row.get("used_count", 0)) + 1
        self.save()
        if self._sb_enabled():
            try:
                requests.post(
                    f"{self.supabase_url}/rest/v1/api_usage?on_conflict=provider,month_key",
                    headers=self._sb_headers(),
                    json=row,
                    timeout=6,
                )
            except Exception:
                pass

    def get_known_pattern_for_domain(self, domain: str) -> str | None:
        if not domain:
            return None
        dom = domain.lower().strip()
        for c in self.state.get("companies", []):
            if (c.get("domain") or "").lower() == dom and c.get("known_email_pattern"):
                return c["known_email_pattern"]
        return None

    def signal_exists(self, source_url: str) -> bool:
        u = (source_url or "").strip()
        return any((s.get("source_url") or "").strip() == u for s in self.state.get("signals", []))

    def upsert_qualified_lead(self, raw_signal: dict, qualified: dict, contacts: list, pattern: str | None) -> dict:
        comp_name = (qualified.get("company_name") or "AI Startup").strip()
        domain = (qualified.get("company_domain") or "").strip().lower() or None

        company = None
        for c in self.state["companies"]:
            if (domain and (c.get("domain") or "").lower() == domain) or c["name"].lower() == comp_name.lower():
                company = c
                break

        if not company:
            company = {
                "id": str(uuid.uuid4()),
                "name": comp_name,
                "domain": domain,
                "one_line_summary": qualified.get("one_line_summary") or "",
                "known_email_pattern": pattern,
            }
            self.state["companies"].append(company)
        else:
            if domain and not company.get("domain"):
                company["domain"] = domain
            if pattern and not company.get("known_email_pattern"):
                company["known_email_pattern"] = pattern
            if qualified.get("one_line_summary"):
                company["one_line_summary"] = qualified["one_line_summary"]

        src_url = (raw_signal.get("source_url") or "").strip()
        existing_sig = next((s for s in self.state["signals"] if s.get("source_url") == src_url), None)
        if existing_sig:
            signal = existing_sig
        else:
            signal = {
                "id": str(uuid.uuid4()),
                "company_id": company["id"],
                "signal_type": qualified.get("signal_type") or raw_signal.get("signal_type") or "hiring_post",
                "source_platform": raw_signal.get("source_platform") or "linkedin",
                "source_url": src_url,
                "title": raw_signal.get("title") or comp_name,
                "raw_snippet": raw_signal.get("raw_snippet") or "",
                "role_mentioned": qualified.get("role_mentioned") or "AI/ML Engineer",
                "relevance_score": int(qualified.get("relevance_score") or 7),
                "matched_proof_hook": qualified.get("matched_proof_hook") or "",
                "published_at": raw_signal.get("published_at") or datetime.now(timezone.utc).isoformat(),
            }
            self.state["signals"].insert(0, signal)

        for ct in contacts[:3]:
            cname = (ct.get("name") or "").strip()
            if not cname:
                continue
            existing_ct = next(
                (x for x in self.state["contacts"] if x["company_id"] == company["id"] and x["name"].lower() == cname.lower()),
                None,
            )
            if existing_ct:
                continue
            self.state["contacts"].append({
                "id": str(uuid.uuid4()),
                "company_id": company["id"],
                "signal_id": signal["id"],
                "name": cname,
                "role": ct.get("role") or "Founder",
                "email": ct.get("email"),
                "email_source": ct.get("email_source") or "none",
                "confidence": ct.get("confidence") or "missing",
                "status": ct.get("status") or "new",
                "notes": ct.get("notes") or "",
                "emailed_at": None,
            })

        self.save()
        if self._sb_enabled():
            self._sync_to_supabase(company, signal, contacts)
        return signal

    def _sync_to_supabase(self, company: dict, signal: dict, contacts: list):
        try:
            requests.post(
                f"{self.supabase_url}/rest/v1/companies",
                headers=self._sb_headers(),
                json=company,
                timeout=6,
            )
            requests.post(
                f"{self.supabase_url}/rest/v1/signals?on_conflict=source_url",
                headers=self._sb_headers(),
                json=signal,
                timeout=6,
            )
            for ct in self.state["contacts"]:
                if ct.get("signal_id") == signal["id"]:
                    requests.post(
                        f"{self.supabase_url}/rest/v1/contacts",
                        headers=self._sb_headers(),
                        json=ct,
                        timeout=6,
                    )
        except Exception as e:
            print(f"[db] Supabase mirror warning: {e}", file=sys.stderr)
