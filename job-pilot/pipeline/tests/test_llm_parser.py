import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from llm_parser import qualify_signal_heuristic


def test_rejects_senior_4_plus_yoe_and_agencies():
    senior_post = {
        "signal_type": "hiring_post",
        "source_platform": "linkedin",
        "source_url": "https://www.linkedin.com/posts/staff-role",
        "title": "Hiring Staff ML Engineer (6+ years experience)",
        "raw_snippet": "Must have 6+ years of experience leading large teams.",
    }
    res = qualify_signal_heuristic(senior_post)
    assert res["relevance_score"] <= 4
    assert res["reject_reason"] is not None

    agency_post = {
        "signal_type": "hiring_post",
        "source_platform": "linkedin",
        "source_url": "https://www.linkedin.com/posts/agency-role",
        "title": "Recruiting agency hiring AI Engineers",
        "raw_snippet": "Third-party staffing agency hiring across India.",
    }
    res2 = qualify_signal_heuristic(agency_post)
    assert res2["relevance_score"] <= 4


def test_boosts_seed_edge_cv_and_generates_concise_hook():
    seed_cv = {
        "signal_type": "hiring_post",
        "source_platform": "linkedin",
        "source_url": "https://www.linkedin.com/posts/vayuedge-edge-cv",
        "title": "Rohan Verma (Co-founder & CTO) — Hiring Founding Edge AI Engineer at VayuEdge",
        "raw_snippet": "Seed-stage robotics startup building on-device TFLite / MediaPipe computer vision in Bengaluru (0-2 YOE). Email rohan@vayuedge.ai",
    }
    res = qualify_signal_heuristic(seed_cv)
    assert res["relevance_score"] >= 8
    assert res["company_domain"] == "vayuedge.ai"
    assert len(res["matched_proof_hook"].split()) <= 15
    assert "dear " not in res["matched_proof_hook"].lower()
    assert len(res["contacts"]) >= 1
