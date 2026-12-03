import { getSupabase } from "@/services/supabaseClient";
import { getDeviceSessionId } from "@/services/authService";

// Client for the admin dashboard. Two data paths:
// - api/admin/* (service-role serverless routes) for anything that touches
//   auth accounts: platform stats and user management. Fails soft with
//   { unavailable: true } on the local-dev 404 (plain `vite` has no
//   serverless routes) so the dashboard can say so instead of erroring.
// - Supabase directly (admin RLS policies) for contact messages and the
//   audit log — no server hop needed, is_admin() gates the rows.

async function authHeaders() {
  let { data } = await (await getSupabase()).auth.getSession();
  // Proactively refresh a token that's expired or about to (within 60s), so we
  // never send a stale one — the server rejects it as "Invalid or expired
  // session" (e.g. after the tab has been idle a while).
  const exp = data?.session?.expires_at; // unix seconds
  if (data?.session && exp && exp * 1000 - Date.now() < 60_000) {
    const r = await (await getSupabase()).auth.refreshSession();
    if (r.data?.session) data = r.data;
  }
  const headers = { "Content-Type": "application/json" };
  const token = data?.session?.access_token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const deviceSession = getDeviceSessionId();
  if (deviceSession) headers["x-device-session"] = deviceSession;
  return headers;
}

async function adminFetch(path, options = {}) {
  const send = async () => fetch(path, { ...options, headers: await authHeaders() });
  let res;
  try {
    res = await send();
    // A 401 mid-session almost always means the access token just expired.
    // Force a refresh and retry once before surfacing the error.
    if (res.status === 401) {
      await (await getSupabase()).auth.refreshSession().catch(() => {});
      res = await send();
    }
  } catch {
    return { ok: false, error: "Connexion au serveur impossible." };
  }
  if (res.status === 404) return { ok: false, unavailable: true };
  const json = await res.json().catch(() => ({}));
  // status and retryAfterMs travel so a caller that can wait (the model-answer
  // generator, on Groq's per-minute limit) knows for how long.
  if (!res.ok) return { ok: false, error: json.error || `Erreur ${res.status}`, status: res.status, retryAfterMs: json.retryAfterMs || null };
  return { ok: true, data: json };
}

/* ------------------------------ stats & users ----------------------------- */

export function fetchAdminStats() {
  return adminFetch("/api/admin/stats");
}

// Who/what is behind ONE overview counter, for the pop-up opened by clicking
// its card. `key` is one of: users | online | premium | quizzes | exams |
// attempts | messages (see api/_lib/admin/stats.js).
// `range` ({ from, to } ISO strings, either optional) narrows the users list
// to the accounts created in that period.
export function fetchAdminStatDetail(key, range = {}) {
  const params = new URLSearchParams({ detail: key });
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  return adminFetch(`/api/admin/stats?${params}`);
}

// AI (Groq) metering + Supabase consumption for the "Utilisation" tab.
export function fetchAdminUsage() {
  return adminFetch("/api/admin/usage");
}

// Vercel Web Analytics (visitors, page views, top pages/referrers) for the
// "Trafic" tab. Returns { configured: false } when the Vercel token/project
// env vars aren't set, so the tab can show setup instructions instead of an error.
export function fetchAdminVercel() {
  return adminFetch("/api/admin/vercel");
}

export function listAdminUsers({ search = "", page = 1, filter = "all" } = {}) {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (page > 1) params.set("page", String(page));
  if (filter && filter !== "all") params.set("filter", filter);
  const qs = params.toString();
  return adminFetch(`/api/admin/users${qs ? `?${qs}` : ""}`);
}

// action: "set-plan" { plan, months } | "set-role" { role } | "delete"
export function updateAdminUser(payload) {
  return adminFetch("/api/admin/users", { method: "POST", body: JSON.stringify(payload) });
}

