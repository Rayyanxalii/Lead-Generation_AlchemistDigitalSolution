-- =====================================================================
-- Autonomous B2B Lead Research & Outreach Agent: database schema
-- Run this once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to re-run: every statement uses "if not exists" / "or replace".
-- =====================================================================

-- gen_random_uuid() lives in pgcrypto (enabled by default on Supabase, kept here to be explicit).
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- leads: one row per researched company, holding the dossier and ICP score.
-- ---------------------------------------------------------------------
create table if not exists public.leads (
  id               uuid primary key default gen_random_uuid(),
  url              text not null,
  domain           text,
  company_name     text,
  -- The agency offer / ICP text the lead was evaluated against (it can differ per run).
  icp_offer        text not null,
  status           text not null default 'researching'
                   check (status in ('researching', 'completed', 'failed')),
  -- Full Company Intelligence Dossier produced by the agent (validated with Zod before saving).
  dossier          jsonb,
  -- ICP qualification results.
  fit_score        integer check (fit_score between 1 and 100),
  score_breakdown  jsonb,   -- { industry_fit, tech_gap_opportunity, growth_signals, ... }
  pain_points      jsonb,   -- array of 3 { title, evidence, opportunity }
  pitch_angle      text,
  error            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- agent_runs: one row per agent execution, with the step-by-step tool trace.
-- ---------------------------------------------------------------------
create table if not exists public.agent_runs (
  id                uuid primary key default gen_random_uuid(),
  lead_id           uuid not null references public.leads(id) on delete cascade,
  status            text not null default 'running'
                    check (status in ('running', 'completed', 'failed')),
  model             text not null,
  -- Ordered array of steps: { step, tool, input, output, latency_ms, status, started_at }.
  -- Stored as JSON so the UI timeline can replay a past run exactly as it happened.
  trace             jsonb not null default '[]'::jsonb,
  total_latency_ms  integer,
  error             text,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz
);

-- ---------------------------------------------------------------------
-- outreach_drafts: one row per message in the 3-step campaign.
-- The Human-in-the-Loop gate lives here: every draft starts as 'pending_approval'.
-- ---------------------------------------------------------------------
create table if not exists public.outreach_drafts (
  id           uuid primary key default gen_random_uuid(),
  lead_id      uuid not null references public.leads(id) on delete cascade,
  run_id       uuid references public.agent_runs(id) on delete set null,
  channel      text not null
               check (channel in ('cold_email', 'follow_up_email', 'linkedin_connection', 'linkedin_dm')),
  step_order   integer not null,          -- 1 = cold email, 2 = follow-up, 3 = LinkedIn
  subject      text,                      -- only used by the two emails
  body         text not null,
  status       text not null default 'pending_approval'
               check (status in ('pending_approval', 'approved')),
  feedback     text,                      -- last "regenerate with feedback" instruction
  version      integer not null default 1, -- bumps on every edit or regeneration
  approved_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- Each lead has exactly one draft per channel; regenerating updates it in place.
  unique (lead_id, channel)
);

-- ---------------------------------------------------------------------
-- Indexes for the queries the app makes most often.
-- ---------------------------------------------------------------------
create index if not exists leads_created_at_idx         on public.leads (created_at desc);
create index if not exists agent_runs_lead_id_idx       on public.agent_runs (lead_id);
create index if not exists outreach_drafts_lead_id_idx  on public.outreach_drafts (lead_id);

-- ---------------------------------------------------------------------
-- Keep updated_at correct automatically, so app code can't forget to set it.
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

drop trigger if exists outreach_drafts_set_updated_at on public.outreach_drafts;
create trigger outreach_drafts_set_updated_at
  before update on public.outreach_drafts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security: ON, with no policies.
-- That blocks the public "anon" key completely. Only the server (using the
-- service_role key from .env.local) can read or write, so lead data and
-- drafts are never exposed directly to the browser.
-- ---------------------------------------------------------------------
alter table public.leads            enable row level security;
alter table public.agent_runs       enable row level security;
alter table public.outreach_drafts  enable row level security;

-- ---------------------------------------------------------------------
-- Table privileges for the server role.
-- Newer Supabase projects no longer auto-grant access to tables created in
-- the SQL editor, so without this the server gets "permission denied".
-- Only service_role (our secret key) is granted; anon/authenticated get nothing.
-- ---------------------------------------------------------------------
grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.leads, public.agent_runs, public.outreach_drafts
  to service_role;
