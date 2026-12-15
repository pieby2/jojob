-- Outreach Radar — 8 Realistic AI / Computer Vision / Seed Startup Demo Records
-- Safe to re-run (uses ON CONFLICT DO NOTHING)

with c1 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111101', 'VayuEdge Robotics', 'vayuedge.ai', 'Edge vision & autonomous warehouse drone inspection in Bengaluru.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c2 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111102', 'BhashaVoice AI', 'bhashavoice.in', 'Low-latency offline Hinglish & Indic voice agents for Bharat commerce.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c3 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111103', 'Nidaan Imaging', 'nidaanimaging.com', 'On-device CT-MRI medical scan fusion & point-of-care diagnostics.', 'first.last@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c4 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111104', 'Kinetix Quant Labs', 'kinetixquant.io', 'Sub-second systematic equities execution using state-space ML models.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c5 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111105', 'DrishtiCam Systems', 'drishticam.ai', 'Mobile camera pose & retail shelf analytics running on Android NNAPI.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c6 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111106', 'Pragna Tutor AI', 'pragnatutor.in', 'Adaptive STEM & sign-language computer vision tutor for Tier-2 schools.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c7 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111107', 'Vortex Inference', 'vortexinference.dev', 'FastAPI + quantized model serving control plane for edge & cloud GPUs.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
),
c8 as (
  insert into public.companies (id, name, domain, one_line_summary, known_email_pattern)
  values ('11111111-1111-4111-8111-111111111108', 'Kavach Vision', 'kavachvision.com', 'YC-backed industrial safety & PPE vision alerts on ruggedized devices.', 'first@domain')
  on conflict (domain) do update set name = excluded.name returning id
)
insert into public.signals (id, company_id, signal_type, source_platform, source_url, title, raw_snippet, role_mentioned, relevance_score, matched_proof_hook, published_at)
values
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'hiring_post', 'linkedin', 'https://www.linkedin.com/posts/demo-vayuedge-edge-cv', 'Hiring Founding Edge CV Engineer (Bengaluru)', 'We are hiring a Founding Computer Vision / Edge AI Engineer in Bengaluru to shrink our detection models below 10 MB with TFLite/ONNX. Email rohan@vayuedge.ai or DM.', 'Founding Edge AI / CV Engineer', 10, 'Cut SSD MobileNet V2 97.4% & MoveNet 59.4% via uint8 TFLite quantization', now() - interval '3 hours'),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'seed_funding', 'inc42', 'https://inc42.com/buzz/demo-bhashavoice-seed-round', 'BhashaVoice AI raises $1.8M seed round for offline Hinglish voice AI', 'Bengaluru startup BhashaVoice AI raised $1.8M in seed funding to scale offline Hinglish speech recognition on budget smartphones.', 'Applied ML Engineer (Voice/Indic)', 9, 'Built offline Hinglish/en-IN voice parser (phonetic/Levenshtein + streaming)', now() - interval '6 hours'),
  ('22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111103', 'seed_funding', 'entrackr', 'https://entrackr.com/demo-nidaan-imaging-pre-seed', 'Nidaan Imaging secures $900K pre-seed for portable CT-MRI AI', 'Healthtech startup Nidaan Imaging closed $900K pre-seed to bring real-time medical image fusion and edge diagnostics to clinics.', 'Computer Vision Research Engineer', 9, 'Published INCSTIC 2025 CT-MRI medical image fusion + <50ms edge vision', now() - interval '11 hours'),
  ('22222222-2222-4222-8222-222222222204', '11111111-1111-4111-8111-111111111104', 'hiring_post', 'x', 'https://x.com/demo_kinetix/status/100004', 'We are hiring an ML Engineer for PyTorch time-series models (Remote)', 'We are hiring an early-career ML Engineer comfortable with PyTorch, Transformers/Mamba, and walk-forward backtesting. Reach out directly.', 'ML Engineer (Time-Series)', 9, 'Built AlphaSense AI (TFT + Bi-Mamba + GAT; 67.1% accuracy, 142 trades)', now() - interval '5 hours'),
  ('22222222-2222-4222-8222-222222222205', '11111111-1111-4111-8111-111111111105', 'hiring_post', 'linkedin', 'https://www.linkedin.com/posts/demo-drishticam-mobile-cv', 'Looking for On-Device ML Engineer (Kotlin / Swift / MediaPipe)', 'Building real-time mobile CV on CameraX & AVFoundation at 20+ FPS. 0-2 YOE builders welcome!', 'On-Device ML Engineer', 10, 'Shipped MediaPipe 3D tracking in Kotlin/CameraX & Swift holding <50ms', now() - interval '8 hours'),
  ('22222222-2222-4222-8222-222222222206', '11111111-1111-4111-8111-111111111106', 'seed_funding', 'yourstory', 'https://yourstory.com/demo-pragna-tutor-seed', 'Pragna Tutor AI raises $1.2M seed for multimodal Indic learning', 'Edtech AI startup Pragna Tutor raised $1.2M to deploy interactive finger-counting and Indic voice tutoring offline.', 'Founding AI Engineer', 8, 'Shipped 5 offline AI apps across 11 languages + 2D finger-counting classifier', now() - interval '18 hours'),
  ('22222222-2222-4222-8222-222222222207', '11111111-1111-4111-8111-111111111107', 'hiring_post', 'x', 'https://x.com/demo_vortex/status/100007', 'Hiring Founding AI Backend / MLOps Engineer (FastAPI + Docker)', 'Just raised pre-seed. Hiring an engineer who knows FastAPI, PyTorch, FAISS, Docker, and CI/CD inside out. Remote India/Global.', 'Founding AI Backend Engineer', 8, 'Production FastAPI + PyTorch + FAISS + Docker/K8s/CI/CD pipeline experience', now() - interval '14 hours'),
  ('22222222-2222-4222-8222-222222222208', '11111111-1111-4111-8111-111111111108', 'hiring_post', 'linkedin', 'https://www.linkedin.com/posts/demo-kavach-yc-cv', 'YC-backed Kavach Vision hiring Computer Vision Engineer (Delhi NCR / Remote)', 'Fresh off YC, hiring 0-2 YOE Computer Vision Engineer for edge camera streams & SkSL/NNAPI optimization.', 'Computer Vision Engineer', 9, 'Shipped 5 offline CV apps at $0 GPU cost + SkSL shader fusion optimization', now() - interval '2 hours')
