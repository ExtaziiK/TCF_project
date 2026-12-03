import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "../auth.js";
import { HttpError } from "../groq.js";

// Promo code management (admin only). Codes live in Stripe — a Coupon holds
// the discount, a Promotion Code is its customer-facing name — so redemption,
// expiry and usage counting are enforced by Stripe at checkout, not by us.
//
//   GET  /api/admin/promo                    → { codes: [...] }
//   POST /api/admin/promo { action: "create", code, percentOff|amountOff,
//                           duration, durationInMonths?, maxRedemptions?, expiresAt? }
//   POST /api/admin/promo { action: "toggle", id, active }
//   POST /api/admin/promo { action: "delete", id }

// Built on first use, not at import. This handler shares ONE serverless
// function with every other admin route (api/admin/[resource].js), so a
// client constructed at module scope throws for users, stats, usage and
// sujets too — none of which touch Stripe — the moment STRIPE_SECRET_KEY is
// missing or the constructor changes its mind about a bad key.
let client = null;
const stripe = () => (client ||= new Stripe(process.env.STRIPE_SECRET_KEY));
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const CODE_RE = /^[A-Z0-9_-]{3,30}$/;

// Fixed-amount coupons carry a currency, and Stripe refuses to apply one whose
// currency differs from the price being bought — the checkout session errors
// outright. Our Stripe prices are all USD, so this must stay USD: change it
// only alongside the prices themselves. Percentage coupons carry no currency
// and are unaffected. NOTE: a coupon's currency is immutable once created, so
// codes made before this was corrected must be recreated, not edited.
const COUPON_CURRENCY = "usd";

// Since the 2025+ API, a promotion code's coupon lives under `promotion.coupon`
// (was a top-level `coupon`). It's only the full object when expanded; otherwise
// it's just an id string. Callers below expand it.
const couponOf = (pc) => (pc?.promotion?.coupon && typeof pc.promotion.coupon === "object" ? pc.promotion.coupon : null);

// A promotion code whose coupon is gone is one we retired (see the delete
// action): Stripe keeps the promotion-code object forever, so this is what
// makes a deleted code disappear from the panel. Stripe returns a deleted
// object as a `{ id, deleted: true }` stub when expanded.
const isLive = (pc) => {
  const coupon = couponOf(pc);
  return !!coupon && !coupon.deleted;
};

async function audit(actor, action, target, detail) {
  await admin.from("admin_audit_log").insert({
    actor_id: actor.id,
    actor_email: actor.email,
    action,
    target,
    detail: detail || null,
  });
}

const toRow = (pc) => {
  const coupon = couponOf(pc);
  return {
    id: pc.id,
    code: pc.code,
    active: pc.active,
    timesRedeemed: pc.times_redeemed || 0,
    maxRedemptions: pc.max_redemptions || null,
    expiresAt: pc.expires_at ? new Date(pc.expires_at * 1000).toISOString() : null,
    percentOff: coupon?.percent_off || null,
    amountOff: coupon?.amount_off || null,
    currency: coupon?.currency || null,
    duration: coupon?.duration || "once",
    durationInMonths: coupon?.duration_in_months || null,
    createdAt: new Date(pc.created * 1000).toISOString(),
  };
};

// The Stripe side of a new code: a coupon, then the promotion code customers
// type. Inputs already validated by the caller. Shared with partner activation
// (./partners.js), which creates a partner's percentage code the same way.
// Does a Stripe promotion code with this exact text exist (active or not)?
export async function stripePromoExists(code) {
  const { data } = await stripe().promotionCodes.list({ code, limit: 1 });
  return data.length > 0;
}

