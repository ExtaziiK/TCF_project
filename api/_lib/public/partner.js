import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { requireUser } from "../auth.js";
import { enforceRateLimit } from "../ratelimit.js";
import { sendMail, mailConfigured, TEAM_ADDRESS } from "../mailer.js";
import { escapeHtml } from "../emailLayout.js";
import { normalizeWhatsApp } from "../phone.js";
import { receivedEmail, salesSummary, activationUrl, inviteEmail, linkBase, attachBuyer, commissionGrid, pointsForPlan, pointLevelState, POINT_LEVELS } from "../partners.js";

// POST /api/public/partner — the « Devenir partenaire » form (src/pages/
// Partenaires.jsx): a school or training centre, a French teacher, a content
// creator, or anyone else who wants to work with Passerelle.
//
// Same two-way delivery as the support form (./support.js), for the same
// reason — an application nobody is told about waits forever:
//   - a row in partner_applications, worked through in Administration →
//     Partenaires (status, private notes, one-click promo code);
//   - an email to the team mailbox, Reply-To the applicant, with a one-tap
//     WhatsApp link when the number can be made international.
// Either one alone is enough to answer "ok".
//
// Teachers and creators pick the promo code their audience will use. It must
// be free both among live applications and in Stripe, where codes live once
// created (api/_lib/admin/promo.js); the admin creates it on acceptance.
//
// Open to visitors (no account needed to apply), so it is rate-limited per IP
// and carries a honeypot field: a filled `website` is a bot, answered "ok" and
// dropped, so the bot learns nothing.

const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
// Lazy, as in promo-validate.js: a missing STRIPE_SECRET_KEY must not break
// the other handlers sharing this function.
let stripeClient = null;
const stripe = () => (stripeClient ||= new Stripe(process.env.STRIPE_SECRET_KEY));

export const KIND_LABELS = { school: "École / centre de langues", teacher: "Professeur de français", creator: "Créateur de contenu", other: "Autre partenariat" };
export const TESTS = ["TCF Canada", "TCF tout public", "TCF Québec", "TEF", "DELF / DALF"];
export const STUDENT_BANDS = ["1 à 10", "11 à 30", "31 à 100", "Plus de 100"];
export const AUDIENCE_BANDS = ["Moins de 1 000", "1 000 à 10 000", "10 000 à 100 000", "Plus de 100 000"];
export const COURSE_FORMATS = { online: "En ligne", onsite: "En présentiel", both: "Les deux" };
export const PAYOUT_METHODS = { bank: "Virement bancaire", baridimob: "BaridiMob / CCP" };
const LINK_KEYS = ["instagram", "youtube", "tiktok", "other"];
// Who gets a promo code of their own (schools sign a group agreement instead).
export const CODE_KINDS = ["teacher", "creator"];
export const CODE_RE = /^[A-Z0-9]{4,15}$/;
// The partner terms in force (src/constants/partnerTerms.js — keep in step;
// tests/partner-application.test.mjs checks they match). An application must
// have accepted exactly this version: a page left open across a change of
// terms is asked to reload rather than recorded against the wrong text.
export const PARTNER_TERMS_VERSION = "2026-11-30.4";

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const orNull = (v) => (v ? v : null);
const oneOf = (v, list) => (list.includes(v) ? v : null);

