import { signedLetter, escapeHtml, inline, button, codeBox } from "./emailLayout.js";
import { currentPlanLabel } from "./planLabel.js";

// Partner programme, server side: which partner a buyer belongs to, the
// commission a purchase earns, the partner space summary, and the emails.
// Tables: supabase/migrations/20261122_partners.sql and later.
//
// The rule (owner's decision, 2026-11-30): a partner earns a FIXED amount in
// dinars per plan — set per partner at activation (default grid: 500 DA per
// Starter, 1 000 DA per Pro, 2 500 DA per Ultimate) — on EVERY purchase of EVERY account they brought, forever, whatever
// the payment method. An account is tied to one partner (partner_referrals,
// kind "signup"; first partner wins) by the partner's link, an invitation, or
// the partner's code at checkout. A partner's own purchases never count.
//
// Sales come from two places and must never break them: the Stripe webhook (a
// card checkout) and the approval of a dinar transfer. So creditPurchase
// swallows every error — a missed credit is fixable by hand, a webhook that
// throws makes Stripe retry and a buyer wait.

export const SITE = (process.env.SITE_URL || process.env.VITE_SITE_URL || "https://www.tcfpasserelle.com").replace(/\/$/, "");
export const SPACE_URL = `${SITE}/espace-partenaire`;
// A partner's referral link: opening it ties the visitor to the partner
// (src/utils/referral.js), and pre-applies their code if it gives a discount.
export const referralUrl = (code) => `${SITE}/?ref=${encodeURIComponent(code)}`;

export const PLAN_KEYS = ["Starter", "Pro", "Ultimate"];
// The default grid offered at activation (owner, 2026-11-30); each partner gets
// their own amounts, set by the owner when approving them.
export const DEFAULT_COMMISSIONS = { Starter: 500, Pro: 1000, Ultimate: 2500 };
// Brackets (owner, 2026-11-30): within each calendar month, a partner's first
// DEFAULT_THRESHOLD sales earn the base grid above; from the next one on, the
// higher grid below. The count starts again every month, and a sale keeps the
// level it was made at. Stored with the base grid in partners.commissions as
// { Starter, Pro, Ultimate, threshold, above: { Starter, Pro, Ultimate } };
// a partner without them gets these defaults.
export const DEFAULT_THRESHOLD = 10;
export const DEFAULT_ABOVE = { Starter: 600, Pro: 1200, Ultimate: 2800 };
export const COMMISSION_CURRENCY = "DZD";

// Points (owner, 2026-11-30): the same for every partner, on top of the
// commission. Every POINTS_PER_BONUS points reached earns a BONUS_AMOUNT
// bonus, added to the balance and paid with the next payout. Published on
// /programme-partenaire (src/constants/partnerTerms.js).
export const POINTS = { Starter: 8, Pro: 15, Ultimate: 40 };
export const POINTS_PER_BONUS = 500;
export const BONUS_AMOUNT = 5000;
export const pointsForPlan = (label) => POINTS[planKey(label)] || 0;

// Point levels (owner, 2026-11-30). A partner climbs by the number of
// DIFFERENT inscrits who bought during one calendar month: 10 → level 1,
// 20 → level 2, 30 → level 3 (jumping straight to the level reached). The sale
// that reaches a level already earns its points. A level is kept from month to
// month — the monthly count only decides whether to go UP — except after
// INACTIVITY_MONTHS without any purchase: level 3 falls to level 1, level 2 to
// 1, level 1 to the start, and each further INACTIVITY_MONTHS without a
// purchase drops one more level. Level 0 is the start (POINTS).
export const POINT_LEVELS = [
  { level: 0, min: 0, points: POINTS },
  { level: 1, min: 10, points: { Starter: 15, Pro: 20, Ultimate: 45 } },
  { level: 2, min: 20, points: { Starter: 20, Pro: 25, Ultimate: 50 } },
  { level: 3, min: 30, points: { Starter: 25, Pro: 30, Ultimate: 55 } },
];
export const INACTIVITY_MONTHS = 3;

