import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "../auth.js";
import { HttpError } from "../groq.js";
import { audit, listAllUsers } from "./users.js";
import { createStripePromo, stripePromoExists } from "./promo.js";
import { sendMail, mailConfigured, TEAM_ADDRESS } from "../mailer.js";
import { acceptedEmail, declinedEmail, payoutEmail, salesSummary, DEFAULT_COMMISSIONS, DEFAULT_ABOVE, DEFAULT_THRESHOLD, PLAN_KEYS, pointsForPlan, commissionForPlan, commissionGrid, salesInMonth, planKey, buyerLabel, attachBuyer, COMMISSION_CURRENCY, pointLevelState, pointsForNewSale, partnerSalesHistory } from "../partners.js";

// Partner programme, admin side (Administration → Partenaires):
//   GET  /api/admin/partners                                   → { partners: [...] } with sales totals
//   POST { action: "activate", applicationId, discountPct?, commissions?, seats?, accessUntil?, message, sendEmail }
//   POST { action: "decline", applicationId, message, sendEmail }
//   POST { action: "payout", partnerId, amount, currency?, method?, note?, period? }   (period YYYY-MM = « mois payé »)
//   POST { action: "update", partnerId, commissions?, seats?, accessUntil?, status? }
//   POST { action: "create", kind, name, email, phone?, organisation?, code?, discountPct?, commissions?, seats?, accessUntil?, message, sendEmail }
//   POST { action: "add-sale", partnerId, plan, source, buyerEmail?, buyerName?, amount?, date?, note? }
//   POST { action: "delete-sale", saleId }   (sales added by hand only)
//
// A payout emails the partner « Versement effectué » unless notify is false.
//
// Activating is what turns an application into a partner: for a teacher or a
// creator, their chosen code becomes a live Stripe promotion code at the agreed
// discount (unless it already is one); the partner row is created; the
// application is marked accepted; and, if asked, the welcome email goes out
// with the code and the link to their space.

const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const CODE_KINDS = ["teacher", "creator"];
const SCHOOL_KINDS = ["school"];
const PAYOUT_METHODS = ["bank", "baridimob", "cash", "other"];
export const PERIOD_RE = /^\d{4}-\d{2}$/;
export const PARTNER_CODE_RE = /^[A-Z0-9]{4,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const pctOrNull = (v, { min = 0 } = {}) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > 100) throw new HttpError(400, "Pourcentage invalide (0 à 100).");
  return Math.round(n * 100) / 100;
};
const intOrNull = (v) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) throw new HttpError(400, "Nombre de places invalide.");
  return n;
};
// {"Starter":300,"Pro":800,"Ultimate":1800}: whole dinars, one per plan.
// A partner's grid as stored in partners.commissions: the base amounts per
// plan, the monthly threshold and the higher amounts after it — whole dinars.
// { Starter, Pro, Ultimate, threshold, above: { Starter, Pro, Ultimate } }
const commissionsOf = (v) => {
  const grid = (src, fallback, label) => {
    const out = {};
    for (const k of PLAN_KEYS) {
      const raw = src?.[k];
      const n = raw === "" || raw == null ? fallback[k] : Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 100000) throw new HttpError(400, `Commission ${k}${label} invalide (en dinars, nombre entier).`);
      out[k] = n;
    }
    return out;
  };
  const t = v?.threshold === "" || v?.threshold == null ? DEFAULT_THRESHOLD : Number(v.threshold);
  if (!Number.isInteger(t) || t < 0 || t > 1000) throw new HttpError(400, "Palier invalide (nombre de ventes par mois).");
  return { ...grid(v, DEFAULT_COMMISSIONS, ""), threshold: t, above: grid(v?.above, DEFAULT_ABOVE, " (palier 2)") };
};
const levelView = (sales) => {
  const { levels: _l, ...rest } = pointLevelState(sales); // eslint-disable-line no-unused-vars
  return rest;
};
const dateOrNull = (v) => {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new HttpError(400, "Date de fin invalide.");
  return String(v);
};

async function sendTo(to, { subject, html }) {
  if (!mailConfigured()) return false;
  try {
    await sendMail({ to, replyTo: TEAM_ADDRESS, subject, html });
    return true;
  } catch (err) {
    console.warn("partners: email:", err.message);
    return false;
  }
}