// The application, cleaned: every field clipped to the column's limit, only
// the fields of its kind kept. Returns { row } or { error } (French, shown as is).
export function cleanApplication(b = {}) {
  const kind = Object.hasOwn(KIND_LABELS, b.kind) ? b.kind : null;
  if (!kind) return { error: "Choisissez le type de partenariat." };
  if (b.termsAccepted !== true) return { error: "Lisez et acceptez les conditions du programme partenaire pour envoyer votre demande." };
  if (b.termsVersion !== PARTNER_TERMS_VERSION) return { error: "Les conditions du programme ont changé : rechargez la page pour lire et accepter la nouvelle version." };
  const name = clip(b.name, 120);
  const email = clip(b.email, 200);
  const country = clip(b.country, 60);
  const phone = normalizeWhatsApp(b.phone, country);
  if (!name) return { error: "Indiquez votre nom." };
  if (!/.+@.+\..+/.test(email)) return { error: "Entrez une adresse courriel valide." };
  if (phone.typed && !phone.ok) return { error: "Entrez un numéro WhatsApp valide, avec l'indicatif du pays (par exemple +213 5XX XX XX XX)." };

  const row = {
    kind, name, email,
    phone: orNull(phone.e164 || phone.typed),
    country: orNull(country),
    city: orNull(clip(b.city, 80)),
    message: orNull(clip(b.message, 3000)),
    lang: b.lang === "en" ? "en" : "fr",
    terms_version: PARTNER_TERMS_VERSION,
    terms_accepted_at: new Date().toISOString(),
  };
  const links = () => {
    const raw = typeof b.links === "object" && b.links ? b.links : {};
    return Object.fromEntries(LINK_KEYS.map((k) => [k, clip(raw[k], 300)]).filter(([, v]) => v));
  };

  if (kind === "school") {
    row.organisation = clip(b.organisation, 160);
    row.role = orNull(clip(b.role, 120));
    row.students_per_year = oneOf(b.studentsPerYear, STUDENT_BANDS);
    row.tests = (Array.isArray(b.tests) ? b.tests : []).filter((x) => TESTS.includes(x));
    row.course_format = Object.hasOwn(COURSE_FORMATS, b.courseFormat) ? b.courseFormat : null;
    row.current_prep = orNull(clip(b.currentPrep, 1000));
    if (!row.organisation) return { error: "Indiquez le nom de l'établissement." };
    // A school is called back: the meeting is the point of the form.
    if (!phone.typed) return { error: "Indiquez un numéro WhatsApp pour que nous puissions vous rappeler." };
  }

  if (kind === "teacher") {
    row.students_per_year = oneOf(b.studentsPerYear, STUDENT_BANDS);
    row.course_format = Object.hasOwn(COURSE_FORMATS, b.courseFormat) ? b.courseFormat : null;
    row.links = links();
  }

  if (kind === "creator") {
    row.links = links();
    row.audience_size = oneOf(b.audienceSize, AUDIENCE_BANDS);
    row.audience_country = orNull(clip(b.audienceCountry, 120));
    row.topics = orNull(clip(b.topics, 300));
    if (!Object.keys(row.links).length) return { error: "Ajoutez au moins un lien vers votre chaîne ou votre compte." };
  }

  if (CODE_KINDS.includes(kind)) {
    const code = clip(b.desiredCode, 30).toUpperCase();
    if (!CODE_RE.test(code)) return { error: "Choisissez un code de 4 à 15 lettres ou chiffres, sans espace (par exemple SAMIRA10)." };
    row.desired_code = code;
    row.payout_method = Object.hasOwn(PAYOUT_METHODS, b.payoutMethod) ? b.payoutMethod : null;
    row.payout_details = orNull(clip(b.payoutDetails, 300));
  }

  if (kind === "other") {
    row.organisation = orNull(clip(b.organisation, 160));
    if (!row.message) return { error: "Décrivez en quelques mots ce que vous proposez." };
  }

  return { row, waLink: phone.waLink };
}

// The application as label/value lines, for the email. Payout details are
// left out on purpose: they stay in the admin, not in a mailbox.
export function applicationLines(row) {
  const links = Object.entries(row.links || {}).map(([k, v]) => `${k} : ${v}`).join("\n");
  return [
    ["Type", KIND_LABELS[row.kind]],
    ["Établissement", row.organisation],
    ["Fonction", row.role],
    ["WhatsApp", row.phone],
    ["Pays", [row.city, row.country].filter(Boolean).join(", ")],
    ["Élèves", row.students_per_year],
    ["Format des cours", COURSE_FORMATS[row.course_format]],
    ["Examens préparés", (row.tests || []).join(", ")],
    ["Préparation actuelle", row.current_prep],
    ["Liens", links],
    ["Audience", row.audience_size],
    ["Pays de l'audience", row.audience_country],
    ["Sujets", row.topics],
    ["Code souhaité", row.desired_code],
    ["Paiement", PAYOUT_METHODS[row.payout_method]],
    ["Langue du formulaire", row.lang === "en" ? "anglais" : null],
    ["Conditions acceptées", row.terms_version ? `version ${row.terms_version}` : null],
  ].filter(([, v]) => v);
}

