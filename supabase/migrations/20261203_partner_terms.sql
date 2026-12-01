-- Partner programme terms (« Programme partenaire : conditions », the page
-- /programme-partenaire, text in src/constants/partnerTerms.js).
--
-- 1. Every application now records WHICH version of the terms the applicant
--    accepted, and when — the form requires « J'ai lu et j'accepte les
--    conditions du programme partenaire », and the API stores the version it
--    was submitted against (api/_lib/public/partner.js).
-- 2. The default commission grid offered at activation becomes 500 DA per
--    Starter, 1 000 DA per Pro, 2 500 DA per Ultimate (owner, 2026-11-30). It
--    is only a starting point: the owner sets each partner's amounts when
--    approving them. Partners already activated keep theirs.
--
-- Payouts: on the 28th of each month once the balance reaches 5 000 DA,
-- carried over below that (api/_lib/partners.js, PAYOUT_DAY / PAYOUT_MINIMUM).
-- partner_payouts.period now holds the month a payout was MADE in (one payout
-- per partner and month); which months it settles is computed oldest first.
--
-- Run in the Supabase dashboard (SQL Editor). Idempotent — safe to re-run.

alter table public.partner_applications add column if not exists terms_version text
  check (terms_version is null or char_length(terms_version) <= 20);
alter table public.partner_applications add column if not exists terms_accepted_at timestamptz;

alter table public.partners alter column commissions
  set default '{"Starter":500,"Pro":1000,"Ultimate":2500}'::jsonb;

-- 3. Points (owner, 2026-11-30): every sale also earns points — Starter 8,
--    Pro 15, Ultimate 40, the same for every partner — and every 500 points
--    reached adds a 5 000 DA bonus to the partner's balance (computed from the
--    sales in date order, api/_lib/partners.js salesSummary). Stored per sale,
--    frozen at the time of sale like the commission.
-- Left empty on sales recorded before this column: their points are derived
-- from their plan.
alter table public.partner_sales add column if not exists points int
  check (points is null or points >= 0);