const addMonths = (iso, n) => {
  const d = new Date(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
};
// One step down after a long silence: 3 → 1, 2 → 1, 1 → 0.
const stepDown = (level) => (level === 3 ? 1 : Math.max(0, level - 1));
const levelReached = (buyers) => POINT_LEVELS.reduce((l, x) => (buyers >= x.min ? x.level : l), 0);

// The partner's point level through their sales, oldest first. Each sale gets
// `level` (the level its points were earned at); the result also says where
// the partner stands at `until`: their level, this month's buyers, the next
// level's threshold and when the level would drop without a new purchase.
// A sale's buyer is buyer_user_id (else its label, else the sale itself).
export function pointLevelState(sales = [], until = new Date()) {
  const sorted = [...sales].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
  let level = 0;
  let last = null;
  let month = null;
  let buyers = new Set();
  const decay = (at, lvl) => {
    if (!last) return lvl;
    let steps = 0;
    while (addMonths(last, INACTIVITY_MONTHS * (steps + 1)) <= new Date(at)) steps++;
    for (let i = 0; i < steps; i++) lvl = stepDown(lvl);
    return lvl;
  };
  const levels = [];
  for (const sale of sorted) {
    level = decay(sale.occurred_at, level);
    const m = String(sale.occurred_at).slice(0, 7);
    if (m !== month) { month = m; buyers = new Set(); }
    buyers.add(sale.buyer_user_id || sale.buyer_label || sale.id || sale.external_id || `${levels.length}`);
    level = Math.max(level, levelReached(buyers.size));
    levels.push({ sale, level });
    last = sale.occurred_at;
  }
  const now = new Date(until);
  const current = decay(now.toISOString(), level);
  const thisMonth = now.toISOString().slice(0, 7);
  const monthBuyers = month === thisMonth ? buyers.size : 0;
  const next = POINT_LEVELS.find((x) => x.level === current + 1) || null;
  return {
    levels,
    level: current,
    points: POINT_LEVELS[current].points,
    monthBuyers,
    nextLevel: next ? { level: next.level, min: next.min, missing: Math.max(0, next.min - monthBuyers) } : null,
    lastPurchaseAt: last,
    dropsAt: last && current > 0 ? addMonths(last, INACTIVITY_MONTHS).toISOString() : null,
  };
}

// The points a new sale earns, given the partner's previous sales.
export function pointsForNewSale(previousSales, sale) {
  const { levels } = pointLevelState([...previousSales, sale], sale.occurred_at);
  const mine = levels.find((x) => x.sale === sale);
  const key = planKey(sale.plan_key || sale.plan);
  return key ? POINT_LEVELS[mine?.level || 0].points[key] : 0;
}

// The partner's sales history, for their level (a few hundred rows at most).
export async function partnerSalesHistory(admin, partnerId) {
  const { data } = await admin.from("partner_sales").select("id, occurred_at, buyer_user_id, buyer_label, plan_key, plan").eq("partner_id", partnerId);
  return data || [];
}

const round2 = (n) => Math.round(Number(n) * 100) / 100;

// "Starter" | "Pro" | "Ultimate" for a plan name as stored anywhere (legacy
// names included: Visa → Starter, Première classe → Pro, VIP → Ultimate);
// null for anything else (a discontinued Passeport, an unknown label).
export function planKey(label) {
  const current = currentPlanLabel(String(label || "").trim());
  return PLAN_KEYS.includes(current) ? current : null;
}

// The partner's rate for a plan, in dinars (their own table, else the default).
// The partner's full grid, defaults filled in: { base, above, threshold }.
export function commissionGrid(partner) {
  const c = partner?.commissions || {};
  const pick = (src, fallback) => Object.fromEntries(PLAN_KEYS.map((k) => {
    const n = Number(src?.[k]);
    return [k, Number.isFinite(n) && n >= 0 ? n : fallback[k]];
  }));
  const t = Number(c.threshold);
  return {
    base: pick(c, DEFAULT_COMMISSIONS),
    above: pick(c.above, DEFAULT_ABOVE),
    threshold: Number.isInteger(t) && t >= 0 ? t : DEFAULT_THRESHOLD,
  };
}

// The partner's rate for a plan, in dinars, for the rank-th sale of the month
// (1 = first): the base grid up to the threshold, the higher grid after it.
export function commissionForPlan(partner, label, rank = 1) {
  const key = planKey(label);
  if (!key) return 0;
  const g = commissionGrid(partner);
  return (rank > g.threshold ? g.above : g.base)[key];
}

// [start, end) ISO bounds of the calendar month of `when` (UTC).
export function monthBounds(when = new Date()) {
  const d = new Date(when);
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return [start.toISOString(), end.toISOString()];
}

// How many sales the partner already has in the month of `when` — the next
// sale's rank is this + 1.
export async function salesInMonth(admin, partnerId, when = new Date()) {
  const [from, to] = monthBounds(when);
  const { count } = await admin.from("partner_sales").select("id", { count: "exact", head: true })
    .eq("partner_id", partnerId).gte("occurred_at", from).lt("occurred_at", to);
  return count || 0;
}

// "Imen B." — what the partner sees of a buyer: the first name and the
// initial of the last one, never the full name or the address.
export function buyerLabel(user) {
  const m = user?.user_metadata || {};
  const full = String(m.display_name || m.name || m.full_name || "").trim().replace(/\s+/g, " ");
  if (!full) return null;
  const [first, ...rest] = full.split(" ");
  const initial = rest.length ? ` ${rest[rest.length - 1][0].toUpperCase()}.` : "";
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}${initial}`.slice(0, 60);
}

// Who a partner may still claim: an account created in the last
// SIGNUP_WINDOW_DAYS, or one that has NEVER PAID — so a partner cannot take
// the renewals of customers who were already ours, whether by sharing their
// link (api/_lib/public/partner.js) or their code at checkout (creditPurchase).
export const SIGNUP_WINDOW_DAYS = 7;
export const isRecentAccount = (createdAt, now = Date.now()) =>
  !!createdAt && now - Date.parse(createdAt) <= SIGNUP_WINDOW_DAYS * 24 * 3600 * 1000;
// Never paid: no plan was ever written on the account (a pass, granted or
// bought, always leaves plan_label or premium_until behind).
export const hasNeverPaid = (appMeta = {}) => appMeta.plan !== "Premium" && !appMeta.plan_label && !appMeta.premium_until;
export const claimable = (user, appMetaBefore) => isRecentAccount(user?.created_at) || hasNeverPaid(appMetaBefore || {});

// A partner ties an account to themselves, if it has no partner yet. Returns
// true when the account is (now) theirs. Never throws.
export async function attachBuyer(admin, partner, userId, source) {
  try {
    if (!partner?.id || !userId || userId === partner.user_id) return false;
    const { error } = await admin.from("partner_referrals").insert({ partner_id: partner.id, kind: "signup", user_id: userId, source });
    if (!error) return true;
    if (error.code !== "23505") console.warn("partner attach:", error.message);
    const { data } = await admin.from("partner_referrals").select("partner_id").eq("kind", "signup").eq("user_id", userId).maybeSingle();
    return data?.partner_id === partner.id;
  } catch (err) {
    console.warn("partner attach:", err.message);
    return false;
  }
}

// Credits one purchase to the buyer's partner. `codes`: promo codes used at
// checkout — a partner's code ties a buyer who had no partner yet, if that
// buyer is still claimable (new, or never paid BEFORE this purchase:
// `appMetaBefore` is the account's app_metadata before the pass was written).
// Returns the inserted sale, or null (nothing paid, no partner, own purchase,
// paused partner, plan without commission, already recorded, or any failure).
export async function creditPurchase(admin, { buyerUserId, codes = [], source, externalId, amount, currency, plan, occurredAt, appMetaBefore = null }) {
  try {
    if (!buyerUserId || !externalId) return null;
    // A purchase that brought in no money (a 100 %-off code, a free grant)
    // earns nothing: otherwise a free code would pay the partner.
    if (!(Number(amount) > 0)) return null;
    const cols = "id, user_id, status, commissions";
    let partner = null;
    const { data: ref } = await admin.from("partner_referrals").select("partner_id").eq("kind", "signup").eq("user_id", buyerUserId).maybeSingle();
    if (ref) ({ data: partner } = await admin.from("partners").select(cols).eq("id", ref.partner_id).maybeSingle());
    if (!partner && codes.length) {
      const { data: who } = await admin.auth.admin.getUserById(buyerUserId).catch(() => ({ data: null }));
      if (!claimable(who?.user, appMetaBefore || who?.user?.app_metadata)) codes = [];
    }
    if (!partner) {
      for (const raw of codes) {
        const code = String(raw || "").trim().toUpperCase();
        if (!code) continue;
        const { data: byCode } = await admin.from("partners").select(cols).eq("code", code).maybeSingle();
        if (byCode && await attachBuyer(admin, byCode, buyerUserId, "code")) { partner = byCode; break; }
      }
    }
    if (!partner || partner.status !== "active" || partner.user_id === buyerUserId) return null;
    // Its rank in the partner's month decides its bracket, frozen with the sale.
    const rank = (await salesInMonth(admin, partner.id, occurredAt || new Date())) + 1;
    const commission = commissionForPlan(partner, plan, rank);
    // Points follow the partner's level at the time of this sale.
    const at = occurredAt || new Date().toISOString();
    const points = pointsForNewSale(await partnerSalesHistory(admin, partner.id), { occurred_at: at, buyer_user_id: buyerUserId, plan });
    if (!commission && !points) return null;

    const { data: buyer } = await admin.auth.admin.getUserById(buyerUserId).catch(() => ({ data: null }));
    const row = {
      partner_id: partner.id,
      source,
      external_id: String(externalId),
      amount: round2(amount),
      currency: String(currency || "").toUpperCase().slice(0, 3),
      plan: plan ? String(plan).slice(0, 60) : null,
      plan_key: planKey(plan),
      buyer_label: buyerLabel(buyer?.user),
      commission_pct: 0,
      commission,
      commission_currency: COMMISSION_CURRENCY,
      points, // frozen at the time of sale, like the commission
      buyer_user_id: buyerUserId,
      occurred_at: at, // the same instant its level and bracket were read at
    };
    let { data, error } = await admin.from("partner_sales").insert(row).select().single();
    // partner_sales.points arrives with 20261203_partner_terms.sql: never lose
    // a sale over it — without the column the points are derived from the plan.
    if (error && /points/.test(error.message || "")) {
      const { points: _p, ...rest } = row; // eslint-disable-line no-unused-vars
      ({ data, error } = await admin.from("partner_sales").insert(rest).select().single());
    }
    if (error) {
      if (error.code !== "23505") console.warn("partner sale:", error.message); // 23505: already recorded
      return null;
    }
    return data;
  } catch (err) {
    console.warn("partner sale:", err.message);
    return null;
  }
}

// A refunded or disputed payment earns nothing: its sale is kept (the partner
// sees why their balance moved) with no commission and no points. A balance
// already paid out is then recovered from the next earnings (salesSummary:
// due = earned − paid, never below zero). Never throws.
export async function reverseSale(admin, externalId, why = "remboursé") {
  try {
    const { data: sale } = await admin.from("partner_sales").select("id, buyer_label, commission").eq("external_id", String(externalId)).maybeSingle();
    if (!sale || (Number(sale.commission) === 0 && /· (remboursé|contesté)$/.test(sale.buyer_label || ""))) return false;
    const label = `${(sale.buyer_label || "Un inscrit").replace(/ · (remboursé|contesté)$/, "")} · ${why}`.slice(0, 60);
    let { error } = await admin.from("partner_sales").update({ commission: 0, points: 0, buyer_label: label }).eq("id", sale.id);
    if (error && /points/.test(error.message || "")) ({ error } = await admin.from("partner_sales").update({ commission: 0, buyer_label: label }).eq("id", sale.id));
    if (error) { console.warn("partner reverse:", error.message); return false; }
    return true;
  } catch (err) {
    console.warn("partner reverse:", err.message);
    return false;
  }
}

// The promotion codes (as typed) applied to a Checkout session. The session
// object carries promotion-code ids; a code string needs one lookup each.
export async function sessionPromoCodes(stripe, session) {
  try {
    let ids = (session.discounts || []).map((d) => d.promotion_code).filter(Boolean);
    if (!ids.length && session.total_details?.amount_discount > 0) {
      const full = await stripe.checkout.sessions.retrieve(session.id, { expand: ["total_details.breakdown.discounts.discount"] });
      ids = (full.total_details?.breakdown?.discounts || []).map((d) => d.discount?.promotion_code).filter(Boolean);
    }
    const codes = [];
    for (const id of ids) {
      const pc = typeof id === "string" ? await stripe.promotionCodes.retrieve(id) : id;
      if (pc?.code) codes.push(pc.code);
    }
    return codes;
  } catch (err) {
    console.warn("partner sale: promotion codes:", err.message);
    return [];
  }
}

// Payouts (owner's terms, 2026-11-30 — src/constants/partnerTerms.js, section
// 5): on the 28th of each month, once the balance reaches PAYOUT_MINIMUM;
// below it, the balance carries over to the next payout date.
export const PAYOUT_DAY = 28;
export const PAYOUT_MINIMUM = 5000;

// The next payout date (YYYY-MM-DD): the 28th of this month, or of the next
// one once this month's has passed.
export function nextPayoutDate(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const day = now.getUTCDate();
  const d = new Date(Date.UTC(y, day > PAYOUT_DAY ? m + 1 : m, PAYOUT_DAY));
  return d.toISOString().slice(0, 10);
}

// Totals for the space and the admin, all in dinars: overall (earned, paid,
// still owed), per plan, per month, and the points. Points come with every
// sale (POINTS); each POINTS_PER_BONUS reached adds a BONUS_AMOUNT bonus to the
// month of the sale that crossed it. Payouts settle the OLDEST months first (a
// month below the minimum is carried over and paid with a later one), so a
// month is « paid » once the payouts made so far cover it, and its date is the
// payout that completed it.
export function salesSummary(sales = [], payouts = [], now = new Date()) {
  const totals = { sales: 0, commission: 0, bonus: 0, earned: 0, paid: 0, due: 0, points: 0, bonuses: 0, currency: COMMISSION_CURRENCY };
  const byPlan = Object.fromEntries(PLAN_KEYS.map((k) => [k, { plan: k, sales: 0, commission: 0, points: 0 }]));
  const months = {};
  const month = (m) => (months[m] ||= { month: m, sales: 0, commission: 0, bonus: 0, points: 0 });
  const chronological = [...sales].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
  for (const s of chronological) {
    const key = s.plan_key || planKey(s.plan);
    const pts = s.points != null ? Number(s.points) : pointsForPlan(key);
    const before = totals.points;
    totals.sales += 1;
    totals.commission = round2(totals.commission + Number(s.commission));
    totals.points += pts;
    if (key) {
      byPlan[key].sales += 1;
      byPlan[key].commission = round2(byPlan[key].commission + Number(s.commission));
      byPlan[key].points += pts;
    }
    const r = month(String(s.occurred_at).slice(0, 7));
    r.sales += 1;
    r.commission = round2(r.commission + Number(s.commission));
    r.points += pts;
    // Every threshold this sale crossed is a bonus, in this sale's month.
    const crossed = Math.floor(totals.points / POINTS_PER_BONUS) - Math.floor(before / POINTS_PER_BONUS);
    if (crossed > 0) {
      r.bonus = round2(r.bonus + crossed * BONUS_AMOUNT);
      totals.bonuses += crossed;
      totals.bonus = round2(totals.bonus + crossed * BONUS_AMOUNT);
    }
  }
  totals.earned = round2(totals.commission + totals.bonus);
  totals.pointsToNext = POINTS_PER_BONUS - (totals.points % POINTS_PER_BONUS);
  totals.pointsPerBonus = POINTS_PER_BONUS;
  totals.bonusAmount = BONUS_AMOUNT;

  const paidIn = [...payouts].sort((a, b) => String(a.paid_at).localeCompare(String(b.paid_at)));
  for (const p of paidIn) totals.paid = round2(totals.paid + Number(p.amount));
  totals.due = round2(Math.max(0, totals.earned - totals.paid));
  totals.payable = totals.due >= PAYOUT_MINIMUM;
  totals.minimum = PAYOUT_MINIMUM;
  totals.nextPayout = nextPayoutDate(now);

  // Oldest month first: walk the payouts' running total against each month's
  // running total of earnings (commissions + bonuses).
  let owedSoFar = 0;
  let p = 0;
  let paidSoFar = 0;
  const list = Object.values(months).sort((a, b) => a.month.localeCompare(b.month)).map((r) => {
    const earned = round2(r.commission + r.bonus);
    owedSoFar = round2(owedSoFar + earned);
    while (paidSoFar < owedSoFar && p < paidIn.length) paidSoFar = round2(paidSoFar + Number(paidIn[p++].amount));
    const settled = earned > 0 && paidSoFar >= owedSoFar;
    const covered = round2(Math.max(0, Math.min(earned, paidSoFar - (owedSoFar - earned))));
    return { ...r, earned, paid: covered, due: round2(earned - covered), settled, paidAt: settled ? paidIn[p - 1]?.paid_at || null : null };
  });
  return { totals, byPlan: Object.values(byPlan), months: list.reverse() };
}

/* --------------------------------- emails --------------------------------- */
// French by default; English for an application filed from the English site.

const TEXT = {
  fr: {
    hello: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    receivedSubject: "Nous avons bien reçu votre demande de partenariat",
    received: "Merci pour votre intérêt pour TCF Passerelle. Votre demande de partenariat est bien arrivée.\n\nNotre équipe l'étudie et vous recontacte **sous 48 h**, par email ou WhatsApp, pour fixer un rendez-vous.",
    receivedCode: (c) => `Le code que vous avez choisi, **${c}**, est réservé pour vous. Il sera activé si votre demande est acceptée.`,
    acceptedSubject: "Bienvenue parmi les partenaires de TCF Passerelle",
    yourLink: "Votre lien de parrainage, à partager avec vos élèves, vos amis ou votre audience :",
    linkHow: (pct) => `Chaque personne qui crée son compte par ce lien vous est rattachée pour toujours${pct ? `, et obtient **${pct} % de réduction** (code **` : ""}`,
    earn: (g) => `Vous gagnez **${g.base.Starter} DA** par forfait Starter, **${g.base.Pro} DA** par Pro et **${g.base.Ultimate} DA** par Ultimate pour vos ${g.threshold} premières ventes de chaque mois, puis **${g.above.Starter} DA**, **${g.above.Pro} DA** et **${g.above.Ultimate} DA** à partir de la ${g.threshold + 1}e vente du mois — sur chaque achat de ces personnes, à vie. Vos gains sont versés le 28 de chaque mois, dès que votre solde atteint 5 000 DA.`,
    points: "En plus, chaque forfait vous rapporte des points : **8** pour un Starter, **15** pour un Pro, **40** pour un Ultimate. Tous les **500 points**, vous recevez un **bonus de 5 000 DA**, ajouté à votre solde.",
    levels: "Et plus vos inscrits sont nombreux, plus vos points augmentent : 10 inscrits acheteurs dans un même mois vous font passer au **niveau 1** (15 / 20 / 45 points), 20 au **niveau 2** (20 / 25 / 50), 30 au **niveau 3** (25 / 30 / 55).",
    spaceHow: (email) => `Votre espace partenaire vous attend. Connectez-vous (ou créez votre compte) avec cette adresse : **${email}**, puis ouvrez votre espace.`,
    spaceButton: "Ouvrir mon espace partenaire",
    terms: "Votre partenariat est régi par les conditions du programme partenaire, à retrouver à tout moment sur tcfpasserelle.com/programme-partenaire.",
    declinedSubject: "Votre demande de partenariat",
    replyHint: "Une question ? Répondez simplement à ce message.",
  },
  en: {
    hello: (n) => (n ? `Hello ${n},` : "Hello,"),
    receivedSubject: "We have received your partnership application",
    received: "Thank you for your interest in TCF Passerelle. Your partnership application has arrived.\n\nOur team is reviewing it and will get back to you **within 48 hours**, by email or WhatsApp, to set up a meeting.",
    receivedCode: (c) => `The code you chose, **${c}**, is reserved for you. It will be activated if your application is accepted.`,
    acceptedSubject: "Welcome to the TCF Passerelle partner programme",
    yourLink: "Your referral link, to share with your students, friends or audience:",
    linkHow: (pct) => `Everyone who creates their account through this link is tied to you for good${pct ? `, and gets **${pct}% off** (code **` : ""}`,
    earn: (g) => `You earn **${g.base.Starter} DA** per Starter pass, **${g.base.Pro} DA** per Pro and **${g.base.Ultimate} DA** per Ultimate for your first ${g.threshold} sales each month, then **${g.above.Starter} DA**, **${g.above.Pro} DA** and **${g.above.Ultimate} DA** from sale ${g.threshold + 1} of the month — on every purchase these people make, for life. Your earnings are paid on the 28th of each month, once your balance reaches 5,000 DA.`,
    points: "On top of that, every pass earns you points: **8** for a Starter, **15** for a Pro, **40** for an Ultimate. Every **500 points**, you get a **5,000 DA bonus**, added to your balance.",
    levels: "And the more referrals you have, the more points you earn: 10 referrals buying in the same month take you to **level 1** (15 / 20 / 45 points), 20 to **level 2** (20 / 25 / 50), 30 to **level 3** (25 / 30 / 55).",
    spaceHow: (email) => `Your partner space is ready. Log in (or create your account) with this address: **${email}**, then open your space.`,
    spaceButton: "Open my partner space",
    terms: "Your partnership is governed by the partner programme terms, available at any time at tcfpasserelle.com/programme-partenaire.",
    declinedSubject: "Your partnership application",
    replyHint: "Any questions? Just reply to this message.",
  },
};

const textFor = (lang) => TEXT[lang === "en" ? "en" : "fr"];
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
const para = (s) => String(s).split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p style="margin:0 0 14px 0;">${inline(p.trim())}</p>`).join("");