async function list(res) {
  const [{ data: partners, error }, { data: sales }, { data: payouts }, { data: referrals }] = await Promise.all([
    admin.from("partners").select("*").order("created_at", { ascending: false }),
    admin.from("partner_sales").select("*").order("occurred_at", { ascending: false }), // "*": works with or without the points column
    admin.from("partner_payouts").select("partner_id, paid_at, amount, currency, method, note, period").order("paid_at", { ascending: false }),
    // Empty when 20261130_partner_referrals.sql is not applied yet.
    admin.from("partner_referrals").select("partner_id, kind"),
  ]);
  if (error) throw new HttpError(503, error.code === "42P01" || /schema cache/.test(error.message) ? "missing-table" : error.message);
  const rows = (partners || []).map((p) => {
    const mine = (sales || []).filter((s) => s.partner_id === p.id);
    const paid = (payouts || []).filter((x) => x.partner_id === p.id);
    const refs = (referrals || []).filter((r) => r.partner_id === p.id);
    return {
      ...p, linked: !!p.user_id, user_id: undefined, summary: salesSummary(mine, paid), payouts: paid,
      grid: commissionGrid(p), // { base, above, threshold }, defaults filled in
      pointLevel: levelView(mine), // { level, points, monthBuyers, nextLevel, dropsAt, … }
      sales: mine.slice(0, 30).map(({ partner_id: _p, ...s }) => ({ ...s, points: s.points ?? pointsForPlan(s.plan_key || s.plan) })), // eslint-disable-line no-unused-vars
      referrals: { visits: refs.filter((r) => r.kind === "visit").length, signups: refs.filter((r) => r.kind === "signup").length },
    };
  });
  return res.status(200).json({ partners: rows });
}

async function activate(req, res, actor) {
  const b = req.body || {};
  const { data: app } = await admin.from("partner_applications").select("*").eq("id", String(b.applicationId || "")).maybeSingle();
  if (!app) throw new HttpError(404, "Demande introuvable.");
  return res.status(200).json(await activateApplication(app, b, actor));
}

// Turns an application (from the form, or created by « Créer un partenaire »)
// into a partner. Returns { ok, partner, emailed }.
async function activateApplication(app, b, actor) {
  const { data: existing } = await admin.from("partners").select("id").eq("application_id", app.id).maybeSingle();
  if (existing) throw new HttpError(409, "Cette demande a déjà un espace partenaire.");

  // Teachers and creators: their code is their referral link (?ref=CODE). A
  // discount for their students is optional; only then does the code become a
  // Stripe promotion code. Their commission is a fixed amount per plan.
  const withCode = CODE_KINDS.includes(app.kind) && !!app.desired_code;
  const discountPct = withCode ? pctOrNull(b.discountPct, { min: 1 }) : null;
  const commissions = commissionsOf(b.commissions);
  const seats = SCHOOL_KINDS.includes(app.kind) ? intOrNull(b.seats) : null;
  const accessUntil = SCHOOL_KINDS.includes(app.kind) ? dateOrNull(b.accessUntil) : null;

  // The Stripe code first: if Stripe refuses it, nothing else has changed.
  if (withCode && discountPct && !app.code_created_at) {
    await createStripePromo({ code: app.desired_code, pct: discountPct });
    await audit(actor, "create-promo", app.desired_code, { percent_off: discountPct, partner: app.id });
  }

  const { data: partner, error } = await admin.from("partners").insert({
    application_id: app.id,
    kind: app.kind,
    name: app.organisation || app.name,
    email: String(app.email).trim().toLowerCase(),
    code: withCode ? app.desired_code : null,
    discount_pct: discountPct,
    commissions,
    seats,
    access_until: accessUntil,
    created_by: actor.id,
  }).select().single();
  if (error) throw new HttpError(502, `Espace non créé : ${error.message}`);

  await admin.from("partner_applications").update({
    status: "accepted",
    ...(withCode && discountPct && !app.code_created_at ? { code_created_at: new Date().toISOString() } : {}),
  }).eq("id", app.id);
  await audit(actor, "partner-activate", partner.email, { partner: partner.id, kind: partner.kind, code: partner.code, discount_pct: discountPct, commissions, seats, access_until: accessUntil });

  const message = String(b.message || "").trim().slice(0, 4000);
  const emailed = b.sendEmail ? await sendTo(partner.email, acceptedEmail({ app, partner, message })) : false;
  return { ok: true, partner, emailed };
}

