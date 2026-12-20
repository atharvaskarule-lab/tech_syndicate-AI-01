-- TruthEngine (AI-01) — Reviewer Profiles Migration
-- Run this manually in the Supabase SQL Editor (do not execute automatically).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role_label text not null default 'Reviewer',
  org_name text not null default '',
  preferred_locale text not null default 'en'
    check (preferred_locale in ('en', 'hi', 'mr')),
  preferred_theme text not null default 'light'
    check (preferred_theme in ('light', 'dark', 'auto', 'hc')),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);
