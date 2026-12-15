"""
config.py — Candidate profile, proof points, search dorks, RSS feeds, and ₹0 quota caps.
"""

import os

CANDIDATE = {
    "name": "Prakhar Pragyan Chaubey",
    "github": "https://github.com/pieby2",
    "linkedin": "https://linkedin.com/in/prakhar-b045b91ab",
    "level": "Early-career AI/ML Engineer (2026 B.Tech CSE graduate, 10 months production ML Engineer experience at Mayonix Innovation)",
    "target_roles": [
        "AI/ML Engineer",
        "Machine Learning Engineer",
        "Computer Vision Engineer",
        "Edge / On-Device ML Engineer",
        "Applied AI / GenAI Engineer",
        "Founding AI Engineer",
        "MLOps / AI Backend Engineer",
    ],
    "preferred_locations": [
        "Bengaluru",
        "Delhi NCR (Delhi, Gurgaon, Noida)",
        "Hyderabad",
        "Pune",
        "Mumbai",
        "India Remote",
        "Global/US Remote",
    ],
    "daily_outreach_goal": 20,
}

PROOF_POINTS = [
    {
        "id": "edge_cv",
        "title": "Edge AI & On-Device Computer Vision",
        "summary": (
            "Shipped 5 offline-first AI apps at $0 cloud GPU cost across 11 languages; "
            "cut MoveNet 59.4% (6.8 to 2.76 MB) with TFLite/NNAPI uint8 quantization & pruning; "
            "cut SSD MobileNet V2 92.9-97.4% (151.5 to 4.0-10.8 MB) with SkSL shader fusion; "
            "built MediaPipe 3D hand tracking in Kotlin/CameraX & Swift/AVFoundation holding <50 ms latency (20+ FPS) with One Euro filter."
        ),
        "short_hook": "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%",
        "keywords": [
            "computer vision", "edge", "on-device", "tflite", "nnapi", "onnx", "mediapipe",
            "quantization", "pruning", "mobile", "kotlin", "swift", "camerax", "avfoundation",
            "sksl", "movenet", "yolo", "opencv", "tracking", "pose", "detection",
        ],
    },
    {
        "id": "voice_indic",
        "title": "Offline Voice & Indic NLP",
        "summary": (
            "Built offline voice parser for Hinglish/en-IN (phonetic/Levenshtein + streaming agreement) "
            "plus 2D finger-counting classifier and adaptive engine."
        ),
        "short_hook": "Built offline Hinglish/en-IN voice parser + 2D finger-counting classifier",
        "keywords": [
            "voice", "speech", "asr", "hinglish", "indic", "nlp", "multimodal",
            "audio", "stt", "tts", "phonetic", "edtech", "tutor", "bharat",
        ],
    },
    {
        "id": "genai_mlops",
        "title": "Applied GenAI, Backend & MLOps",
        "summary": (
            "PyTorch, FastAPI, LangChain, RAG, Gemini/LLM APIs, FAISS, SHAP, MLflow, Prefect, "
            "Docker, Kubernetes, AWS (S3, SageMaker), GitHub Actions CI/CD."
        ),
        "short_hook": "Production PyTorch, FastAPI, RAG/FAISS, Docker/K8s & CI/CD pipelines",
        "keywords": [
            "genai", "llm", "rag", "langchain", "fastapi", "faiss", "agent", "agents",
            "mlops", "docker", "kubernetes", "aws", "sagemaker", "mlflow", "prefect",
            "backend", "inference", "serving", "api", "ci/cd",
        ],
    },
    {
        "id": "quant_research",
        "title": "Quant / Time-Series ML & Research",
        "summary": (
            "Built AlphaSense AI (4.5M-param TFT + Bidirectional Mamba + GAT + CEEMD + HMM; "
            "67.1% directional accuracy, 85.2% return across 142 walk-forward trades; "
            "FastAPI + SHAP + Gemini rationales on Hugging Face Spaces). "
            "IEEE-published researcher (WAMS 2025 signal processing, INCSTIC 2025 CT-MRI medical image fusion)."
        ),
        "short_hook": "AlphaSense AI (TFT+Bi-Mamba, 67.1% acc) + IEEE WAMS/INCSTIC medical fusion",
        "keywords": [
            "quant", "trading", "time-series", "timeseries", "fintech", "mamba", "tft",
            "gat", "hmm", "medical", "ct", "mri", "imaging", "healthtech", "fusion",
            "research", "ieee", "signal", "shap",
        ],
    },
]

SERPER_QUERIES = [
    'site:linkedin.com/posts ("we\'re hiring" OR "hiring for") ("ML Engineer" OR "AI Engineer" OR "Applied AI" OR "Founding AI") ("Bengaluru" OR "Bangalore" OR "Delhi" OR "Gurgaon" OR "Noida" OR "Remote" OR "India") -staff -principal -"5+ years" -"7+ years" -recruiting -staffing',
    'site:linkedin.com/posts ("hiring" OR "looking for") ("Computer Vision" OR "Edge AI" OR "On-device" OR "TFLite" OR "ONNX" OR "MediaPipe" OR "PyTorch") ("startup" OR "seed" OR "India" OR "Remote") -staff -director -"5+ years"',
    'site:linkedin.com/posts ("hiring" OR "building") ("Voice AI" OR "Speech" OR "NLP" OR "Multimodal" OR "FastAPI" OR "RAG") ("ML Engineer" OR "AI Engineer") ("India" OR "Bengaluru" OR "Remote") -agency -consultancy',
    'site:linkedin.com/posts ("DM me" OR "email me" OR "reach out" OR "send your resume") ("AI" OR "Machine Learning" OR "PyTorch") ("0-2" OR "1-2" OR "fresher" OR "founding" OR "early stage") ("India" OR "Remote")',
    'site:x.com ("we\'re hiring" OR "hiring an") ("ML engineer" OR "AI engineer" OR "computer vision" OR "founding engineer") ("PyTorch" OR "FastAPI" OR "LLM" OR "edge" OR "remote" OR "India")',
    'site:linkedin.com/posts ("YC" OR "Y Combinator" OR "seed round" OR "just raised") ("hiring") ("AI" OR "ML" OR "Computer Vision" OR "Backend") ("India" OR "Remote")',
]

RSS_FEEDS = [
    ("inc42", "https://inc42.com/buzz/feed/"),
    ("entrackr", "https://entrackr.com/feed/"),
    ("yourstory", "https://yourstory.com/feed"),
    ("techcrunch", "https://techcrunch.com/category/startups/feed/"),
]

FUNDING_KEYWORDS = (
    "seed",
    "pre-seed",
    "raises",
    "funding",
    "backed",
    "yc",
    "y combinator",
)

MONTHLY_LIMITS = {
    "serper": 2500,
    "prospeo": 100,
    "apollo": 75,
    "hunter": 50,
    "snov": 50,
    "gemini": 1500,
}


def get_extra_rss_feeds():
    raw = os.environ.get("EXTRA_RSS_FEEDS", "").strip()
    if not raw:
        return []
    return [("rss", u.strip()) for u in raw.split(",") if u.strip()]