// One candidate's history, merged from the tables the platform already writes
// (see api/_lib/admin/activity.js). Read-only, and nothing is tracked for it.
// `summary` comes back on the first page only; pass the returned `nextOffset`
// to append the next slice of the timeline.
export function fetchUserActivity({ userId, offset = 0 }) {
  const params = new URLSearchParams({ userId });
  if (offset) params.set("offset", String(offset));
  return adminFetch(`/api/admin/activity?${params.toString()}`);
}

/* ------------------------------ welcome email ----------------------------- */

// { pending, mailConfigured } — pending = accounts of the last 7 days that
// should have had the welcome email and have not.
export function fetchWelcomeEmailStatus() {
  return adminFetch("/api/admin/welcome-email");
}

// Sends the current draft (saved or not) to the admin's own address.
export function sendWelcomeTest(draft) {
  return adminFetch("/api/admin/welcome-email", { method: "POST", body: JSON.stringify({ action: "test", draft }) });
}

// Same, for one of the other account emails (api/_lib/emailTemplates.js).
export function sendEmailTest(template, draft) {
  return adminFetch("/api/admin/welcome-email", { method: "POST", body: JSON.stringify({ action: "test", template, draft }) });
}

// One batch of the saved email to the pending accounts → { sent, failed, remaining }.
export function sendWelcomeToRecent() {
  return adminFetch("/api/admin/welcome-email", { method: "POST", body: JSON.stringify({ action: "send-recent" }) });
}

/* ------------------------------- -50 % offer ------------------------------ */

// { pending, minDays, mailConfigured } — engaged accounts that never paid and
// have not had the offer yet (decided server-side, api/_lib/offer.js).
export function fetchOfferStatus(template = "offer") {
  return adminFetch(`/api/admin/email-offer?template=${encodeURIComponent(template)}`);
}

// One batch of the saved offer → { sent, failed, remaining }.
export function sendOfferBatch(audience = "active", template = "offer") {
  return adminFetch("/api/admin/email-offer", { method: "POST", body: JSON.stringify({ action: "send", audience, template }) });
}

/* ------------------------------- moderation ------------------------------- */

// The DZD payment-request queue (api/_lib/admin/moderation.js), open to the
// moderator role as well as staff. Pending + approved requests only, with
// `has_receipt` in place of the storage path.
export function listModerationQueue() {
  return adminFetch("/api/admin/moderation");
}

// How many requests are waiting, for the badge on the validateur's nav button.
export function countPendingValidations() {
  return adminFetch("/api/admin/moderation?count=1");
}

// Short-lived signed URL for one request's receipt, asked for by request id.
export function moderationReceiptUrl(requestId) {
  return adminFetch(`/api/admin/moderation?receipt=${encodeURIComponent(requestId)}`);
}

// Grants the plan the request was made for and marks it approved, server-side,
// in that order. The only input is the id: plan, duration and account come
// from the row itself.
export function approveSubscriptionRequest(requestId) {
  return adminFetch("/api/admin/moderation", { method: "POST", body: JSON.stringify({ action: "approve", requestId }) });
}

/* ------------------------------ subjects import --------------------------- */

// Reads the newest month of subjects published on reussir-tcfcanada.com for
// one épreuve and rewords it (server-side, see api/_lib/sujetsSource.js).
// Returns a PROPOSAL — { mode, year, monthNum, month, sourceUrl, data, fresh,
// counts, kept } — that the admin reviews and then publishes with saveMonth().
// It can take a while: two page fetches plus several AI calls.
//
// `known` carries the months we already hold (newest first, a few of them —
// which month the source published last isn't known until the server looks).
// It is what stops a second run in the same month from importing subjects that
// are already there; see the provenance note in api/_lib/sujetsSource.js.
export function generateSujetsFromSource(section, known = []) {
  return adminFetch("/api/admin/sujets", { method: "POST", body: JSON.stringify({ section, known }) });
}

