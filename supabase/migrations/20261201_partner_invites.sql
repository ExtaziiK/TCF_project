-- Accounts a partner created for their students from the partner space
-- (« Inviter des élèves », api/_lib/public/partner.js, POST action "invite").
--
-- The account itself is a normal auth user, created unconfirmed by the
-- service-role API with an invitation link; the student confirms it by
-- choosing a password on /nouveau-mot-de-passe. This table only remembers WHO
-- invited WHOM, so the partner can see each invitation's status (pending /
-- activated, read from the auth user) and send it again.
--
-- One row per partner and address; a resend bumps last_sent_at and
-- sent_count. Partners never read the table directly — their space is served
-- by the API. The admin reads it through the admin policy.
--
-- Run in the Supabase dashboard (SQL Editor). Idempotent — safe to re-run.

create or replace function public.is_admin()
returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'owner'), false);
$$;

create table if not exists public.partner_invites (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 200),
  user_id uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  sent_count int not null default 1 check (sent_count >= 1),
  unique (partner_id, email)
);
create index if not exists partner_invites_partner_idx on public.partner_invites (partner_id, invited_at desc);

alter table public.partner_invites enable row level security;
drop policy if exists "partner_invites admin read" on public.partner_invites;
create policy "partner_invites admin read" on public.partner_invites
  for select using (public.is_admin());