// « Créer un partenaire »: someone the owner recruited directly (WhatsApp, a
// meeting) — no form to fill. An application is written for them anyway, as
// accepted and marked as created by the admin, so every partner has one and
// the activation path is the same. They have not ticked the terms: the welcome
// email points to them, and the application says who created it.
async function create(req, res, actor) {
  const b = req.body || {};
  const kind = ["school", "teacher", "creator", "other"].includes(b.kind) ? b.kind : null;
  if (!kind) throw new HttpError(400, "Choisissez le type de partenaire.");
  const name = String(b.name || "").trim().slice(0, 120);
  const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
  if (!name) throw new HttpError(400, "Indiquez le nom du partenaire.");
  if (!EMAIL_RE.test(email)) throw new HttpError(400, "Adresse email invalide.");
  const code = CODE_KINDS.includes(kind) ? String(b.code || "").trim().toUpperCase() : null;
  if (CODE_KINDS.includes(kind) && !PARTNER_CODE_RE.test(code)) throw new HttpError(400, "Code : 4 à 15 lettres ou chiffres, sans espace (il forme le lien ?ref=CODE).");
  if (code) {
    const [{ data: takenP }, { data: takenA }] = await Promise.all([
      admin.from("partners").select("id").eq("code", code).maybeSingle(),
      admin.from("partner_applications").select("id").eq("desired_code", code).neq("status", "declined").limit(1),
    ]);
    if (takenP || takenA?.length) throw new HttpError(409, "Ce code est déjà pris.");
  }
  const { data: dup } = await admin.from("partners").select("id").eq("email", email).maybeSingle();
  if (dup) throw new HttpError(409, "Un partenaire existe déjà avec cette adresse.");

  const { data: app, error } = await admin.from("partner_applications").insert({
    kind, name, email,
    phone: b.phone ? String(b.phone).trim().slice(0, 40) : null,
    organisation: b.organisation ? String(b.organisation).trim().slice(0, 160) : null,
    desired_code: code,
    status: "accepted",
    lang: b.lang === "en" ? "en" : "fr",
    admin_notes: `Créé depuis l'administration par ${actor.email || "un admin"} le ${new Date().toISOString().slice(0, 10)}.`,
  }).select().single();
  if (error) throw new HttpError(502, `Partenaire non créé : ${error.message}`);
  await audit(actor, "partner-create", email, { application: app.id, kind, code });
  return res.status(200).json(await activateApplication(app, b, actor));
}

// « Ajouter une vente »: a purchase the automatic crediting missed — typically
// a friend who bought before being tied to the partner. Credited at the
// partner's current rate and points; the buyer, when found by email, is tied
// to the partner from now on (unless they already have one).
async function addSale(req, res, actor) {
  const b = req.body || {};
  const { data: partner } = await admin.from("partners").select("*").eq("id", String(b.partnerId || "")).maybeSingle();
  if (!partner) throw new HttpError(404, "Partenaire introuvable.");
  const plan = planKey(b.plan);
  if (!plan) throw new HttpError(400, "Choisissez le forfait (Starter, Pro ou Ultimate).");
  const source = b.source === "stripe" ? "stripe" : "dzd";
  const date = b.date ? String(b.date) : null;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Date invalide.");

  let buyer = null;
  const buyerEmail = String(b.buyerEmail || "").trim().toLowerCase();
  if (buyerEmail) {
    if (!EMAIL_RE.test(buyerEmail)) throw new HttpError(400, "Adresse de l'acheteur invalide.");
    buyer = (await listAllUsers()).find((u) => String(u.email || "").toLowerCase() === buyerEmail) || null;
    if (!buyer) throw new HttpError(404, "Aucun compte avec cette adresse : laissez le champ vide et indiquez seulement le prénom.");
    if (buyer.id === partner.user_id) throw new HttpError(400, "C'est le compte du partenaire lui-même : ses achats ne comptent pas.");
  }
  const label = String(b.buyerName || "").trim().slice(0, 60) || buyerLabel(buyer);
  const attached = buyer ? await attachBuyer(admin, partner, buyer.id, "existing") : false;

  const row = {
    partner_id: partner.id,
    source,
    external_id: `manual:${crypto.randomUUID()}`,
    amount: Math.max(0, Math.round((Number(b.amount) || 0) * 100) / 100),
    currency: source === "stripe" ? "USD" : "DZD",
    plan,
    plan_key: plan,
    buyer_label: label || null,
    commission_pct: 0,
    // Its bracket follows its rank among the partner's sales of that month.
    commission: commissionForPlan(partner, plan, (await salesInMonth(admin, partner.id, date ? `${date}T12:00:00Z` : new Date())) + 1),
    commission_currency: COMMISSION_CURRENCY,
    // Points at the partner's level on that date.
    points: pointsForNewSale(await partnerSalesHistory(admin, partner.id), { occurred_at: date ? `${date}T12:00:00Z` : new Date().toISOString(), buyer_user_id: buyer?.id || null, buyer_label: label || null, plan }),
    buyer_user_id: buyer?.id || null,
    ...(date ? { occurred_at: `${date}T12:00:00Z` } : {}),
  };
  const { data: sale, error } = await admin.from("partner_sales").insert(row).select().single();
  if (error) throw new HttpError(502, error.message);
  await audit(actor, "partner-add-sale", partner.email, { partner: partner.id, sale: sale.id, plan, buyer: buyer?.email || label || null, note: b.note ? String(b.note).slice(0, 200) : null });
  return res.status(200).json({ ok: true, sale, attached, buyerFound: !!buyer });
}

