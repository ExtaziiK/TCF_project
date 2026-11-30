-- Partner referral links (https://www.tcfpasserelle.com/?ref=CODE): who came
-- through a partner's link, and who created an account after doing so.
--
-- One row per event, written only by the service-role API
-- (api/_lib/public/partner.js, POST action "visit" | "signup"):
--   - visit:  a browser opened the link. `visitor_id` is a random id kept in
--             that browser (src/utils/referral.js), so one person reopening
--             the link counts once per partner.
--   - signup: an account created in the last 7 days, signed in with a
--             referral in its browser. Each account is credited to ONE partner
--             only — the first to report it.
-- Sales stay in partner_sales and are credited by the code used at payment;
-- the link pre-applies that code, it does not replace it.
--
-- The partner space shows the counts (never the accounts); the admin reads
-- them through the admin policy.
--
-- Run in the Supabase dashboard (SQL Editor). Idempotent — safe to re-run.

create or replace function public.is_admin()
returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'owner'), false);
$$;

create table if not exists public.partner_referrals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  kind text not null check (kind in ('visit', 'signup')),
  visitor_id text check (visitor_id is null or visitor_id ~ '^[a-z0-9-]{8,64}$'),
  user_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists partner_referrals_partner_idx on public.partner_referrals (partner_id, kind, created_at desc);
-- One visit per browser per partner.
create unique index if not exists partner_referrals_visit_uidx
  on public.partner_referrals (partner_id, visitor_id) where kind = 'visit';
-- One referring partner per account.
create unique index if not exists partner_referrals_signup_uidx
  on public.partner_referrals (user_id) where kind = 'signup';

alter table public.partner_referrals enable row level security;
drop policy if exists "partner_referrals admin read" on public.partner_referrals;
create policy "partner_referrals admin read" on public.partner_referrals
  for select using (public.is_admin());