// Is the code still free? Taken by a live application, or already a Stripe
// promotion code (active or not). A lookup that fails says "free": the unique
// index on partner_applications still stops a duplicate, and the admin sees the
// conflict when creating the code.
async function codeTaken(code) {
  const { data } = await admin.from("partner_applications").select("id").eq("desired_code", code).neq("status", "declined").limit(1);
  if (data?.length) return true;
  if (!process.env.STRIPE_SECRET_KEY) return false;
  try {
    const { data: codes } = await stripe().promotionCodes.list({ code, limit: 1 });
    return codes.length > 0;
  } catch {
    return false;
  }
}

// GET /api/public/partner — the signed-in partner's space (src/pages/
// EspacePartenaire.jsx). The account is found by user_id, or — the first time —
// by its VERIFIED email matching the address the partner applied with; it is
// then linked for good and flagged in app_metadata (partner_id), which is what
// shows « Espace partenaire » in the menu. Buyers stay anonymous: a sale is a
// date, a pass and an amount, never a name or an account.
async function space(req, res) {
  const user = await requireUser(req);
  let { data: p } = await admin.from("partners").select("*").eq("user_id", user.id).maybeSingle();
  if (!p && user.email && user.email_confirmed_at) {
    // Exact match on the lowercased address (partners.email is stored lowercased
    // by api/_lib/admin/partners.js) — ilike would read "_" in an address as a wildcard.
    const { data: candidates } = await admin.from("partners").select("*").is("user_id", null).eq("email", user.email.trim().toLowerCase());
    if (candidates?.length === 1) {
      const { data: linked } = await admin.from("partners").update({ user_id: user.id }).eq("id", candidates[0].id).is("user_id", null).select().maybeSingle();
      if (linked) {
        p = linked;
        await admin.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, partner_id: p.id } }).catch(() => {});
      }
    }
  }
  if (!p) return res.status(200).json({ partner: null });
  // The flag can go missing (an admin edited the account by hand): put it back.
  if (user.app_metadata?.partner_id !== p.id) {
    await admin.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, partner_id: p.id } }).catch(() => {});
  }

  const count = (kind) => admin.from("partner_referrals").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("kind", kind);
  const [{ data: sales }, { data: payouts }, visits, signups, { data: inviteRows }] = await Promise.all([
    admin.from("partner_sales").select("*").eq("partner_id", p.id).order("occurred_at", { ascending: false }).limit(1000),
    admin.from("partner_payouts").select("paid_at, amount, currency, method, note, period").eq("partner_id", p.id).order("paid_at", { ascending: false }),
    count("visit"),
    count("signup"),
    admin.from("partner_invites").select("email, user_id, invited_at, last_sent_at").eq("partner_id", p.id).order("invited_at", { ascending: false }).limit(100),
  ]);
  // Each invitation's status, read from the account: activated once the
  // student chose a password (which confirms the address).
  const invites = await Promise.all((inviteRows || []).map(async (r) => {
    let activated = false;
    if (r.user_id) {
      const { data: u } = await admin.auth.admin.getUserById(r.user_id).catch(() => ({ data: null }));
      activated = !!u?.user?.email_confirmed_at;
    }
    return { email: r.email, invitedAt: r.invited_at, lastSentAt: r.last_sent_at, activated, gone: !r.user_id };
  }));
  return res.status(200).json({
    partner: {
      kind: p.kind, name: p.name, email: p.email, code: p.code, status: p.status,
      discountPct: p.discount_pct != null ? Number(p.discount_pct) : null,
      grid: commissionGrid(p), // { base, above, threshold }
      // Point level: where they stand, and the whole ladder to show.
      pointLevel: (({ levels: _l, ...rest }) => rest)(pointLevelState(sales || [])), // eslint-disable-line no-unused-vars
      pointLevels: POINT_LEVELS,
      seats: p.seats, accessUntil: p.access_until, since: p.created_at,
    },
    summary: salesSummary(sales || [], payouts || []),
    // Missing table (20261130 not applied) reads as no referrals yet.
    referrals: { visits: visits.count || 0, signups: signups.count || 0 },
    invites,
    // What the partner may see of a sale — never the buyer's account, the
    // amount paid or the payment reference (read with "*" so the page works
    // before and after the points column exists).
    sales: (sales || []).slice(0, 100).map((x) => ({
      occurred_at: x.occurred_at, source: x.source, plan: x.plan, plan_key: x.plan_key, buyer_label: x.buyer_label,
      commission: x.commission, points: x.points ?? pointsForPlan(x.plan_key || x.plan),
    })),
    payouts: payouts || [],
  });
}