export async function createStripePromo({ code, pct = 0, amt = 0, duration = "once", months = 0, maxRedemptions, expiresAt }) {
  const coupon = await stripe().coupons.create({
    name: code,
    duration,
    ...(duration === "repeating" ? { duration_in_months: months } : {}),
    ...(pct ? { percent_off: pct } : { amount_off: Math.round(amt * 100), currency: COUPON_CURRENCY }),
  });
  try {
    return await stripe().promotionCodes.create({
      // Since API 2025+, the coupon is nested under `promotion` (a top-level
      // `coupon` now errors with "Received unknown parameter: coupon").
      promotion: { type: "coupon", coupon: coupon.id },
      code,
      expand: ["promotion.coupon"],
      ...(Number(maxRedemptions) > 0 ? { max_redemptions: Number(maxRedemptions) } : {}),
      ...(expiresAt ? { expires_at: Math.floor(new Date(expiresAt).getTime() / 1000) } : {}),
    });
  } catch (err) {
    // Don't leave an orphaned coupon behind (e.g. duplicate code name).
    await stripe().coupons.del(coupon.id).catch(() => {});
    throw new HttpError(400, err.message || "Création du code refusée par Stripe.");
  }
}

async function handleCreate(req, res, actor) {
  const { percentOff, amountOff, duration = "once", durationInMonths, maxRedemptions, expiresAt } = req.body;
  const code = String(req.body.code || "").trim().toUpperCase();

  if (!CODE_RE.test(code)) throw new HttpError(400, "Code invalide : 3 à 30 caractères (A-Z, 0-9, tirets).");
  const pct = Number(percentOff) || 0;
  const amt = Number(amountOff) || 0;
  if ((pct <= 0) === (amt <= 0)) throw new HttpError(400, "Indiquez un pourcentage OU un montant de rabais.");
  if (pct && (pct < 1 || pct > 100)) throw new HttpError(400, "Le pourcentage doit être entre 1 et 100.");
  if (!["once", "repeating", "forever"].includes(duration)) throw new HttpError(400, "Durée inconnue.");
  const months = Number(durationInMonths) || 0;
  if (duration === "repeating" && (months < 1 || months > 36)) throw new HttpError(400, "Durée en mois requise (1 à 36).");

  const promo = await createStripePromo({ code, pct, amt, duration, months, maxRedemptions, expiresAt });

  await audit(actor, "create-promo", code, {
    percent_off: pct || null,
    amount_off: amt ? Math.round(amt * 100) : null,
    duration,
    duration_in_months: duration === "repeating" ? months : null,
    max_redemptions: Number(maxRedemptions) || null,
    expires_at: expiresAt || null,
  });
  res.status(200).json({ code: toRow(promo) });
}

export default async function handler(req, res) {
  try {
    const actor = await requireAdmin(req);

    if (req.method === "GET") {
      const { data } = await stripe().promotionCodes.list({ limit: 100, expand: ["data.promotion.coupon"] });
      return res.status(200).json({ codes: data.filter(isLive).map(toRow) });
    }

    if (req.method === "POST") {
      const { action } = req.body || {};
      if (action === "create") return await handleCreate(req, res, actor);
      if (action === "toggle") {
        const { id, active } = req.body;
        if (!id) throw new HttpError(400, "id requis.");
        const promo = await stripe().promotionCodes.update(id, { active: !!active, expand: ["promotion.coupon"] });
        await audit(actor, "toggle-promo", promo.code, { active: !!active });
        return res.status(200).json({ code: toRow(promo) });
      }
      // Stripe has no delete endpoint for promotion codes — only coupons can be
      // deleted. Every code we create owns its coupon one-to-one (handleCreate),
      // so dropping the coupon retires the code for good: it can never be
      // redeemed again, and isLive() hides it from the listing. Deactivating
      // first means the code is already unusable even if the coupon delete
      // fails, rather than the reverse. Subscriptions that already redeemed it
      // keep their discount — Stripe applies it from the subscription, not the
      // coupon. Use "toggle" instead to pause a code you may want back.
      if (action === "delete") {
        const { id } = req.body;
        if (!id) throw new HttpError(400, "id requis.");
        const promo = await stripe().promotionCodes.retrieve(id, { expand: ["promotion.coupon"] });
        const coupon = couponOf(promo);
        if (promo.active) await stripe().promotionCodes.update(id, { active: false });
        if (coupon && !coupon.deleted) await stripe().coupons.del(coupon.id);
        await audit(actor, "delete-promo", promo.code, {
          coupon_id: coupon?.id || null,
          times_redeemed: promo.times_redeemed || 0,
        });
        return res.status(200).json({ deleted: true, id });
      }
      throw new HttpError(400, "Action inconnue.");
    }

    throw new HttpError(405, "Method not allowed");
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Promo request failed." });
  }
}
