import { getSupabase } from "@/services/supabaseClient";
import { TERMS_VERSION } from "@/constants/legalMeta";
import { recordTermsAcceptance } from "@/services/termsService";

// ── Active device sessions (up to the plan's device limit) ──────────────────
// Each login claims a fresh random id, stored locally and added to
// profiles.active_session_ids (capped server-side at the plan's limit —
// Première classe 2, VIP 4, everyone else 1). A device whose local id is no
// longer in the set was signed out (evicted by a newer login, signed out by the
// user elsewhere, or reset by an admin) and signs itself out here too (see
// AppProvider's validation + heartbeat). The policy is EVICT-OLDEST
// (20260726): a new login always succeeds and pushes out the account's oldest
// device, so the user is never locked out of their own account. Inert until the
// migration adding the column is applied: the read/write below fail open, so
// pre-migration or offline states never wrongly boot a logged-in user.
const DEVICE_SESSION_KEY = "tcf_device_session";
// When this browser claimed its slot. Compared against
// profiles.sessions_revoked_at so an admin "disconnect" (20260727) can end
// sessions that are already running: a revocation stamped after the claim means
// this session was ended on purpose. Stored separately from the id above so a
// browser that claimed under an older build (id only, no timestamp) keeps its
// session — see checkDeviceSession for how that case is treated.
const DEVICE_SESSION_AT_KEY = "tcf_device_session_at";
const OAUTH_PENDING_KEY = "tcf_oauth_pending_at";
// Only reachable against a DB still on the 20260724 reject policy (i.e. the app
// deployed before the evict-oldest migration was applied). Kept so that window
// degrades to the old, understandable refusal instead of a silent no-op.
export const DEVICE_LIMIT_MSG = "Limite d'appareils atteinte pour votre forfait. Déconnectez-vous sur un autre de vos appareils, puis réessayez.";

