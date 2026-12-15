-- Outreach Radar — Supabase Free Tier Postgres Schema with RLS
-- Run inside Supabase SQL Editor

create extension if not exists "pgcrypto";

-- 1. Companies
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text unique,
  one_line_summary text,
  known_email_pattern text,
  created_at timestamptz not null default now()
);

-- 2. Signals (<24h hiring posts & <48h seed funding alerts)
create table if not exists public.signals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  signal_type text not null check (signal_type in ('hiring_post', 'seed_funding')),
  source_platform text not null check (source_platform in ('linkedin', 'x', 'inc42', 'entrackr', 'yourstory', 'techcrunch', 'rss', 'manual')),
  source_url text unique not null,
  title text,
  raw_snippet text,
  role_mentioned text,
  relevance_score int not null check (relevance_score >= 0 and relevance_score <= 10),
  matched_proof_hook text,
  published_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Contacts (up to 3 founders/CTOs/authors per company/signal)
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  signal_id uuid references public.signals(id) on delete set null,
  name text not null,
  role text,
  email text,
  email_source text not null default 'none' check (email_source in ('scraped', 'pattern_reuse', 'prospeo', 'apollo', 'hunter', 'snov', 'mx_guess', 'manual', 'none')),
  confidence text not null default 'missing' check (confidence in ('verified', 'scraped', 'likely', 'guessed', 'missing')),
  status text not null default 'new' check (status in ('new', 'emailed', 'replied', 'skipped')),
  notes text not null default '',
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists contacts_company_name_uniq
  on public.contacts (company_id, lower(name));

create unique index if not exists contacts_email_uniq
  on public.contacts (lower(email))
  where email is not null and email <> '';

-- 4. API Usage Quotas (monthly free-tier guardrails)
create table if not exists public.api_usage (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('serper', 'prospeo', 'apollo', 'hunter', 'snov', 'gemini')),
  month_key text not null,
  used_count int not null default 0,
  monthly_limit int not null,
  unique (provider, month_key)
);

-- Indexes for fast dashboard queries
create index if not exists signals_published_idx on public.signals (published_at desc, relevance_score desc);
create index if not exists contacts_status_idx on public.contacts (status, emailed_at desc);

-- Row-Level Security (RLS)
alter table public.companies enable row level security;
alter table public.signals enable row level security;
alter table public.contacts enable row level security;
alter table public.api_usage enable row level security;

drop policy if exists "Authenticated full access on companies" on public.companies;
create policy "Authenticated full access on companies"
  on public.companies for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Authenticated full access on signals" on public.signals;
create policy "Authenticated full access on signals"
  on public.signals for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Authenticated full access on contacts" on public.contacts;
create policy "Authenticated full access on contacts"
  on public.contacts for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Authenticated full access on api_usage" on public.api_usage;
create policy "Authenticated full access on api_usage"
  on public.api_usage for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
