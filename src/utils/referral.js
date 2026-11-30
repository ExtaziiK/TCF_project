import { getPendingPromo, setPendingPromo } from "@/utils/dzCheckout";

// Partner referral links: https://www.tcfpasserelle.com/?ref=CODE (any page).
//
// Opening one:
//   - remembers the partner's code in this browser for REFERRAL_DAYS
//     (localStorage, so it survives closing the tab and coming back days later);
//   - reports the visit once per browser per partner (api/_lib/public/partner.js),
//     whose answer says whether the partner's code gives a discount — only then
//     is it pre-applied at checkout (the Tarifs page's "pending promo"), once
//     per tab, so a visitor who clears the field is not handed it again.
// After signing in, an account with a referral in its browser is reported and,
// if it is new or has never paid, tied to that partner for good: every purchase
// it makes then earns the partner their commission (api/_lib/partners.js),
// whether or not a code is used. Everything here is best effort: blocked
// storage or a failed request never affects the page.

const REF_KEY = "passerelle.referral";
const VISITOR_KEY = "passerelle.visitorId";
const SEEDED_KEY = "passerelle.referralSeeded";
export const REFERRAL_DAYS = 60;
const CODE_RE = /^[A-Z0-9_-]{3,30}$/;

const local = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// The stored referral if still within its window: { code, at } or null.
export function getReferral(now = Date.now()) {
  try {
    const r = JSON.parse(local.get(REF_KEY) || "null");
    if (!r?.code || !CODE_RE.test(r.code) || !(now - r.at <= REFERRAL_DAYS * 86400000)) return null;
    return r;
  } catch { return null; }
}

function visitorId() {
  let id = local.get(VISITOR_KEY);
  if (!id || !/^[a-z0-9-]{8,64}$/.test(id)) {
    id = (window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).toLowerCase();
    local.set(VISITOR_KEY, id);
  }
  return id;
}

const post = (body, headers = {}) =>
  fetch("/api/public/partner", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }).catch(() => {});

// Pre-applies the code for this tab if there is a live referral whose partner
// gives a DISCOUNT (ref.discount, told by the server on the first visit) and
// nothing else is pending (the visitor may have typed their own code). A code
// without a discount is not a Stripe code: pre-filling it would only be
// refused, and would hide the welcome offer meanwhile.
function seedPending() {
  const ref = getReferral();
  let seeded = false;
  try { seeded = sessionStorage.getItem(SEEDED_KEY) === "1"; } catch { /* private mode */ }
  if (ref?.discount && !seeded && !getPendingPromo()) {
    setPendingPromo(ref.code);
    try { sessionStorage.setItem(SEEDED_KEY, "1"); } catch { /* private mode */ }
  }
}

// An account a partner created (user_metadata.invited_code, see
// api/_lib/public/partner.js "invite"): their code works like their link, so
// it is applied at checkout without the student typing it. A link opened
// since then (a fresher referral) is left alone.
export function rememberInvitedCode(code) {
  const clean = String(code || "").trim().toUpperCase();
  if (!CODE_RE.test(clean) || getReferral()) return;
  // invited_code is only set for a partner whose code gives a discount.
  local.set(REF_KEY, JSON.stringify({ code: clean, at: Date.now(), discount: true }));
  seedPending();
}

// Reads ?ref= from the address bar (then removes it), and seeds the pending
// promo for this tab. Called once, before the app renders (main.jsx).
export function captureReferral() {
  try {
    const url = new URL(window.location.href);
    const raw = url.searchParams.get("ref");
    if (raw != null) {
      url.searchParams.delete("ref");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      const code = raw.trim().toUpperCase();
      if (CODE_RE.test(code)) {
        // A new link replaces an older one: the latest partner is the one the
        // visitor just chose to follow.
        // Reopening the same link keeps what the server said about its discount.
        const before = getReferral();
        local.set(REF_KEY, JSON.stringify({ code, at: Date.now(), discount: before?.code === code ? !!before.discount : false }));
        try { sessionStorage.removeItem(SEEDED_KEY); } catch { /* private mode */ }
        const seen = `passerelle.referralVisit:${code}`;
        if (!local.get(seen)) {
          local.set(seen, "1");
          post({ action: "visit", code, visitorId: visitorId() })
            .then((res) => res?.json?.())
            .then((json) => {
              if (!json?.discount) return;
              const ref = getReferral();
              if (ref?.code !== code) return;
              local.set(REF_KEY, JSON.stringify({ ...ref, discount: true }));
              seedPending();
            })
            .catch(() => {});
        }
      }
    }
    seedPending();
  } catch { /* never break the page over a referral */ }
}

// Once per account and browser: tells the server this signed-in account came
// through the stored referral. The server only counts accounts created in the
// last few days, and each account for one partner.
export async function reportReferralSignup(user) {
  const ref = getReferral();
  if (!user?.id || !ref) return;
  const done = `passerelle.referralSignup:${user.id}`;
  if (local.get(done)) return;
  local.set(done, "1");
  try {
    const { getSupabase } = await import("@/services/supabaseClient");
    const { data } = await (await getSupabase()).auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    const { getDeviceSessionId } = await import("@/services/authService");
    const device = getDeviceSessionId();
    if (device) headers["x-device-session"] = device;
    await post({ action: "signup", code: ref.code, visitorId: visitorId() }, headers);
  } catch { /* best effort */ }
}