export function getDeviceSessionId() {
  try { return localStorage.getItem(DEVICE_SESSION_KEY) || null; } catch { return null; }
}
function getDeviceSessionClaimedAt() {
  try {
    const raw = Number(localStorage.getItem(DEVICE_SESSION_AT_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  } catch { return null; }
}
function setDeviceSessionId(id) {
  try {
    if (id) {
      localStorage.setItem(DEVICE_SESSION_KEY, id);
      localStorage.setItem(DEVICE_SESSION_AT_KEY, String(Date.now()));
    } else {
      localStorage.removeItem(DEVICE_SESSION_KEY);
      localStorage.removeItem(DEVICE_SESSION_AT_KEY);
    }
  } catch { /* storage unavailable */ }
}

// True while a claim is mid-flight, so a concurrent validation check (heartbeat
// / focus) can't read the not-yet-written row and wrongly boot the device that
// is in the middle of logging in.
let claiming = false;

// Claims this browser as one of the account's active sessions via the
// claim_device_session RPC (security definer): the id is generated SERVER-SIDE,
// so a client can never write an arbitrary value — or null — into the set to
// defeat the mechanism (direct column updates are revoked by the 20260714
// migration). The current local id is passed so a re-login on this same browser
// reuses its slot instead of consuming a new one. Returns:
//   { ok: true, sid }        — claimed (id stored locally)
//   { ok: false, limitReached: true } — pre-migration DB still on the reject
//                              policy; the evict-oldest version never raises
//   { ok: false }            — RPC missing / offline: mechanism stays inert
export async function claimDeviceSession(userId, { current } = {}) {
  if (!userId) return { ok: false };
  claiming = true;
  try {
    const { data, error } = await (await getSupabase()).rpc("claim_device_session", { p_current: current ?? getDeviceSessionId() ?? null });
    if (error) {
      if (String(error.message || "").includes("device_limit_reached")) return { ok: false, limitReached: true };
      return { ok: false }; // RPC missing or offline — mechanism stays inert
    }
    if (!data) return { ok: false };
    setDeviceSessionId(data);
    return { ok: true, sid: data };
  } finally {
    claiming = false;
  }
}

// Whether this browser may keep the account's session, and if not, why —
// the caller shows a different notice for each cause:
//   { ok: true }
//   { ok: false, reason: "evicted" } — the slot is gone: a newer login pushed
//         this device out, or it was signed out elsewhere.
//   { ok: false, reason: "revoked" } — an admin disconnected the account from
//         the Users panel (profiles.sessions_revoked_at, 20260727).
// Fails open on any uncertainty (a claim in flight, no local id yet, missing
// column, network error, null in DB) so a legitimate session is never booted by
// a transient condition.
export async function checkDeviceSession(userId) {
  if (claiming) return { ok: true };
  const local = getDeviceSessionId();
  if (!userId || !local) return { ok: true };
  const { data, error } = await (await getSupabase())
    .from("profiles")
    .select("active_session_ids, sessions_revoked_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return { ok: true };

  // Revocation is checked FIRST: the admin action clears active_session_ids as
  // well (so the account's slots are free for an immediate re-login), and an
  // empty set fails open — the marker is the only thing left saying "ended".
  const revokedAt = data.sessions_revoked_at ? Date.parse(data.sessions_revoked_at) : NaN;
  if (Number.isFinite(revokedAt)) {
    const claimedAt = getDeviceSessionClaimedAt();
    // No local claim timestamp means this browser claimed under a build that
    // predates the timestamp (it only stored the id). Treat the revocation as
    // applying: the marker is per-account and only set by a deliberate admin
    // action, so honouring it is the intent — and the next login writes a
    // timestamp, so this only ever happens once per device.
    if (claimedAt == null || revokedAt > claimedAt) return { ok: false, reason: "revoked" };
  }

  const list = data.active_session_ids;
  if (list == null || !Array.isArray(list) || list.length === 0) return { ok: true };
  return list.includes(local) ? { ok: true } : { ok: false, reason: "evicted" };
}

// Marks the current user as "seen right now" (profiles.last_seen_at). Called on
// login and on a timer while the app is open, so the admin Users view can show
// live connections. Goes through a security-definer RPC (clients can't write the
// column directly). Fails open: a missing function (pre-migration) or a network
// blip just means this ping is skipped, never an error the user sees.
//
// The ping also carries the device kind, shown as an icon in the admin Users
// view. Before 20261027_last_seen_device.sql is run the function takes no
// argument and refuses the call, so it is retried bare: presence must never
// stop working because of the icon.
export async function touchLastSeen() {
  try {
    const sb = await getSupabase();
    const { error } = await sb.rpc("touch_last_seen", { p_device: deviceKind() });
    if (error) await sb.rpc("touch_last_seen");
  } catch { /* presence is best-effort */ }
}

// Phones and tablets are "mobile", everything else "desktop". iPadOS reports a
// Mac user agent, so a "Macintosh" with a touch screen is an iPad.
function deviceKind() {
  const ua = navigator.userAgent || "";
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return "mobile";
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "mobile";
  return "desktop";
}

// OAuth logins redirect away before we can act, so we flag the intent (which
// button was clicked — "login" or "register") and read it back on return.
// Timestamped and consumed on the next load so an abandoned sign-in can't linger
// and trigger a spurious claim on a later reload.
export function markOAuthPending(intent = "login") {
  try { localStorage.setItem(OAUTH_PENDING_KEY, JSON.stringify({ at: Date.now(), intent })); } catch { /* ignore */ }
}
export function consumeOAuthPending() {
  try {
    const raw = localStorage.getItem(OAUTH_PENDING_KEY);
    localStorage.removeItem(OAUTH_PENDING_KEY);
    if (!raw) return { pending: false, intent: "login" };
    let obj;
    try { obj = JSON.parse(raw); } catch { obj = { at: Number(raw), intent: "login" }; } // legacy value
    return { pending: !!obj.at && Date.now() - obj.at < 5 * 60 * 1000, intent: obj.intent || "login" };
  } catch { return { pending: false, intent: "login" }; }
}

// Read the OAuth-pending flag WITHOUT clearing it, so the app can show a
// "signing in…" splash from the very first render of an OAuth return (before
// the async session resolves), instead of flashing signed-in UI.
export function peekOAuthPending() {
  try {
    const raw = localStorage.getItem(OAUTH_PENDING_KEY);
    if (!raw) return false;
    let obj;
    try { obj = JSON.parse(raw); } catch { obj = { at: Number(raw) }; }
    return !!obj.at && Date.now() - obj.at < 5 * 60 * 1000;
  } catch { return false; }
}

// True when the Supabase user was created during THIS very sign-in (first-ever
// login): a brand-new account has created_at and last_sign_in_at coinciding,
// while a returning user's last_sign_in_at is far newer than created_at. Used on
// the OAuth return to tell a new Google identity apart from an existing one.
export function isNewlyCreatedUser(authUser) {
  if (!authUser) return false;
  const created = Date.parse(authUser.created_at || "");
  if (!Number.isFinite(created)) return false;
  const lastSignIn = Date.parse(authUser.last_sign_in_at || authUser.created_at || "");
  return !Number.isFinite(lastSignIn) || Math.abs(lastSignIn - created) < 10_000; // 10s
}

// Finishes creating an account — a new Google registration, or an email one
// (which signs up with nothing but an address and a password): sets the first
// name and country (user_metadata), records the terms acceptance, saves the
// chosen username (profiles) and clears `profile_pending`. Called from the
// profile popup (Onboarding.jsx). `source` is the terms_acceptances source:
// "email_signup" or "google_onboarding".
export async function completeProfile({ name, username, country, acceptedTerms, source = "google_onboarding" }) {
  const { data: { user } } = await (await getSupabase()).auth.getUser();
  // `code` lets the popup offer a way back in rather than just the message.
  if (!user) return { error: { code: "session_expired", message: "Session expirée. Reconnectez-vous." } };
  const meta = user.user_metadata || {};
  // The authoritative consent record is the terms_acceptances row below; this
  // metadata copy is kept only so both signup paths look alike in the Supabase
  // dashboard. The account itself can edit user_metadata, which is exactly why
  // it is not what we rely on.
  const consent = acceptedTerms ? { terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() } : {};
  {
    const { error } = await (await getSupabase()).auth.updateUser({
      data: { ...meta, ...(name ? { name: normalizeName(name), display_name: normalizeName(name) } : {}), ...(country ? { country } : {}), ...consent, profile_pending: false },
    });
    if (error) return { error };
  }
  // The email path gets its row from the signup trigger; this one has to write
  // its own, because the account already existed when consent was given. A
  // database without the 20260730 migration is not a reason to refuse the
  // account — the metadata copy above is then all there is, exactly as before.
  if (acceptedTerms) {
    const rec = await recordTermsAcceptance(source);
    if (!rec.ok && !rec.unavailable) {
      return { error: { message: "Impossible d'enregistrer votre acceptation des conditions. Réessayez." } };
    }
  }
  if (username) {
    const clean = String(username).trim().toLowerCase();
    const { error } = await (await getSupabase()).from("profiles").update({ username: clean }).eq("id", user.id);
    if (error?.code === "23505") return { error: { message: "Ce nom d'utilisateur est déjà pris." } };
    if (error) return { error };
  }
  return { error: null };
}

const FIRST_LOGIN_KEY = "tcf_first_login_seen";

function seenFirstLoginIds() {
  try { return new Set(JSON.parse(localStorage.getItem(FIRST_LOGIN_KEY) || "[]")); }
  catch { return new Set(); }
}

// True the first time it's called for a given user id (right after signup's
// auto-login, or on the first manual login if email confirmation was
// required) — every call after that returns false, so only that one very
// first session redirects to the onboarding landing page. Tracked in
// localStorage rather than a profiles column: this is a one-time UX nicety,
// not data that needs to survive a cleared browser or follow the user
// cross-device.
export function consumeFirstLogin(userId) {
  if (!userId) return false;
  const seen = seenFirstLoginIds();
  if (seen.has(userId)) return false;
  seen.add(userId);
  try { localStorage.setItem(FIRST_LOGIN_KEY, JSON.stringify([...seen])); } catch { /* storage unavailable, degrade to always-first */ }
  return true;
}

// Maps a Supabase session to the { name, email, plan, admin } shape the UI expects.
// `admin`/`plan`/`premium_until` read from app_metadata, which users cannot
// self-edit via the client SDK (unlike user_metadata) — set it from the
// Supabase dashboard: Authentication -> Users -> select user -> edit
// "Raw app meta data", e.g.
//   { "role": "admin" }
//   { "plan": "Premium", "premium_until": "2027-01-31" }
export function mapSupabaseUser(session) {
  const authUser = session?.user;
  if (!authUser) return null;
  return {
    id: authUser.id,
    // `display_name` first: it is the name chosen on the site (profile page,
    // sign-up popup). `name` / `full_name` are rewritten from Google on every
    // Google sign-in, which silently undid a renamed profile at the next login.
    name: authUser.user_metadata?.display_name || authUser.user_metadata?.name || authUser.user_metadata?.full_name || authUser.email.split("@")[0],
    email: authUser.email,
    country: authUser.user_metadata?.country || null,
    // An email account created with only an address and a password: first
    // name, username, country and the terms are still to collect (see signUp).
    profilePending: authUser.user_metadata?.profile_pending === true,
    // Set on an account a partner created (« Inviter des élèves »): the code applied at checkout.
    invitedCode: authUser.user_metadata?.invited_code || null,
    plan: authUser.app_metadata?.plan || "Basic",
    planLabel: authUser.app_metadata?.plan_label || null, // tier name (Starter / Pro / …), frozen at checkout — may show a legacy name for an older account
    premiumUntil: authUser.app_metadata?.premium_until || null,
    admin: authUser.app_metadata?.role === "admin",
    owner: authUser.app_metadata?.role === "owner",
    moderator: authUser.app_metadata?.role === "moderator",
    // Set once a partner opens their space (api/_lib/public/partner.js); shows « Espace partenaire ».
    partnerId: authUser.app_metadata?.partner_id || null,
    createdAt: authUser.created_at || null,
    // Set while a self-service deletion is pending (api/_lib/public/account.js).
    // A session carrying it means the user just signed back in — see
    // useAccountReactivation.
    deletionScheduledFor: authUser.app_metadata?.deletion_scheduled_for || null,
  };
}

// Loads the authoritative username (from the profiles table) for the current
// user; the session only carries the desired value, which may have been
// deduped at signup.
export async function getProfile() {
  const { data: { user } } = await (await getSupabase()).auth.getUser();
  if (!user) return null;
  const { data } = await (await getSupabase()).from("profiles").select("username").eq("id", user.id).maybeSingle();
  return { username: data?.username || null, createdAt: user.created_at };
}

// Updates the display name, preserving other metadata. Written to
// `display_name`, which Google sign-in leaves alone (it rewrites `name` and
// `full_name` at every login); `name` is kept in step for older readers.
export async function updateDisplayName(name) {
  const { data: { user } } = await (await getSupabase()).auth.getUser();
  return (await getSupabase()).auth.updateUser({ data: { ...(user?.user_metadata || {}), name: normalizeName(name), display_name: normalizeName(name) } });
}

// Renames the username in the profiles table. Stored lowercased; the unique
// constraint (23505) surfaces as a friendly "already taken" message.
export async function updateUsername(username) {
  const clean = String(username).trim().toLowerCase();
  const { data: { user } } = await (await getSupabase()).auth.getUser();
  if (!user) return { error: { message: "Session expirée. Reconnectez-vous." } };
  // `.select()` so a write the database refused (row-level security) is
  // reported: without it an update that changes no row still "succeeds", and
  // the profile page said "Profil mis à jour" over a username left as it was.
  const { data, error } = await (await getSupabase()).from("profiles").update({ username: clean }).eq("id", user.id).select("username");
  if (error?.code === "23505") return { error: { message: "Ce nom d'utilisateur est déjà pris." } };
  if (!error && !data?.length) return { error: { message: "La modification du nom d'utilisateur a été refusée. Réessayez ou contactez-nous." } };
  return { error };
}

export async function updatePassword(password) {
  return (await getSupabase()).auth.updateUser({ password });
}

// Redeems the token_hash carried by a password-reset link and opens the short
// recovery session that lets updatePassword() run.
//
// The reset email deliberately does NOT link to Supabase's /auth/v1/verify
// endpoint. Recovery tokens are single-use, and mail providers (Gmail above
// all) fetch every link in an incoming message to scan it — that GET redeems
// the token, so the human's click arrives to an already-spent link and gets
// "otp_expired". Linking to this app instead means a scanner only fetches
// static HTML: the token is spent here, in JavaScript, which scanners do not
// run. See docs/email-templates/README.md.
// `type`: "recovery" (password reset, and a resent partner invitation) or
// "invite" (the first link of an account a partner created — see
// api/_lib/public/partner.js); verifying either confirms the address.
export async function verifyRecoveryToken(tokenHash, type = "recovery") {
  if (!tokenHash) return { error: { message: "Lien incomplet." } };
  const { data, error } = await (await getSupabase()).auth.verifyOtp({ token_hash: tokenHash, type: type === "invite" ? "invite" : "recovery" });
  return { session: data?.session || null, error };
}

// The registration form asks for an address and a password only. The rest —
// first name, username, country and the terms — is collected right after the
// account is confirmed, by the profile popup on the dashboard (Onboarding.jsx,
// completeProfile above). `profile_pending` is what keeps that popup coming
// back until it is done, on any device. With no username in the metadata the
// signup trigger derives one from the address (gen_unique_username), and with
// no terms_version it writes no acceptance row: completeProfile records it.
export async function signUp({ email, password }) {
  const { data, error } = await (await getSupabase()).auth.signUp({
    email,
    password,
    options: { data: { profile_pending: true } },
  });
  return { data, error, needsEmailConfirmation: !error && !data.session };
}

// Confirmation is a six-digit CODE the candidate types, not a link they click.
//
// Same reason as verifyRecoveryToken above: confirmation tokens are single-use
// and mail providers fetch every link in a message to scan it, spending the
// token before the human gets there. A code cannot be spent by a scanner. It
// also confirms on the device the candidate is actually using — a link opened
// on their phone would leave the tab they signed up in still unconfirmed.
//
// The "Confirm signup" template must therefore carry {{ .Token }} and NO
// confirmation URL: they are the same token, so a link in the message would let
// a scanner kill the code. See docs/email-templates/confirm-signup.html.
//
// MUST match Supabase → Authentication → Sign In / Providers → Email → "Email
// OTP Length". The API does not expose that setting, so the two are kept in
// step by hand: get it wrong and the boxes cannot hold the code that was sent.
export const CONFIRM_CODE_LENGTH = 8;

export async function verifySignupCode(email, code) {
  const token = String(code || "").replace(/\D/g, "");
  if (token.length !== CONFIRM_CODE_LENGTH) {
    return { session: null, error: { message: `Entrez les ${CONFIRM_CODE_LENGTH} chiffres du code reçu par courriel.` } };
  }

  // The token minted by "Confirm signup" is of type `signup`, but Supabase has
  // also accepted `email` for it across versions. Try the documented one and
  // fall back rather than leave a candidate unable to activate their account
  // over a naming difference. A failed verify does not spend the token.
  let { data, error } = await (await getSupabase()).auth.verifyOtp({ email, token, type: "signup" });
  if (error) {
    const retry = await (await getSupabase()).auth.verifyOtp({ email, token, type: "email" });
    if (!retry.error) ({ data, error } = retry);
  }
  // A mistyped code is the ordinary case here, and Supabase words it in English
  // ("Token has expired or is invalid"). Translated at the source rather than in
  // authErrorMessage, whose other callers redeem links, not codes.
  if (error && (error.code === "otp_expired" || /token has expired|invalid|expired/i.test(error.message || ""))) {
    return { session: null, error: { message: `Code invalide ou expiré. Vérifiez les ${CONFIRM_CODE_LENGTH} chiffres, ou demandez-en un nouveau.` } };
  }
  return { session: data?.session || null, error };
}

// Sends a fresh code. Supabase rate-limits this server-side; the button is also
// held on a cooldown so an impatient candidate does not trip that limit and
// lock themselves out of their own signup.
export async function resendSignupCode(email) {
  const { error } = await (await getSupabase()).auth.resend({ type: "signup", email });
  return { error };
}

// Display name ("Prénom"). Deliberately permissive: the audience writes accents,
// hyphens and apostrophes (Élodie, Jean-Luc, D'Amico), so only the shape is
// enforced — starts with a letter, no digits or punctuation soup, short enough
// to fit the profile header and the avatar initial.
const NAME_RE = /^\p{L}[\p{L}\p{M}'’ .-]{1,39}$/u;
// Collapses inner runs of whitespace so "Jean   Luc" is stored as "Jean Luc".
export const normalizeName = (n) => String(n || "").trim().replace(/\s+/g, " ");
export const isValidName = (n) => NAME_RE.test(normalizeName(n));

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;
export const isValidUsername = (u) => USERNAME_RE.test(String(u || "").trim());

/* ── password policy ─────────────────────────────────────────────────────────
 * One rule, used by all three screens that set a password (signup, Profil ›
 * Sécurité, the reset link). They each carried their own number before — 6, 6
 * and 8 — so a user faced a stricter rule changing a password than creating
 * one. Keeping a single exported constant is what stops that drifting again.
 *
 * The value MATCHES the Supabase project's own minimum on purpose. These checks
 * run in the browser and signUp() is called straight from the client, so the
 * server rule is the one that actually holds; a stricter number here would only
 * describe a policy the backend does not enforce. Raise both together.
 *
 * Length only — no uppercase/digit/symbol requirement. NIST SP 800-63B advises
 * against composition rules: they reliably produce "Passw0rd!" and push people
 * toward reuse. Strength is communicated by the meter instead of mandated.
 */
export const MIN_PASSWORD = 6;

// Not a security control — these are long enough to clear the length rule, so
// they only steer the meter toward "Faible" and a hint. Blocking them outright
// would be a stricter policy than the backend enforces.
const WEAK_PASSWORDS = [
  "password", "motdepasse", "azerty", "qwerty", "123456", "1234567", "12345678", "123456789",
  "abc123", "iloveyou", "admin", "welcome", "bonjour", "soleil", "passerelle", "tcfcanada",
];

// Hard requirement. Returns { ok, error } with a ready-to-show French message.
export function validatePassword(password) {
  const pw = String(password || "");
  if (pw.length < MIN_PASSWORD) return { ok: false, error: `Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.` };
  return { ok: true };
}

// 0–4, for the meter only: it never blocks a submit. Length carries most of the
// weight (it is what actually resists guessing); mixing character classes adds
// one step. A password that is obviously guessable — a common choice, or the
// user's own email/username — is pinned to 1 however long it is.
export function passwordStrength(password, { email, username } = {}) {
  const pw = String(password || "");
  if (!pw) return 0;

  const lower = pw.toLowerCase();
  const local = String(email || "").split("@")[0].toLowerCase();
  const uname = String(username || "").toLowerCase();
  const guessable =
    WEAK_PASSWORDS.some((w) => lower === w || lower.startsWith(w)) ||
    (local.length >= 3 && lower.includes(local)) ||
    (uname.length >= 3 && lower.includes(uname)) ||
    /^(.)\1+$/.test(pw); // "aaaaaa"

  if (pw.length < MIN_PASSWORD) return 0;
  if (guessable) return 1;

  let score = 1;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((re) => re.test(pw)).length;
  if (variety >= 3) score++;
  return Math.min(score, 4);
}

// Why a password scored low, so the meter can say something useful rather than
// just "Faible". Null when there is nothing specific to flag.
export function passwordHint(password, { email, username } = {}) {
  const pw = String(password || "");
  if (pw.length < MIN_PASSWORD) return null; // the length error already says it
  const lower = pw.toLowerCase();
  const local = String(email || "").split("@")[0].toLowerCase();
  const uname = String(username || "").toLowerCase();
  if (WEAK_PASSWORDS.some((w) => lower === w || lower.startsWith(w))) return "Ce mot de passe est trop courant.";
  if ((local.length >= 3 && lower.includes(local)) || (uname.length >= 3 && lower.includes(uname))) {
    return "Évitez de reprendre votre adresse email ou votre nom d'utilisateur.";
  }
  if (pw.length < 10) return "Allongez-le : la longueur protège plus que les caractères spéciaux.";
  return null;
}

// Best-effort availability check for the registration form. Fails open: the
// signup trigger dedupes server-side anyway, so a check outage never blocks.
export async function isUsernameAvailable(username) {
  const { data, error } = await (await getSupabase()).rpc("is_username_available", { candidate: username });
  if (error) return true;
  return !!data;
}

// Sign in with a username OR an email. Goes through api/login (username
// resolution + server-enforced lockout), then installs the returned session.
// Returns a normalized result: { ok, user?, locked?, retryAfter?, remaining?,
// needsConfirmation?, message? }.
export async function signIn({ identifier, password }) {
  let res;
  try {
    res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Send the current device id so re-login on this browser reuses its slot.
      body: JSON.stringify({ identifier, password, deviceSession: getDeviceSessionId() }),
    });
  } catch {
    return { ok: false, message: "Connexion au serveur impossible. Réessayez." };
  }

  // Local dev (plain `vite`) has no serverless routes: fall back to a direct
  // email sign-in so login still works — without username or lockout.
  if (res.status === 404) {
    if (!String(identifier).includes("@")) {
      return { ok: false, message: "En développement local, connectez-vous avec votre adresse email." };
    }
    const { data, error } = await (await getSupabase()).auth.signInWithPassword({ email: identifier, password });
    if (error) return { ok: false, message: error.message };
    const user = mapSupabaseUser(data.session);
    const claim = await claimDeviceSession(user?.id);
    if (claim.limitReached) { await (await getSupabase()).auth.signOut(); return { ok: false, deviceLimitReached: true, message: DEVICE_LIMIT_MSG }; }
    return { ok: true, user };
  }

  const json = await res.json().catch(() => ({}));

  // Authenticated, but every device slot for the plan is already taken.
  if (json.deviceLimitReached) return { ok: false, deviceLimitReached: true, message: DEVICE_LIMIT_MSG };

  if (json.session) {
    const { data, error } = await (await getSupabase()).auth.setSession(json.session);
    if (error) return { ok: false, message: error.message };
    const user = mapSupabaseUser(data.session);
    // api/login already claimed the device session server-side; just store the
    // id it handed back. Fall back to the RPC claim for a pre-migration server.
    if (json.deviceSession) setDeviceSessionId(json.deviceSession);
    else {
      const claim = await claimDeviceSession(user?.id);
      if (claim.limitReached) { await (await getSupabase()).auth.signOut(); return { ok: false, deviceLimitReached: true, message: DEVICE_LIMIT_MSG }; }
    }
    return { ok: true, user };
  }
  if (json.locked) {
    const mins = Math.ceil((json.retryAfter || 600) / 60);
    return { ok: false, locked: true, retryAfter: json.retryAfter, message: `Trop de tentatives. Réessayez dans ${mins} min ou réinitialisez votre mot de passe.` };
  }
  if (json.needsConfirmation) {
    return { ok: false, needsConfirmation: true, message: "Confirmez votre adresse email avant de vous connecter." };
  }
  return {
    ok: false,
    remaining: json.remaining,
    message: json.remaining > 0
      ? `Identifiant ou mot de passe incorrect. ${json.remaining} tentative${json.remaining > 1 ? "s" : ""} restante${json.remaining > 1 ? "s" : ""}.`
      : "Identifiant ou mot de passe incorrect.",
  };
}

export async function signInWithGoogle(intent = "login") {
  markOAuthPending(intent); // read back on return (see AppProvider), since the redirect leaves this page
  return (await getSupabase()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin },
  });
}