// Removes a sale added by hand (a mistake). Automatic sales are never deleted
// here: they mirror a real payment.
async function deleteSale(req, res, actor) {
  const id = String(req.body?.saleId || "");
  const { data: sale } = await admin.from("partner_sales").select("id, partner_id, external_id, plan_key, commission").eq("id", id).maybeSingle();
  if (!sale) throw new HttpError(404, "Vente introuvable.");
  if (!String(sale.external_id).startsWith("manual:")) throw new HttpError(403, "Seules les ventes ajoutées à la main peuvent être supprimées.");
  const { error } = await admin.from("partner_sales").delete().eq("id", id);
  if (error) throw new HttpError(502, error.message);
  await audit(actor, "partner-delete-sale", sale.partner_id, { sale: id, plan: sale.plan_key, commission: sale.commission });
  return res.status(200).json({ ok: true });
}

async function decline(req, res, actor) {
  const b = req.body || {};
  const { data: app } = await admin.from("partner_applications").select("*").eq("id", String(b.applicationId || "")).maybeSingle();
  if (!app) throw new HttpError(404, "Demande introuvable.");
  await admin.from("partner_applications").update({ status: "declined" }).eq("id", app.id);
  await audit(actor, "partner-decline", app.email, { application: app.id });
  const message = String(b.message || "").trim().slice(0, 4000);
  const emailed = b.sendEmail && message ? await sendTo(app.email, declinedEmail({ app, message })) : false;
  return res.status(200).json({ ok: true, emailed });
}