// POST { action: "visit" | "signup", code, visitorId } — a referral link
// (?ref=CODE, src/utils/referral.js) was opened, or a signed-in account carries
// one. Always answers 200: the visitor's page must never show an error for
// this, and a bot learns nothing from a refusal. Only an ACTIVE partner counts.
//
// "signup" ties the account to the partner for good (attachBuyer: first
// partner wins, never the partner themselves) when it is NEW (created in the
// last 7 days) or has NEVER PAID — so a partner cannot claim the renewals of
// customers who were already ours by sharing a link with them.
//
// "visit" also tells the browser whether the partner's code gives a discount:
// only then is it pre-applied at checkout (it would otherwise be refused by
// Stripe, and would hide the welcome offer for nothing).
export const REFERRAL_CODE_RE = /^[A-Z0-9_-]{3,30}$/;
export const VISITOR_RE = /^[a-z0-9-]{8,64}$/;
export const SIGNUP_WINDOW_DAYS = 7;
export const isRecentAccount = (createdAt, now = Date.now()) =>
  !!createdAt && now - Date.parse(createdAt) <= SIGNUP_WINDOW_DAYS * 24 * 3600 * 1000;
// Never paid: no plan was ever written on the account (a pass, granted or
// bought, always leaves plan_label or premium_until behind).
export const hasNeverPaid = (appMeta = {}) => appMeta.plan !== "Premium" && !appMeta.plan_label && !appMeta.premium_until;

async function referral(req, res, b) {
  const code = String(b.code || "").trim().toUpperCase();
  const visitorId = String(b.visitorId || "").trim().toLowerCase();
  if (!REFERRAL_CODE_RE.test(code) || !VISITOR_RE.test(visitorId)) return res.status(200).json({ ok: false });

  let user = null;
  if (b.action === "signup") {
    user = await requireUser(req).catch(() => null);
    if (!user) return res.status(200).json({ ok: false });
  } else {
    await enforceRateLimit(req, { name: "partner-visit", limit: 30, windowSeconds: 3600 });
  }

  const { data: p } = await admin.from("partners").select("id, user_id, discount_pct").eq("code", code).eq("status", "active").maybeSingle();
  if (!p) return res.status(200).json({ ok: false });

  if (b.action === "signup") {
    const recent = isRecentAccount(user.created_at);
    if (!recent && !hasNeverPaid(user.app_metadata)) return res.status(200).json({ ok: false });
    const ok = await attachBuyer(admin, p, user.id, recent ? "link" : "existing");
    return res.status(200).json({ ok });
  }
  const { error } = await admin.from("partner_referrals").insert({ partner_id: p.id, kind: "visit", visitor_id: visitorId });
  // 23505: this browser was already counted for this partner.
  if (error && error.code !== "23505") console.warn("partner referral:", error.message);
  return res.status(200).json({ ok: !error, discount: !!p.discount_pct });
}