export async function signOut() {
  // Free this device's slot server-side (while the JWT is still valid) so the
  // next login takes the empty slot instead of evicting the account's oldest
  // device. Signing out properly is what keeps other devices connected.
  const sid = getDeviceSessionId();
  if (sid) { try { await (await getSupabase()).rpc("release_device_session", { p_sid: sid }); } catch { /* best effort */ } }
  setDeviceSessionId(null); // next login re-claims cleanly
  return (await getSupabase()).auth.signOut();
}

// Self-service account deletion (api/public/account). "delete" deactivates the
// account and schedules its erasure; "reactivate" cancels that. Both return
// the parsed JSON plus `ok`, never throw.
async function accountAction(action, extra = {}) {
  const { data } = await (await getSupabase()).auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: "Session expirée. Reconnectez-vous." };
  const sid = getDeviceSessionId();
  try {
    const res = await fetch("/api/public/account", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(sid ? { "X-Device-Session": sid } : {}),
      },
      body: JSON.stringify({ action, ...extra }),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? { ...json, ok: true } : { ok: false, error: json.error || "La demande a échoué. Réessayez." };
  } catch {
    return { ok: false, error: "Connexion impossible. Vérifiez votre réseau et réessayez." };
  }
}
export const requestAccountDeletion = () => accountAction("delete");