const fmt = (n) => Number(n).toLocaleString("fr-FR");
const formatGrid = (g) => ({
  threshold: g.threshold,
  base: Object.fromEntries(Object.entries(g.base).map(([k, v]) => [k, fmt(v)])),
  above: Object.fromEntries(Object.entries(g.above).map(([k, v]) => [k, fmt(v)])),
});

// Right after applying.
export function receivedEmail(app) {
  const T = textFor(app.lang);
  const html = signedLetter(SITE, `
    <p style="margin:0 0 14px 0;">${escapeHtml(T.hello(firstName(app.name)))}</p>
    ${para(T.received)}
    ${app.desired_code ? para(T.receivedCode(app.desired_code)) : ""}
    <p style="margin:0 0 6px 0;color:#64748b;font-size:13px;">${escapeHtml(T.replyHint)}</p>`);
  return { subject: T.receivedSubject, html };
}

// Sent when the partner is activated. `message` is the team's own words
// (editable in the admin, prefilled); the code box and the space button are
// added around it.
export function acceptedEmail({ app, partner, message }) {
  const T = textFor(app?.lang);
  const html = signedLetter(SITE, `
    <p style="margin:0 0 14px 0;">${escapeHtml(T.hello(firstName(partner.name)))}</p>
    ${para(message)}
    ${partner.code ? `${para(T.yourLink)}<p style="margin:-4px 0 18px 0;text-align:center;"><a href="${referralUrl(partner.code)}" style="color:#2563eb;font-weight:600;word-break:break-all;">${escapeHtml(referralUrl(partner.code))}</a></p>
    ${para(T.linkHow(partner.discount_pct ? Number(partner.discount_pct) : null) + (partner.discount_pct ? `${partner.code}**).` : "."))}
    ${partner.discount_pct ? codeBox(partner.code) : ""}
    ${para(T.earn(formatGrid(commissionGrid(partner))))}
    ${para(T.points)}
    ${para(T.levels)}` : ""}
    ${para(T.spaceHow(partner.email))}
    ${para(T.terms)}
    <p style="margin:6px 0 22px 0;text-align:center;">${button(SPACE_URL, T.spaceButton)}</p>
    <p style="margin:0 0 6px 0;color:#64748b;font-size:13px;">${escapeHtml(T.replyHint)}</p>`);
  return { subject: T.acceptedSubject, html };
}