on conflict (source_url) do nothing;

insert into public.contacts (company_id, signal_id, name, role, email, email_source, confidence, status, notes)
values
  ('11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'Rohan Verma', 'Co-founder & CTO', 'rohan@vayuedge.ai', 'scraped', 'scraped', 'new', ''),
  ('11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'Ananya Nair', 'Co-founder & CEO', 'ananya@vayuedge.ai', 'pattern_reuse', 'likely', 'new', ''),
  ('11111111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222202', 'Siddharth Rao', 'Founder & CEO', 'siddharth@bhashavoice.in', 'hunter', 'verified', 'new', ''),
  ('11111111-1111-4111-8111-111111111103', '22222222-2222-4222-8222-222222222203', 'Dr. Meera Kulkarni', 'Co-founder & Chief Scientist', 'meera.kulkarni@nidaanimaging.com', 'prospeo', 'verified', 'new', ''),
  ('11111111-1111-4111-8111-111111111104', '22222222-2222-4222-8222-222222222204', 'Kabir Malhotra', 'Co-founder & Quant Lead', 'kabir@kinetixquant.io', 'mx_guess', 'guessed', 'new', ''),
  ('11111111-1111-4111-8111-111111111105', '22222222-2222-4222-8222-222222222205', 'Arjun Deshmukh', 'VP Engineering', 'arjun@drishticam.ai', 'apollo', 'verified', 'emailed', 'Sent TFLite quantization metric note'),
  ('11111111-1111-4111-8111-111111111106', '22222222-2222-4222-8222-222222222206', 'Neha Joshi', 'Co-founder & CTO', 'neha@pragnatutor.in', 'mx_guess', 'guessed', 'new', ''),
  ('11111111-1111-4111-8111-111111111107', '22222222-2222-4222-8222-222222222207', 'Devansh Kapoor', 'Co-founder', 'devansh@vortexinference.dev', 'scraped', 'scraped', 'new', ''),
  ('11111111-1111-4111-8111-111111111108', '22222222-2222-4222-8222-222222222208', 'Vikramaditya Sen', 'Co-founder & CTO', 'vikramaditya@kavachvision.com', 'mx_guess', 'guessed', 'new', '')
on conflict do nothing;

insert into public.api_usage (provider, month_key, used_count, monthly_limit)
values
  ('serper', to_char(now(), 'YYYY-MM'), 18, 2500),
  ('prospeo', to_char(now(), 'YYYY-MM'), 4, 100),
  ('apollo', to_char(now(), 'YYYY-MM'), 3, 75),
  ('hunter', to_char(now(), 'YYYY-MM'), 2, 50),
  ('snov', to_char(now(), 'YYYY-MM'), 0, 50),
  ('gemini', to_char(now(), 'YYYY-MM'), 12, 1500)
on conflict (provider, month_key) do nothing;