// "Wrong address?" on the confirmation-code screen: removes the account that
// sign-up just created with the mistyped address, so signing up again with the
// right one is not refused for a username the first attempt still holds. No
// session exists yet; the server checks the password instead (see
// handleAbandonSignup in api/_lib/public/account.js). Never throws.
export async function abandonPendingSignup(email, password) {
  try {
    const res = await fetch("/api/public/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "abandon-signup", email, password }),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, removed: !!json.removed };
  } catch {
    return { ok: false, removed: false };
  }
}
export const cancelAccountDeletion = () => accountAction("reactivate");
// Asks the server for the one-time welcome email (see useWelcomeEmail).
export const requestWelcomeEmail = () => accountAction("welcome");
// "Vos résultats du TCF blanc", after the free exam. Fire and forget: the
// server checks the attempt and sends at most once per account.
export const requestMockResultsEmail = (attemptId) => accountAction("mock-results", { attemptId });

// A Supabase auth error turned into something worth showing a user.
//
// supabase-js does not always produce a usable `.message`: when GoTrue answers
// with a body it can't map (the 500 it returns when the project's SMTP server
// refuses the mail is one), the message ends up as the literal "{}" — which is
// what the reset screen was putting on screen instead of an explanation. Junk
// like that is replaced by `fallback`, and the few failures a user can actually
// act on get their own wording.
export function authErrorMessage(error, fallback = "Une erreur est survenue. Réessayez dans un instant.") {
  const raw = typeof error === "string" ? error : error?.message;
  const text = typeof raw === "string" ? raw.trim() : "";
  const code = error?.code || error?.error_code || "";

  // Carries no information — never show it.
  const useless = !text || text === "{}" || text === "[]" || text === "null"
    || text === "undefined" || text === "[object Object]";

  // The mail could not be handed to the SMTP server. Nothing the user can fix,
  // so say so plainly rather than blaming their address.
  if (code === "unexpected_failure" || /error sending/i.test(text)) {
    return "L'envoi du courriel a échoué. Ce n'est pas lié à votre compte — réessayez dans quelques minutes ou contactez-nous.";
  }
  // Supabase throttles repeat sends; the raw text is English and mentions seconds.
  if (/rate limit|only request this after|too many requests/i.test(text) || code === "over_email_send_rate_limit") {
    return "Trop de demandes en peu de temps. Patientez une minute avant de réessayer.";
  }
  return useless ? fallback : text;
}

export async function resetPassword(email) {
  return (await getSupabase()).auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
}

export async function getSession() {
  const { data } = await (await getSupabase()).auth.getSession();
  return data.session;
}

// Forces a new access token from the server, picking up any app_metadata
// change (e.g. plan/role) made server-side since the cached session was
// issued - getSession() alone only returns what's already cached locally.
// A fresh JWT. Premium lives in app_metadata, which is baked into the access
// token, so a purchase is invisible to the browser until the token is reminted
// — reloading the page is not enough, it reuses the cached one.
//
// Supabase ROTATES the refresh token on every call, so calling this in a tight
// loop can fail with "refresh token already used" once a call races another
// (supabase-js auto-refreshes on its own timer, and a second tab refreshes
// too). The error used to be swallowed — `data.session` was read without ever
// checking `error` — so a caller polling for Premium saw null and simply kept
// hammering, which made the collision more likely rather than less. Report it
// instead, and let callers back off.
export async function refreshSession() {
  const { data, error } = await (await getSupabase()).auth.refreshSession();
  if (error) return { session: null, error };
  return { session: data.session, error: null };
}

// A purchase was made and the JWT has not caught up yet. Set on return from
// Checkout and cleared once Premium shows up, so a reload — or the next visit —
// can finish the job instead of the user having to sign out and back in.
const PREMIUM_PENDING_KEY = "tcf_premium_pending";
const PREMIUM_PENDING_MAX_MS = 6 * 60 * 60 * 1000; // stop trying after 6 h

export function markPremiumPending() {
  try { localStorage.setItem(PREMIUM_PENDING_KEY, String(Date.now())); } catch { /* storage unavailable */ }
}
export function clearPremiumPending() {
  try { localStorage.removeItem(PREMIUM_PENDING_KEY); } catch { /* ignore */ }
}
// True only while the flag is set AND recent: a webhook that never arrives must
// not leave every future page load refreshing the token forever.
export function isPremiumPending() {
  try {
    const at = Number(localStorage.getItem(PREMIUM_PENDING_KEY));
    if (!Number.isFinite(at) || at <= 0) return false;
    if (Date.now() - at > PREMIUM_PENDING_MAX_MS) { clearPremiumPending(); return false; }
    return true;
  } catch { return false; }
}

// Returns its handle synchronously, as supabase-js does, although the client
// loads asynchronously: an unsubscribe that arrives first cancels the listener
// before it is ever attached.
export function onAuthStateChange(callback) {
  let subscription = null;
  let cancelled = false;
  getSupabase().then((sb) => {
    if (cancelled) return;
    subscription = sb.auth.onAuthStateChange((_event, session) => callback(session)).data.subscription;
  }, () => {});
  return {
    unsubscribe() {
      cancelled = true;
      subscription?.unsubscribe();
    },
  };
}
