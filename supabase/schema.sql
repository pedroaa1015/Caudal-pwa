-- Caudal Supabase Schema & RLS (Sin límite de sesiones)
create extension if not exists pgcrypto;

create table if not exists public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.invite_codes enable row level security;

create table if not exists public.caudal_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.caudal_snapshots enable row level security;

create policy "caudal_snapshots_select_own"
  on public.caudal_snapshots for select
  using (auth.uid() = user_id);

create policy "caudal_snapshots_insert_own"
  on public.caudal_snapshots for insert
  with check (auth.uid() = user_id);

create policy "caudal_snapshots_update_own"
  on public.caudal_snapshots for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "caudal_snapshots_delete_own"
  on public.caudal_snapshots for delete
  using (auth.uid() = user_id);
