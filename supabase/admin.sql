-- Tables for the admin panel (contact inbox, drafts, activity log, login limits).
-- Run once in Supabase → SQL Editor. Safe to run again.
-- Only the server (SUPABASE_SERVICE_ROLE_KEY) reads or writes these tables:
-- RLS is on with no policies, so the public anon key gets nothing.

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 200),
  project_type text not null default '' check (char_length(project_type) <= 80),
  message text not null check (char_length(message) between 1 and 5000),
  status text not null default 'new' check (status in ('new', 'read', 'archived')),
  ip_hash text not null default ''
);
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_ip_idx on public.contact_messages (ip_hash, created_at desc);
alter table public.contact_messages enable row level security;

create table if not exists public.content_drafts (
  id text primary key,
  content jsonb not null,
  base_sha text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.content_drafts enable row level security;

create table if not exists public.admin_activity (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  action text not null,
  detail text not null default ''
);
create index if not exists admin_activity_created_idx on public.admin_activity (created_at desc);
alter table public.admin_activity enable row level security;

create table if not exists public.admin_login_attempts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ip_hash text not null,
  success boolean not null default false
);
create index if not exists admin_login_attempts_ip_idx on public.admin_login_attempts (ip_hash, created_at desc);
alter table public.admin_login_attempts enable row level security;