export function declinedEmail({ app, message }) {
  const T = textFor(app.lang);
  const html = signedLetter(SITE, `
    <p style="margin:0 0 14px 0;">${escapeHtml(T.hello(firstName(app.name)))}</p>
    ${para(message)}`);
  return { subject: T.declinedSubject, html };
}

// The link that activates an invited account: our own password page, which
// redeems the single-use token in JavaScript (so a mail scanner fetching the
// link cannot spend it — see src/pages/ResetPassword.jsx). `type` is "invite"
// for a first invitation, "recovery" for a resend to an account that exists.
export const activationUrl = (tokenHash, type = "invite", base = SITE) =>
  `${base}/nouveau-mot-de-passe?token_hash=${encodeURIComponent(tokenHash)}&type=${type === "recovery" ? "recovery" : "invite"}`;

// The site the link should open: the live site, or — when the partner invites
// from one of this project's Vercel previews — that preview, so a change can be
// tried end to end before it ships. Any other origin falls back to the live
// site; the header is only ever compared, never trusted as a URL.
const PREVIEW_ORIGIN = /^https:\/\/tcf-project-pxt9-[a-z0-9-]+-extaziiks-projects\.vercel\.app$/;
export const linkBase = (origin) => (PREVIEW_ORIGIN.test(String(origin || "")) ? String(origin) : SITE);