async function payout(req, res, actor) {
  const b = req.body || {};
  const amount = Number(b.amount);
  if (!(amount > 0)) throw new HttpError(400, "Montant invalide.");
  const currency = String(b.currency || "DZD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, "Devise invalide.");
  const period = b.period ? String(b.period) : null;
  if (period && !PERIOD_RE.test(period)) throw new HttpError(400, "Mois invalide.");
  const row = {
    partner_id: String(b.partnerId || ""),
    amount: Math.round(amount * 100) / 100,
    currency,
    method: PAYOUT_METHODS.includes(b.method) ? b.method : null,
    note: b.note ? String(b.note).trim().slice(0, 500) : null,
    period,
    created_by: actor.id,
  };
  const { data: stored, error } = await admin.from("partner_payouts").insert(row).select().single();
  if (error?.code === "23505") throw new HttpError(409, "Un versement du solde a déjà été enregistré ce mois-ci pour ce partenaire : utilisez « Autre versement » pour un complément.");
  if (error) throw new HttpError(502, error.message);
  await audit(actor, "partner-payout", row.partner_id, { amount: row.amount, currency, method: row.method, period });

  // « Versement effectué » to the partner, with the statement as it now stands.
  let emailed = false;
  if (b.notify !== false) {
    const [{ data: partner }, { data: sales }, { data: payouts }] = await Promise.all([
      admin.from("partners").select("*").eq("id", row.partner_id).maybeSingle(),
      admin.from("partner_sales").select("*").eq("partner_id", row.partner_id),
      admin.from("partner_payouts").select("*").eq("partner_id", row.partner_id),
    ]);
    if (partner) {
      const { data: app } = partner.application_id
        ? await admin.from("partner_applications").select("lang").eq("id", partner.application_id).maybeSingle()
        : { data: null };
      emailed = await sendTo(partner.email, payoutEmail({ partner, payout: stored, summary: salesSummary(sales || [], payouts || []), lang: app?.lang }));
    }
  }
  return res.status(200).json({ ok: true, emailed });
}

// « Donner un code »: a partner activated without one (an « Autre » or a
// school) becomes a creator or a teacher, with a referral link and — when a
// discount is given — a Stripe promotion code. The code must be free among
// partners, applications AND Stripe: a partner code equal to an existing
// promotion code (TCF50…) would tie every buyer using it to this partner.
async function setCode(req, res, actor) {
  const b = req.body || {};
  const { data: partner } = await admin.from("partners").select("*").eq("id", String(b.partnerId || "")).maybeSingle();
  if (!partner) throw new HttpError(404, "Partenaire introuvable.");
  if (partner.code) throw new HttpError(409, "Ce partenaire a déjà un code.");
  const kind = CODE_KINDS.includes(b.kind) ? b.kind : null;
  if (!kind) throw new HttpError(400, "Choisissez Créateur de contenu ou Professeur.");
  const code = String(b.code || "").trim().toUpperCase();
  if (!PARTNER_CODE_RE.test(code)) throw new HttpError(400, "Code : 4 à 15 lettres ou chiffres, sans espace (il forme le lien ?ref=CODE).");
  const discountPct = pctOrNull(b.discountPct, { min: 1 });
  const [{ data: takenP }, { data: takenA }] = await Promise.all([
    admin.from("partners").select("id").eq("code", code).maybeSingle(),
    admin.from("partner_applications").select("id").eq("desired_code", code).neq("status", "declined").neq("id", partner.application_id || "00000000-0000-0000-0000-000000000000").limit(1),
  ]);
  if (takenP || takenA?.length) throw new HttpError(409, "Ce code est déjà pris par un autre partenaire.");
  if (await stripePromoExists(code)) throw new HttpError(409, "Ce code existe déjà dans Stripe (code promo) : choisissez-en un autre.");
  if (discountPct) {
    await createStripePromo({ code, pct: discountPct });
    await audit(actor, "create-promo", code, { percent_off: discountPct, partner: partner.id });
  }
  const { error } = await admin.from("partners").update({ kind, code, discount_pct: discountPct }).eq("id", partner.id).is("code", null);
  if (error) throw new HttpError(502, error.message);
  if (partner.application_id) {
    await admin.from("partner_applications").update({ kind, desired_code: code, ...(discountPct ? { code_created_at: new Date().toISOString() } : {}) }).eq("id", partner.application_id);
  }
  await audit(actor, "partner-set-code", partner.email, { partner: partner.id, from: partner.kind, kind, code, discount_pct: discountPct });
  return res.status(200).json({ ok: true });
}

async function update(req, res, actor) {
  const b = req.body || {};
  const patch = {};
  if ("commissions" in b) patch.commissions = commissionsOf(b.commissions);
  if ("seats" in b) patch.seats = intOrNull(b.seats);
  if ("accessUntil" in b) patch.access_until = dateOrNull(b.accessUntil);
  if ("status" in b) {
    if (!["active", "paused"].includes(b.status)) throw new HttpError(400, "Statut inconnu.");
    patch.status = b.status;
  }
  if (!Object.keys(patch).length) throw new HttpError(400, "Rien à modifier.");
  const { error } = await admin.from("partners").update(patch).eq("id", String(b.partnerId || ""));
  if (error) throw new HttpError(502, error.message);
  await audit(actor, "partner-update", String(b.partnerId), patch);
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  try {
    const actor = await requireAdmin(req);
    if (req.method === "GET") return await list(res);
    if (req.method === "POST") {
      const { action } = req.body || {};
      if (action === "activate") return await activate(req, res, actor);
      if (action === "decline") return await decline(req, res, actor);
      if (action === "payout") return await payout(req, res, actor);
      if (action === "update") return await update(req, res, actor);
      if (action === "set-code") return await setCode(req, res, actor);
      if (action === "create") return await create(req, res, actor);
      if (action === "add-sale") return await addSale(req, res, actor);
      if (action === "delete-sale") return await deleteSale(req, res, actor);
      throw new HttpError(400, "Action inconnue.");
    }
    throw new HttpError(405, "Method not allowed");
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || "Erreur serveur." });
  }
}