// POST { action: "invite", email } — an active partner creates an account for
// a student (« Inviter des élèves » in the partner space). The account is a
// normal auth user, created UNCONFIRMED with a one-time invitation link that
// we email ourselves (inviteEmail): the student confirms the address by
// choosing a password on /nouveau-mot-de-passe, then completes the usual
// profile popup (profile_pending). user_metadata.invited_code makes the
// partner's code apply at checkout (src/utils/referral.js).
//
// An address that already has an account is refused with a clear message —
// never a second account, never an email to someone who did not ask — except
// a student THIS partner invited who has not activated yet: they get a fresh
// link (a recovery link, since the account now exists).
export const INVITES_PER_DAY = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const alreadyRegistered = (error) => /already.*registered|already exists|email_exists/i.test(`${error?.code || ""} ${error?.message || ""}`);

async function invite(req, res) {
  const user = await requireUser(req);
  const { data: p } = await admin.from("partners").select("id, user_id, name, code, discount_pct, status").eq("user_id", user.id).maybeSingle();
  if (!p) return res.status(403).json({ error: "Réservé aux partenaires." });
  if (p.status !== "active") return res.status(403).json({ error: "Votre partenariat est en pause." });
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: "Adresse email invalide." });
  if (email === String(user.email || "").toLowerCase()) return res.status(400).json({ error: "C'est votre propre adresse." });
  // Checked before anything is created: an account nobody is told about is worse than none.
  if (!mailConfigured()) return res.status(503).json({ error: "L'envoi d'emails n'est pas configuré." });
  await enforceRateLimit(req, { name: "partner-invite", limit: INVITES_PER_DAY, windowSeconds: 86400, userId: user.id });

  const { data: existing } = await admin.from("partner_invites").select("id, user_id, sent_count").eq("partner_id", p.id).eq("email", email).maybeSingle();

  let link;
  let userId = null;
  let resent = false;
  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    // invited_code pre-applies the partner's code at checkout — only when it gives a discount.
    options: { data: { profile_pending: true, invited_by_partner: p.id, ...(p.code && p.discount_pct ? { invited_code: p.code } : {}) } },
  });
  if (!error) {
    // For an address still waiting, Supabase issues a fresh link and cancels
    // the old one (checked against the live project): that is our « Renvoyer ».
    link = activationUrl(data.properties.hashed_token, "invite", linkBase(req.headers.origin));
    userId = data.user?.id || null;
    resent = !!existing;
  } else if (alreadyRegistered(error) && existing?.user_id) {
    // Ours, and still waiting: send a fresh link, unless they activated since.
    const { data: u } = await admin.auth.admin.getUserById(existing.user_id);
    if (u?.user?.email_confirmed_at) return res.status(409).json({ error: "Cet élève a déjà activé son compte." });
    const { data: r, error: rErr } = await admin.auth.admin.generateLink({ type: "recovery", email });
    if (rErr) return res.status(502).json({ error: "L'invitation n'a pas pu être renvoyée." });
    link = activationUrl(r.properties.hashed_token, "recovery", linkBase(req.headers.origin));
    userId = existing.user_id;
    resent = true;
  } else if (alreadyRegistered(error)) {
    return res.status(409).json({ error: "Cette adresse a déjà un compte TCF Passerelle. Partagez-lui plutôt votre lien de parrainage." });
  } else {
    console.warn("partner invite:", error.message);
    return res.status(502).json({ error: "Le compte n'a pas pu être créé. Réessayez dans un instant." });
  }

  // Who invited whom (missing table = the invitation still goes out).
  const now = new Date().toISOString();
  if (existing) {
    await admin.from("partner_invites").update({ user_id: userId, last_sent_at: now, sent_count: (existing.sent_count || 1) + 1 }).eq("id", existing.id);
  } else {
    const { error: iErr } = await admin.from("partner_invites").insert({ partner_id: p.id, email, user_id: userId });
    if (iErr) console.warn("partner invite row:", iErr.message);
    // The student is the partner's for good (one partner per account): every
    // purchase they make earns the partner their commission.
    if (userId) await attachBuyer(admin, p, userId, "invite");
  }

  try {
    const { subject, html } = inviteEmail({ partner: p, email, link });
    await sendMail({ to: email, subject, html });
  } catch (err) {
    console.warn("partner invite email:", err.message);
    return res.status(502).json({ error: "Le compte est créé, mais l'email n'est pas parti. Utilisez « Renvoyer »." });
  }
  return res.status(200).json({ ok: true, resent });
}

