import { getSupabase } from "@/services/supabaseClient";

// « Devenir partenaire »: the public form sends through the service-role API
// (api/public/partner — rate limit, email to the team), and the admin reads and
// updates partner_applications client-direct through its admin RLS policies
// (supabase/migrations/20261121_partner_applications.sql).

export const PARTNER_STATUSES = [
  { id: "new", label: "Nouveau" },
  { id: "meeting", label: "Rendez-vous" },
  { id: "accepted", label: "Accepté" },
  { id: "declined", label: "Refusé" },
];

// The visitor's application. Signed in, the account is attached; not needed.
// Returns { ok: true } or { ok: false, error } (error in French, shown as is).
export async function submitPartnerApplication(form) {
  const { data } = await (await getSupabase()).auth.getSession();
  const token = data.session?.access_token;
  try {
    const res = await fetch("/api/public/partner", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(form),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? { ok: true } : { ok: false, error: json.error };
  } catch {
    return { ok: false, error: null };
  }
}

// The signed-in partner's space (api/public/partner, GET): { partner, summary,
// sales, payouts }, or { partner: null } for an account that is not a partner
// (yet). The first call with a matching verified email links the account and
// flags it; the session is then refreshed so the menu shows the space.
// The signed-in account's headers for api/public/partner (session + device),
// with the session itself; null headers when signed out.
async function sessionHeaders() {
  const { data } = await (await getSupabase()).auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { headers: null, session: null };
  const headers = { Authorization: `Bearer ${token}` };
  const { getDeviceSessionId } = await import("@/services/authService");
  const device = getDeviceSessionId();
  if (device) headers["x-device-session"] = device;
  return { headers, session: data.session };
}

// « Inviter des élèves »: creates the account and emails the activation link
// (api/public/partner, POST action "invite"). { ok, resent } or { ok: false, error }.
export async function invitePartnerUser(email) {
  const { headers } = await sessionHeaders();
  if (!headers) return { ok: false, error: "not-authenticated" };
  try {
    const res = await fetch("/api/public/partner", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "invite", email }),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, resent: !!json.resent } : { ok: false, error: json.error || null, status: res.status };
  } catch {
    return { ok: false, error: null };
  }
}

export async function getPartnerSpace() {
  const sb = await getSupabase();
  const { headers, session } = await sessionHeaders();
  if (!headers) return { ok: false, error: "not-authenticated" };
  const data = { session };
  try {
    const res = await fetch("/api/public/partner", { headers });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error };
    // Just linked: the partner flag is in app_metadata, sealed in the token.
    if (json.partner && !data.session.user?.app_metadata?.partner_id) await sb.auth.refreshSession().catch(() => {});
    return { ok: true, ...json };
  } catch {
    return { ok: false, error: null };
  }
}

// A missing table (migration not applied) reads as "unavailable", not as an error.
const missing = (error) => !!error && (error.code === "42P01" || /partner_applications/.test(error.message || ""));

export async function listPartnerApplications() {
  const { data, error } = await (await getSupabase())
    .from("partner_applications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) return { items: [], unavailable: missing(error), error: error.message };
  return { items: data || [] };
}

export async function updatePartnerApplication(id, patch) {
  const { error } = await (await getSupabase()).from("partner_applications").update(patch).eq("id", id);
  return { ok: !error };
}

export async function deletePartnerApplication(id) {
  const { error } = await (await getSupabase()).from("partner_applications").delete().eq("id", id);
  return { ok: !error };
}
