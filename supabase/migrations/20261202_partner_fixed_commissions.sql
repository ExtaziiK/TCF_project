-- Partner commissions become a FIXED amount in dinars per plan, earned on
-- every purchase of every account the partner brought, forever (owner's
-- decision, 2026-11-30): by default 300 DA per Starter, 800 DA per Pro,
-- 1 800 DA per Ultimate, adjustable per partner.
--
-- Attribution is by account, no longer by promo code: an account is tied to
-- ONE partner (partner_referrals, kind 'signup' — first partner wins) when it
-- is created after opening the partner's link, when the partner invites it, or
-- when an account that has never paid opens the link. A purchase by that
-- account is then credited whatever the payment method (card or dinars).
--
--   partners.commissions        {"Starter":300,"Pro":800,"Ultimate":1800}
--   partner_sales.plan_key      Starter | Pro | Ultimate (legacy names mapped)
--   partner_sales.buyer_label   "Imen B." — first name + initial, for the partner
--   partner_sales.commission_currency  DZD
--   partner_payouts.period      YYYY-MM: the month a payout settles
--   partner_referrals.source    link | invite | code | existing
--
-- Run in the Supabase dashboard (SQL Editor). Idempotent — safe to re-run.

alter table public.partners add column if not exists commissions jsonb not null
  default '{"Starter":300,"Pro":800,"Ultimate":1800}'::jsonb;

alter table public.partner_sales add column if not exists plan_key text
  check (plan_key is null or char_length(plan_key) <= 40);
alter table public.partner_sales add column if not exists buyer_label text
  check (buyer_label is null or char_length(buyer_label) <= 60);
alter table public.partner_sales add column if not exists commission_currency text not null default 'DZD'
  check (char_length(commission_currency) = 3);

alter table public.partner_payouts add column if not exists period text
  check (period is null or period ~ '^[0-9]{4}-[0-9]{2}$');
-- One « month paid » per partner and month.
create unique index if not exists partner_payouts_period_uidx
  on public.partner_payouts (partner_id, period) where period is not null;

alter table public.partner_referrals add column if not exists source text
  check (source is null or source in ('link', 'invite', 'code', 'existing'));