export default async function partner(req, res) {
  if (req.method === "POST" && req.body?.action === "invite") {
    try {
      return await invite(req, res);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message || "Invitation impossible." });
    }
  }
  if (req.method === "POST" && ["visit", "signup"].includes(req.body?.action)) {
    try {
      return await referral(req, res, req.body);
    } catch {
      return res.status(200).json({ ok: false }); // rate limit included: silent by design
    }
  }
  if (req.method === "GET") {
    try {
      return await space(req, res);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message || "Espace indisponible." });
    }
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    let user = null;
    if (req.headers.authorization) user = await requireUser(req).catch(() => null);
    const b = req.body || {};
    if (clip(b.website, 200)) return res.status(200).json({ ok: true }); // honeypot
    await enforceRateLimit(req, { name: "partner", limit: 3, windowSeconds: 3600, userId: user?.id });

    const { row, waLink, error } = cleanApplication(b);
    if (error) return res.status(400).json({ error });
    if (row.desired_code && await codeTaken(row.desired_code)) {
      return res.status(409).json({ error: "Ce code est déjà pris. Choisissez-en un autre." });
    }
    row.user_id = user?.id || null;

    let { error: rowError } = await admin.from("partner_applications").insert(row);
    // The terms columns arrive with 20261203_partner_terms.sql: until then,
    // keep the application rather than lose it (the email still carries it).
    if (rowError && /terms_(version|accepted_at)/.test(rowError.message || "")) {
      const { terms_version: _v, terms_accepted_at: _a, ...rest } = row; // eslint-disable-line no-unused-vars
      ({ error: rowError } = await admin.from("partner_applications").insert(rest));
    }
    if (rowError?.code === "23505") return res.status(409).json({ error: "Ce code est déjà pris. Choisissez-en un autre." });
    if (rowError) console.warn("partner: partner_applications:", rowError.message);

    let emailed = false;
    if (mailConfigured() && TEAM_ADDRESS) {
      const title = `Demande de partenariat — ${KIND_LABELS[row.kind]}`;
      const rows = applicationLines(row).map(([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#64748b;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0;color:#0f172a;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`).join("");
      const wa = waLink
        ? `<p style="margin:20px 0"><a href="${waLink}" style="display:inline-block;background:#25D366;color:#fff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px">Écrire sur WhatsApp</a></p>`
        : "";
      const html = `<div style="font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a;max-width:560px">
<p style="margin:0 0 4px;font-size:18px;font-weight:700">${escapeHtml(title)}</p>
<p style="margin:0 0 16px;color:#475569">${escapeHtml(row.name)} · ${escapeHtml(row.email)}</p>
${row.message ? `<p style="margin:0 0 16px;white-space:pre-wrap;border-left:3px solid #2E6BE6;padding-left:12px">${escapeHtml(row.message)}</p>` : ""}
${wa}
<table style="border-collapse:collapse;font-size:14px">${rows}</table>
<p style="margin:20px 0 0;color:#64748b;font-size:13px">Répondre à ce courriel écrit directement au demandeur. La demande est aussi dans Administration → Partenaires.</p>
</div>`;
      try {
        await sendMail({ to: TEAM_ADDRESS, replyTo: `"${row.name.replace(/"/g, "")}" <${row.email}>`, subject: `${title} — ${row.organisation || row.name}`, html });
        emailed = true;
      } catch (err) {
        console.warn("partner: email:", err.message);
      }
    }

    if (rowError && !emailed) return res.status(503).json({ error: "L'envoi a échoué. Réessayez dans un instant." });

    // « Nous avons bien reçu votre demande » to the applicant. Best effort: the
    // page already told them it worked.
    if (mailConfigured()) {
      try {
        const { subject, html } = receivedEmail(row);
        await sendMail({ to: row.email, subject, html });
      } catch (err) {
        console.warn("partner: confirmation email:", err.message);
      }
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || "L'envoi a échoué." });
  }
}