// To a student a partner invited (POST action "invite"). French: the students
// are preparing a French exam, and the partner's own language is not theirs.
export function inviteEmail({ partner, email, link }) {
  const who = partner.name || "Votre enseignant";
  const code = partner.code
    ? para(`Grâce à ${who}, le code **${partner.code}**${partner.discount_pct ? ` vous donne **${Number(partner.discount_pct)} % de réduction** sur les forfaits Premium` : " est enregistré pour vous"} : il s'appliquera tout seul au moment du paiement.`)
    : "";
  const html = signedLetter(SITE, `
    <p style="margin:0 0 14px 0;">Bonjour,</p>
    ${para(`**${who}** vous a créé un compte sur **TCF Passerelle**, la plateforme de préparation au TCF Canada : quiz au format officiel, TCF blancs notés, correction de l'écrit et de l'oral par IA.\n\nPour l'activer, choisissez simplement votre mot de passe :`)}
    <p style="margin:6px 0 22px 0;text-align:center;">${button(link, "Activer mon compte")}</p>
    ${code}
    ${para(`Ce lien n'est valable que peu de temps. S'il a expiré, ouvrez ${SITE.replace(/^https?:\/\//, "")}/connexion, cliquez sur « Mot de passe oublié » et saisissez cette adresse : **${email}**.`)}
    <p style="margin:0 0 6px 0;color:#64748b;font-size:13px;">Vous ne connaissez pas ${escapeHtml(who)} ? Ignorez simplement ce message : sans mot de passe choisi, le compte reste inactif.</p>`);
  return { subject: `${who} vous invite sur TCF Passerelle`, html };
}

// « Versement effectué »: sent when the owner records a payout (Administration
// → Partenaires actifs). Proof for both sides: the amount, how it was paid,
// which months it settles, what remains, and where the points stand.
// `summary` is salesSummary() AFTER the payout; `payout` the row just stored.
const METHOD_NAMES = {
  fr: { bank: "virement bancaire", baridimob: "BaridiMob / CCP", cash: "espèces", other: "autre moyen" },
  en: { bank: "bank transfer", baridimob: "BaridiMob / CCP", cash: "cash", other: "other means" },
};
export function payoutEmail({ partner, payout, summary, lang }) {
  const en = lang === "en";
  const locale = en ? "en-CA" : "fr-FR";
  const dzd = (n) => `${Number(n).toLocaleString("fr-FR")} DA`;
  const monthName = (ym) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const t = summary?.totals || {};
  // The months this payout completed (or reached), oldest first.
  const covered = (summary?.months || [])
    .filter((m) => (m.settled && m.paidAt === payout.paid_at) || (!m.settled && m.paid > 0))
    .map((m) => (m.settled ? monthName(m.month) : `${monthName(m.month)} (${en ? "partly" : "en partie"})`))
    .reverse();
  const method = METHOD_NAMES[en ? "en" : "fr"][payout.method] || null;
  const lines = en ? [
    `We have just paid you **${dzd(payout.amount)}**${method ? ` by ${method}` : ""}${payout.note ? ` (reference: ${payout.note})` : ""}.`,
    covered.length ? `This payment covers: **${covered.join(", ")}**.` : "",
    `Balance still to receive: **${dzd(t.due || 0)}**${(t.due || 0) > 0 && (t.due || 0) < PAYOUT_MINIMUM ? ` — paid on the 28th once it reaches ${dzd(PAYOUT_MINIMUM)}` : ""}.`,
    `Your points: **${t.points || 0} pts** — ${t.pointsToNext ?? POINTS_PER_BONUS} more for your next ${dzd(BONUS_AMOUNT)} bonus.`,
    "Every sale and every payment is detailed in your partner space.",
  ] : [
    `Nous venons de vous verser **${dzd(payout.amount)}**${method ? ` par ${method}` : ""}${payout.note ? ` (référence : ${payout.note})` : ""}.`,
    covered.length ? `Ce versement couvre : **${covered.join(", ")}**.` : "",
    `Solde restant à recevoir : **${dzd(t.due || 0)}**${(t.due || 0) > 0 && (t.due || 0) < PAYOUT_MINIMUM ? ` — versé le 28 dès qu'il atteindra ${dzd(PAYOUT_MINIMUM)}` : ""}.`,
    `Vos points : **${t.points || 0} pts** — encore ${t.pointsToNext ?? POINTS_PER_BONUS} pts pour votre prochain bonus de ${dzd(BONUS_AMOUNT)}.`,
    "Le détail de chaque vente et de chaque versement est dans votre espace partenaire.",
  ];
  const T = textFor(lang);
  const html = signedLetter(SITE, `
    <p style="margin:0 0 14px 0;">${escapeHtml(T.hello(firstName(partner.name)))}</p>
    ${para(lines.filter(Boolean).join("\n\n"))}
    <p style="margin:6px 0 22px 0;text-align:center;">${button(SPACE_URL, T.spaceButton)}</p>
    <p style="margin:0 0 6px 0;color:#64748b;font-size:13px;">${escapeHtml(T.replyHint)}</p>`);
  return { subject: en ? `Payment sent: ${dzd(payout.amount)}` : `Versement effectué : ${dzd(payout.amount)}`, html };
}

// The prefilled messages the admin edits before sending.
export const DEFAULT_MESSAGES = {
  fr: {
    accepted: "Merci pour notre échange. Nous sommes ravis de vous compter parmi les partenaires de TCF Passerelle.",
    declined: "Merci pour votre demande et pour l'intérêt que vous portez à TCF Passerelle.\n\nAprès étude, nous ne pouvons pas donner suite pour le moment. Nous gardons vos coordonnées et n'hésiterons pas à revenir vers vous si l'occasion se présente.\n\nNous vous souhaitons une belle continuation.",
  },
  en: {
    accepted: "Thank you for our conversation. We are delighted to welcome you as a TCF Passerelle partner.",
    declined: "Thank you for your application and for your interest in TCF Passerelle.\n\nAfter review, we are unable to move forward at this time. We will keep your details and will not hesitate to get back to you if an opportunity arises.\n\nWe wish you all the best.",
  },
};