// Advances THE model answer of one Expression écrite (combinaison, tâche) by
// one step — write, fix, proofread, grade or revise — and publishes it on the
// last one if it cleared the bar. The caller sends back the `draft` it got
// until `done`, and waits `retryAfterMs` on a 429. See
// api/_lib/admin/sujetAnswers.js.
export function generateSujetAnswer({ section, year, monthNum, n, tache, t1, t2, t3, draft = null }) {
  return adminFetch("/api/admin/sujet-answers", {
    method: "POST",
    body: JSON.stringify({ section, year, monthNum, n, tache, t1, t2, t3, draft }),
  });
}

/* ------------------------------- promo codes ------------------------------ */

// Pass prices, read from Stripe by lookup key (api/_lib/admin/pricing.js).
export function listPassPrices() {
  return adminFetch("/api/admin/pricing");
}

// Re-prices a pass. A Stripe Price is immutable, so this creates a new one and
// transfers the pass's lookup key onto it — every lookup follows automatically,
// with no deploy. `amount` is in cents.
export function setPassPrice(slug, amount) {
  return adminFetch("/api/admin/pricing", { method: "POST", body: JSON.stringify({ slug, amount }) });
}

export function listPromoCodes() {
  return adminFetch("/api/admin/promo");
}

// { code, percentOff | amountOff, duration, durationInMonths?, maxRedemptions?, expiresAt? }
export function createPromoCode(payload) {
  return adminFetch("/api/admin/promo", { method: "POST", body: JSON.stringify({ action: "create", ...payload }) });
}

export function togglePromoCode(id, active) {
  return adminFetch("/api/admin/promo", { method: "POST", body: JSON.stringify({ action: "toggle", id, active }) });
}

// Irreversible: deletes the code's Stripe coupon, which retires the code for
// good. Use togglePromoCode(id, false) to merely pause one.
export function deletePromoCode(id) {
  return adminFetch("/api/admin/promo", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
}

/* -------------------------------- gift links ------------------------------- */
// Shareable links that grant a chosen plan for free, capped at N accounts —
// see api/_lib/admin/giftLinks.js. Redemption itself is public/self-serve
// (src/services/giftLinkService.js); this is only the admin CRUD.

export function listGiftLinks() {
  return adminFetch("/api/admin/gift-links");
}

// { planSlug, maxRedemptions, code?, note?, expiresAt? }
export function createGiftLink(payload) {
  return adminFetch("/api/admin/gift-links", { method: "POST", body: JSON.stringify({ action: "create", ...payload }) });
}

export function toggleGiftLink(id, active) {
  return adminFetch("/api/admin/gift-links", { method: "POST", body: JSON.stringify({ action: "toggle", id, active }) });
}

// Stops future redemptions; accounts that already redeemed keep their plan.
// Use toggleGiftLink(id, false) instead to merely pause a link.
export function deleteGiftLink(id) {
  return adminFetch("/api/admin/gift-links", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
}

/* ------------------------------ composed email ----------------------------- */

// « Nouveau courriel »: one email to one address typed by hand. action "test"
// → to the admin themself; "send" → to `to` (and `cc`), logged for Messages → Envoyés.
export function sendComposedEmail(action, { to, cc, firstName, subject, body }) {
  return adminFetch("/api/admin/compose-email", { method: "POST", body: JSON.stringify({ action, to, cc, firstName, subject, body }) });
}

// The emails sent from « Nouveau courriel », newest first (admin_audit_log,
// action "send-email"; the text is in `detail`).
export async function listSentEmails(limit = 200) {
  const { data, error } = await (await getSupabase())
    .from("admin_audit_log")
    .select("id, actor_email, target, detail, created_at")
    .eq("action", "send-email")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { ok: false, emails: [] };
  return { ok: true, emails: data };
}

/* ---------------------------- contact messages ---------------------------- */

// Public form submission (Contact page) — RLS allows anyone to insert.
export async function submitContactMessage({ name, email, subject, message, userId }) {
  const { error } = await (await getSupabase()).from("contact_messages").insert({
    user_id: userId || null,
    name: String(name).trim().slice(0, 120),
    email: String(email).trim().slice(0, 200),
    subject: String(subject || "").trim().slice(0, 200) || null,
    message: String(message).trim().slice(0, 4000),
  });
  return { ok: !error, error: error?.message };
}

export async function listContactMessages() {
  const { data, error } = await (await getSupabase())
    .from("contact_messages")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return { ok: false, unavailable: true, messages: [] };
  return { ok: true, messages: data };
}

export async function setMessageStatus(id, status) {
  const { error } = await (await getSupabase()).from("contact_messages").update({ status }).eq("id", id);
  return { ok: !error };
}

export async function deleteMessage(id) {
  const { error } = await (await getSupabase()).from("contact_messages").delete().eq("id", id);
  return { ok: !error };
}

// The replies already sent, for the thread under each message. Read straight
// from Supabase like the messages themselves (is_admin() gates the rows). A
// missing table — the migration not applied yet — reads as "no replies" so the
// inbox keeps working instead of going blank.
export async function listMessageReplies(messageIds = []) {
  if (!messageIds.length) return { ok: true, byMessage: {} };
  const { data, error } = await (await getSupabase())
    .from("contact_replies")
    .select("id, message_id, body, sent_by_email, emailed, created_at, read_at")
    .in("message_id", messageIds)
    .order("created_at", { ascending: true });
  if (error) return { ok: false, unavailable: true, byMessage: {} };
  const byMessage = {};
  for (const r of data) (byMessage[r.message_id] ||= []).push(r);
  return { ok: true, byMessage };
}

// Sends the answer. `alsoEmail` only applies to a member (a visitor with no
// account is always emailed — it is the only way to reach them).
export function sendMessageReply({ messageId, body, alsoEmail }) {
  return adminFetch("/api/admin/reply", { method: "POST", body: JSON.stringify({ messageId, body, alsoEmail }) });
}

// Whether SMTP is configured, so the compose box can offer the email option
// only when it would actually work.
export function fetchReplyMailStatus() {
  return adminFetch("/api/admin/reply");
}

/* -------------------------------- audit log ------------------------------- */

export async function listAuditLog(limit = 100) {
  const { data, error } = await (await getSupabase())
    .from("admin_audit_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { ok: false, unavailable: true, entries: [] };
  return { ok: true, entries: data };
}

/* ------------------------------ stripe revenue ---------------------------- */

// Succeeded Stripe charges, read live from Stripe (api/_lib/admin/stripeRevenue.js).
export function fetchStripeRevenue() {
  return adminFetch("/api/admin/stripe-revenue");
}

/* --------------------------------- partners -------------------------------- */
// The partner programme's admin actions (api/_lib/admin/partners.js): turning
// an accepted application into a partner space, declining one, and recording
// commission payouts. Applications themselves are read in partnerService.

export function listPartners() {
  return adminFetch("/api/admin/partners");
}

// { applicationId, discountPct?, commissionPct?, seats?, accessUntil?, message, sendEmail }
export function activatePartner(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "activate", ...payload }) });
}

// { applicationId, message, sendEmail }
export function declinePartner(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "decline", ...payload }) });
}

// { partnerId, amount, currency, method?, note?, period?, notify? } — notify:false skips the « Versement effectué » email
export function recordPartnerPayout(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "payout", ...payload }) });
}

// { partnerId, commissionPct?, seats?, accessUntil?, status? }
export function updatePartner(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "update", ...payload }) });
}

// « Donner un code »: { partnerId, kind: "creator" | "teacher", code, discountPct? }
export function setPartnerCode(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "set-code", ...payload }) });
}

// « Créer un partenaire »: { kind, name, email, phone?, organisation?, code?, discountPct?, commissions?, seats?, accessUntil?, message, sendEmail }
export function createPartner(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "create", ...payload }) });
}

// « Ajouter une vente »: { partnerId, plan, source, buyerEmail?, buyerName?, amount?, date?, note? }
export function addPartnerSale(payload) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "add-sale", ...payload }) });
}

// Only for sales added by hand.
export function deletePartnerSale(saleId) {
  return adminFetch("/api/admin/partners", { method: "POST", body: JSON.stringify({ action: "delete-sale", saleId }) });
}
