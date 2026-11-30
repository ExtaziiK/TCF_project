import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LogOut, UserX } from "lucide-react";
import { AppContext } from "@/context/AppContext";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { useToggleSet } from "@/hooks/useToggleSet";
import { useCustomListening } from "@/hooks/useCustomListening";
import { useContentProtection } from "@/hooks/useContentProtection";
import { getSession, mapSupabaseUser, onAuthStateChange, refreshSession, signOut as authSignOut, claimDeviceSession, checkDeviceSession, consumeOAuthPending, peekOAuthPending, isNewlyCreatedUser, touchLastSeen, markPremiumPending, clearPremiumPending, isPremiumPending, requestAccountDeletion, cancelAccountDeletion } from "@/services/authService";
import { hasStoredSession, hasAuthRedirect } from "@/services/supabaseClient";
import { confirmCheckout, trackPurchase } from "@/services/stripeService";
import { reportConnectionCountry } from "@/utils/geo";
import { stashPendingGiftCode } from "@/services/giftLinkService";
import { useDzActivation } from "@/hooks/useDzActivation";
import { useGiftRedemption } from "@/hooks/useGiftRedemption";
import { useProfiles } from "@/hooks/useProfiles";
import { usePlanSync } from "@/hooks/usePlanSync";
import { useWelcomeEmail } from "@/hooks/useWelcomeEmail";
import { syncSiteContent } from "@/services/questionsService";
import { deriveRole, isStaff, ROLES } from "@/auth/rbac";
import { getPartnerSpace } from "@/services/partnerService";
import { loadLang, saveLang, translate, loadEnglish, englishReady } from "@/i18n";
import { loadDark, saveDark } from "@/constants/theme";
import { routeFromPath, pathForRoute, applyRouteMeta, injectStructuredData } from "@/constants/seo";
import { TOUR_STEPS } from "@/constants/tour";
import { reportReferralSignup, rememberInvitedCode } from "@/utils/referral";

// Why this device was signed out, in the user's words. "revoked" is an admin
// disconnect from the Users panel; anything else is the device-limit eviction
// (a newer login took the slot) — see authService.checkDeviceSession.
const deviceSessionNotice = (reason) =>
  reason === "revoked"
    ? "Vous avez été déconnecté par un administrateur."
    : "Vous avez été déconnecté : votre compte a été utilisé sur un autre appareil.";

// Which side a partner is on (see partnerMode below), per tab.
const WORKSPACE_KEY = "passerelle.workspace";

export function AppProvider({ children }) {
  const [dark, setDark] = useState(loadDark);
  const [lang, setLang] = useState(loadLang);
  // The route is derived from (and mirrored back to) the URL path, so every
  // page has a real, crawlable, shareable address — see src/constants/seo.js.
  const [route, setRoute] = useState(() => routeFromPath(window.location.pathname));
  const [user, setUser] = useState(null);
  // A browser with no saved session, and no sign-in or password-reset redirect
  // to resolve, is a visitor: that is known on the first frame, so pages render
  // at once instead of waiting for supabase-js to download only to confirm it.
  // That wait was the bulk of PageSpeed's LCP render delay. getSession() still
  // runs below and corrects the state if a session turns up after all.
  const [authReady, setAuthReady] = useState(() => !hasStoredSession() && !peekOAuthPending() && !hasAuthRedirect());
  // True while a freshly-registered Google user must finish creating their
  // account (choose username + country) before entering the app.
  const [pendingOnboarding, setPendingOnboarding] = useState(false);
  // True from the first render of an OAuth return until the session is resolved,
  // so the app shows a "signing in…" splash instead of flashing signed-in UI
  // (e.g. the dashboard) while the device-claim network call runs.
  const [resolvingOAuth, setResolvingOAuth] = useState(peekOAuthPending);
  const [bookmarks, toggleBookmark] = useToggleSet([]);
  const [favs, toggleFav] = useToggleSet([]);
  // When set, a short "you're about to be signed out" popup is shown before the
  // device is actually logged out (admin disconnect / subscription approval),
  // so the user isn't kicked abruptly. The ref guards against re-triggering it
  // on the next heartbeat/focus tick while the popup is already counting down.
  const [forcedLogout, setForcedLogout] = useState(false);
  // Staff previewing the site as a signed-out visitor. Deliberately not
  // persisted: a preview you can forget you left on is a support ticket about
  // the admin link having vanished.
  const [visitorPreview, setVisitorPreview] = useState(false);
  // True while the log-in / sign-up form is on screen — on its own page, or
  // standing in for a members-only page after a sign-out. AuthPage sets it;
  // AppShell then hides the navbar and the announcement bar.
  const [authScreen, setAuthScreen] = useState(false);
  // The first-login guided tour (TourOverlay.jsx): null while inactive, else
  // an index into TOUR_STEPS. Started once, right after a brand-new account's
  // very first sign-in — see startTour() below and its call sites in
  // AuthPage.jsx / completeOnboarding.
  const [tourStep, setTourStep] = useState(null);
  const forcingOut = useRef(false);
  // True while a sign-out the user asked for is still finishing server-side:
  // the app already shows them signed out, so a session event arriving in
  // that window (a token refresh) must not put them back (see signOut).
  const signingOut = useRef(false);
  // { scheduledFor, emailed } while the "account deactivated" popup is showing (right after a self-service deletion request).
  const [deletionNotice, setDeletionNotice] = useState(null);

  const { toast, notify } = useToast();
  const { customListen, addListeningQuestions, removeListeningQuestion, clearListeningQuestions } = useCustomListening(notify);
  useContentProtection(notify); // view-source / dev-tools deterrent; copying is allowed — see the hook
  const c = useTheme(dark);

  useEffect(() => {
    getSession().then(async (session) => {
      // Consumed unconditionally so an abandoned OAuth flow can't leave the flag
      // set and act on a later reload.
      const oauth = consumeOAuthPending();
      const mapped = mapSupabaseUser(session);
      try {
        if (mapped) {
          if (oauth.pending) {
            // A Google sign-in from either the login or the register button —
            // claim this device, then, if the identity is brand new, hold it in
            // onboarding to finish creating the account (username + country).
            const isNew = isNewlyCreatedUser(session.user);
            const claim = await claimDeviceSession(mapped.id);
            // Only a DB still on the 20260724 reject policy gets here; the
            // evict-oldest version always grants the claim (see authService).
            if (claim.limitReached) {
              await authSignOut();
              setUser(null);
              setAuthReady(true);
              notify("Limite d'appareils atteinte pour votre forfait. Déconnectez-vous sur un autre de vos appareils, puis réessayez.");
              return;
            }
            setUser(mapped);
            // A brand-new Google registration must finish creating the account.
            if (isNew) setPendingOnboarding(true);
            setAuthReady(true);
            return;
          } else {
            // Either this device's slot is gone — evicted by a newer login while
            // it was away, or signed out elsewhere — or an admin disconnected
            // the account.
            const check = await checkDeviceSession(mapped.id);
            if (!check.ok) {
              // An admin disconnect / subscription approval (reason "revoked")
              // gets the grace popup, then signs out; a device-limit eviction
              // signs out immediately with a toast.
              if (check.reason === "revoked") {
                setUser(mapped);
                setAuthReady(true);
                triggerForcedLogout();
                return;
              }
              await authSignOut();
              setUser(null);
              setAuthReady(true);
              notify(deviceSessionNotice(check.reason));
              return;
            }
          }
        }
        // A purchase whose JWT never caught up (slow webhook, closed tab, a
        // refresh that collided). Premium lives in app_metadata, so the cached
        // token keeps saying "Basic" through any number of reloads — only
        // a remint shows it. One attempt per load, and the flag clears itself
        // once Premium lands or after six hours.
        if (mapped && mapped.plan !== "Premium" && isPremiumPending()) {
          const { session: fresh } = await refreshSession();
          const remapped = mapSupabaseUser(fresh);
          if (remapped?.plan === "Premium") {
            clearPremiumPending();
            setUser(remapped);
            setAuthReady(true);
            notify("Votre accès Premium est actif.");
            return;
          }
        }
        setUser(mapped);
        setAuthReady(true);
      } finally {
        // Always drop the OAuth splash once the session is resolved, on every
        // path (including the early returns above).
        setResolvingOAuth(false);
      }
    }).catch(() => {
      // getSession itself failed — don't strand the user on the splash.
      setResolvingOAuth(false);
      setAuthReady(true);
    });
    const subscription = onAuthStateChange((session) => {
      if (signingOut.current && session) return;
      setUser(mapSupabaseUser(session));
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Device-session heartbeat: while signed in, re-check periodically and
  // whenever the tab regains focus that this device still holds one of the
  // account's slots; sign out with a notice once it doesn't. This is how an
  // EVICTED device (a newer login pushed out the oldest one — see the 20260726
  // migration) finds out: within a tick, or instantly when the tab is focused.
  // It is also how an admin DISCONNECT (20260727) reaches the device.
  // No immediate check on mount — the just-completed login's claim may still be
  // in flight, and reloads are already validated by the effect above.
  useEffect(() => {
    if (!user?.id) return;
    const uid = user.id;
    let cancelled = false;
    // Presence ping: mark this account "seen now" so the admin Users view can
    // show live connections. Immediately, then on every heartbeat tick while the
    // tab is visible (a hidden/closed tab stops pinging and drops off "online").
    touchLastSeen();
    // Connection country, once per tab (Administration › Utilisateurs).
    reportConnectionCountry(uid);
    const check = async () => {
      if (document.hidden) return;
      touchLastSeen();
      const check = await checkDeviceSession(uid);
      if (check.ok) return;
      if (cancelled) return;
      // Admin disconnect / approval: warn with the grace popup, then sign out.
      if (check.reason === "revoked") { triggerForcedLogout(); return; }
      await authSignOut();
      setUser(null);
      notify(deviceSessionNotice(check.reason));
    };
    const interval = setInterval(check, 45000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Signing back in during the 7-day grace period cancels a pending deletion —
  // any sign-in method, since this keys off the session rather than the login
  // form. The flag rides in app_metadata, so the token is reminted afterwards
  // to drop it. The daily cron also cancels on last_sign_in_at, should this
  // call fail.
  const reactivating = useRef(false);
  useEffect(() => {
    if (!user?.deletionScheduledFor || reactivating.current) return;
    reactivating.current = true;
    cancelAccountDeletion().then(async (r) => {
      if (r.ok) {
        const { session } = await refreshSession();
        if (session) setUser(mapSupabaseUser(session));
        notify("Bon retour ! La suppression de votre compte a été annulée.");
      }
    }).finally(() => { reactivating.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.deletionScheduledFor]);

  // A shareable "?gift=CODE" link (Admin → Tarifs → Liens cadeaux) is stashed
  // for redemption the moment there's an account to grant it to — a fresh
  // visitor has none yet, so this can't be validated or redeemed here, only
  // remembered. Read once on load and scrubbed from the URL immediately,
  // like the Stripe "?checkout=" flag below; declared BEFORE useGiftRedemption
  // so a visitor who is already signed in when the link opens gets it stashed
  // in time for that hook's very first check, in the same commit.
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("gift");
    if (!code) return;
    url.searchParams.delete("gift");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    stashPendingGiftCode(code.trim().toUpperCase());
  }, []);

  // Turns a stashed gift code into an actual grant as soon as `user` is set —
  // right after registering, right after logging in, or immediately above if
  // a session was already open. See the hook for the one-attempt-per-code rule.
  useGiftRedemption({ user, setUser, notify });

  // A DZD pass is granted by an admin, not by a redirect the buyer comes back
  // through, so nothing tells their browser. This watches their own request and
  // remints the token once it is approved — see the hook for why the JWT is the
  // whole problem. Costs nothing for accounts that are already Premium.
  useDzActivation({ user, setUser, notify });

  // The safety net under every other way a plan can change - an admin
  // extending or revoking access, above all - since none of those pass through
  // a checkout the browser is watching.
  usePlanSync({ user, setUser });

  // The welcome email, once, as a brand-new account first signs in.
  useWelcomeEmail(user);

  // Profiles inside one account (Première classe 2, VIP 4). An account with a
  // single unlocked profile never sees the chooser, so plans without profiles
  // are unaffected — see the hook.
  const profileState = useProfiles(user);

  // Pull admin-authored questions (QMS) into the bank and workshop pages.
  useEffect(() => { syncSiteContent(); }, []);

  // Came through a partner's referral link, then signed in: credit the signup
  // to that partner (once; the server only counts new accounts).
  useEffect(() => { if (user?.id) reportReferralSignup(user); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // An account a partner created carries the partner's code: apply it at checkout.
  useEffect(() => { if (user?.invitedCode) rememberInvitedCode(user.invitedCode); }, [user?.invitedCode]);

  // UI language (fr = source, en = dictionary lookup). Persisted so the
  // choice survives reloads; <html lang> is kept in sync for a11y/SEO.
  // The English dictionary is fetched on first use; this state only exists to
  // re-render the tree once it has arrived (until then translate() returns the
  // French source). main.jsx preloads it when English was the saved choice.
  const [, setEnReady] = useState(englishReady);
  useEffect(() => {
    saveLang(lang);
    document.documentElement.lang = lang;
    if (lang === "en" && !englishReady()) loadEnglish().then(() => setEnReady(true), () => {});
  }, [lang]);
  const t = (text) => translate(lang, text);

  // Dark mode is persisted the same way, so a reload doesn't snap back to light.
  useEffect(() => { saveDark(dark); }, [dark]);

  // Seed the initial history entry with its canonical path (normalizing e.g.
  // a trailing slash; the query string and hash are preserved — Supabase's
  // OAuth return and the Stripe ?checkout flag both ride on them), and restore
  // the route whenever the user navigates the history. An unknown path resolves
  // to the 404 route, whose pathForRoute() is null — the requested URL is then
  // left untouched, so the visitor keeps seeing the address that failed.
  useEffect(() => {
    const path = pathForRoute(route);
    window.history.replaceState({ route }, "", path === null ? null : path + window.location.search + window.location.hash);
    const onPop = (e) => {
      setRoute(e.state?.route || routeFromPath(window.location.pathname));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the document head (title, description, canonical, robots, OG tags)
  // in sync with the current page; the structured data is injected once.
  useEffect(() => {
    injectStructuredData();
    applyRouteMeta(route);
    // Every page opens at the top — including the first paint, which nav()
    // never sees (the initial route comes from useState), and route changes
    // made with setRoute directly rather than through nav(). nav() and the
    // popstate handler still scroll too; this is the backstop that catches the
    // paths they miss.
    window.scrollTo({ top: 0 });
  }, [route]);

  // Where the thank-you page (/merci) stands after a Stripe payment:
  // "activating" while the pass is being granted, then "active", "pending"
  // (Stripe has not settled an asynchronous payment) or "delayed" (confirmation
  // failed; the webhook will finish it). null when no payment came back on this
  // load — the page then reads the account as it is.
  const [checkoutStatus, setCheckoutStatus] = useState(null);

  // Stripe Checkout redirects back to "/merci?session_id=…" on success and to
  // "/?checkout=cancelled" on cancel. "/?checkout=success" is the older success
  // URL, still honoured for sessions opened before the switch. The parameters
  // are read once on load, then stripped so a refresh or a shared link never
  // replays them.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout");
    // Read before the URL is rewritten below — Stripe substitutes it into
    // success_url, and it is what lets the server confirm the purchase without
    // waiting for the webhook.
    const sessionId = params.get("session_id");
    const returned = checkout === "success" || (routeFromPath(window.location.pathname) === "merci" && !!sessionId);
    if (checkout === "cancelled") {
      window.history.replaceState({ route: "home" }, "", pathForRoute("home"));
      return notify("Paiement annulé.");
    }
    if (!returned) return;

    window.history.replaceState({ route: "merci" }, "", pathForRoute("merci"));
    setRoute("merci");
    setCheckoutStatus("activating");
    // Survives this page: if the webhook is slow, or a refresh collides, the
    // next load finishes the activation instead of the user being told to sign
    // out and back in.
    markPremiumPending();

    // Grant the pass now instead of waiting for Stripe's webhook to race this
    // redirect. Stripe puts the session id in the success URL; the server
    // verifies it belongs to this user, applies the same idempotent patch the
    // webhook would, and answers definitively — so one round trip replaces the
    // old poll-and-hope loop that had buyers reaching for refresh.
    let stop = false;
    (async () => {
      const granted = await confirmCheckout(sessionId);
      if (stop) return;

      // One refresh either way: Premium lives in app_metadata, which is baked
      // into the access token, so the grant is invisible until the JWT is
      // reminted.
      const { session } = await refreshSession();
      const mapped = mapSupabaseUser(session);
      if (stop) return;
      if (mapped) setUser(mapped);
      if (granted.ok) trackPurchase(sessionId, granted);
      if (mapped?.plan === "Premium") { clearPremiumPending(); setCheckoutStatus("active"); return; }

      // Not granted yet. `pending` means Stripe has not settled an asynchronous
      // payment; anything else means confirmation failed and the webhook is now
      // the fallback. Either way the flag survives, so the next load retries.
      setCheckoutStatus(granted.pending ? "pending" : "delayed");
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Each route change pushes a browser history entry with the route's real
  // URL path, so pages are deep-linkable/crawlable and the in-app "Retour"
  // affordance shares one history with the browser's back/forward buttons
  // (vercel.json rewrites every path to index.html so a direct hit works).
  // `replace: true` swaps the current history entry instead of pushing a new
  // one — used after login/registration so Back doesn't return to the auth
  // page (which the user has already left by signing in).
  // `scroll: false` keeps the scroll position — for a route change that is
  // really an in-page tab switch (the Pratique hub's tools).
  const nav = (r, { replace = false, scroll = true } = {}) => {
    // The preview is a state of the accueil, so leaving it ends the preview.
    // Safe against the logo's own click: RouteLink runs nav() before its
    // onNavigate, and that navigation is to "home".
    if (r !== "home") setVisitorPreview(false);
    if (r !== route) window.history[replace ? "replaceState" : "pushState"]({ route: r }, "", pathForRoute(r));
    setRoute(r);
    if (scroll) window.scrollTo({ top: 0 });
  };
  const back = () => window.history.back();

  // Signing out lands on the landing page at once. The app drops the user
  // FIRST, then lets the server-side sign-out (freeing this device's slot,
  // ending the Supabase session) finish in the background. Waiting for it
  // first made the click take a detour: the menu sent the still-signed-in
  // user "home", the home page bounced them to the dashboard, and only a
  // second later did the sign-out land them on the landing page.
  const signOut = async () => {
    signingOut.current = true;
    // The next sign-in opens on the partner side again (partners only).
    try { sessionStorage.removeItem(WORKSPACE_KEY); } catch { /* private mode */ }
    setWorkspaceState("partner");
    setUser(null);
    setPendingOnboarding(false);
    nav("home", { replace: true });
    try {
      await authSignOut();
    } finally {
      signingOut.current = false;
    }
  };

  // Self-service deletion from the profile page. The server deactivates the
  // account and stamps the admin-disconnect marker so every OTHER device signs
  // out; this one signs out right here. forcingOut is held for the duration so
  // this device's own heartbeat can't catch that marker first and show the
  // unrelated "reconnexion nécessaire" popup over the confirmation.
  const deactivateAccount = async () => {
    forcingOut.current = true;
    try {
      const r = await requestAccountDeletion();
      if (!r.ok) return r;
      await authSignOut();
      setUser(null);
      setPendingOnboarding(false);
      nav("home", { replace: true });
      setDeletionNotice({ scheduledFor: r.scheduledFor, emailed: !!r.emailed });
      return r;
    } finally {
      forcingOut.current = false;
    }
  };

  // Show the grace popup once; the modal signs the device out when its 5s
  // countdown ends (or the user clicks through sooner).
  const triggerForcedLogout = () => {
    if (forcingOut.current) return;
    forcingOut.current = true;
    setForcedLogout(true);
  };
  const finishForcedLogout = async () => {
    await authSignOut();
    setUser(null);
    setPendingOnboarding(false);
    setForcedLogout(false);
    forcingOut.current = false;
  };

  // An account still missing its first name, username, country or terms: a
  // brand-new Google registration (pendingOnboarding, set on the OAuth return),
  // an email one created with only an address and a password
  // (user.profilePending), or any account with no country on file — which is
  // also what keeps a Google registration in the popup after a reload, since
  // pendingOnboarding does not survive one. The popup (Onboarding.jsx) blocks
  // the whole site until it is filled in. Staff accounts are never asked.
  const needsProfile = !!user && !user.admin && !user.owner && !user.moderator
    && (pendingOnboarding || !!user.profilePending || !user.country);

  // The popup is done: the account is complete. Every completion is a brand-new
  // account by construction, so the guided tour starts here (the email path
  // holds it back in AuthPage.jsx until this point).
  const completeOnboarding = async () => {
    // Pick up the saved country / cleared flag at once, rather than waiting on
    // the auth listener, so the popup cannot linger a beat after "Terminer".
    const session = await getSession();
    if (session) setUser(mapSupabaseUser(session));
    setPendingOnboarding(false);
    nav("dashboard", { replace: true });
    startTour();
  };

  // startTour()/nextTourStep()/endTour() are the only surface the rest of the
  // app touches; TourOverlay.jsx owns everything about how a step is shown.
  // Both navigate BEFORE setting the step so TourOverlay's target search
  // never starts on the wrong page — done here rather than as a side effect
  // inside a setTourStep updater, which React may invoke more than once.
  //
  // startTour() navigating to TOUR_STEPS[0]'s own route matters even though
  // every call site already navigates somewhere itself (AuthPage.jsx's
  // landAfterAuth sends a first login to "exams"; DevTourTrigger.jsx doesn't
  // navigate at all) — without this, the tour's first step could open on
  // whatever page happened to be showing, not the one it actually describes.
  const startTour = () => {
    const step = TOUR_STEPS[0];
    if (step.route && step.route !== route) nav(step.route);
    setTourStep(0);
  };
  const endTour = () => setTourStep(null);
  const nextTourStep = () => {
    const next = (tourStep ?? -1) + 1;
    if (next >= TOUR_STEPS.length) { setTourStep(null); return; }
    const step = TOUR_STEPS[next];
    if (step.route && step.route !== route) nav(step.route);
    setTourStep(next);
  };

  // Derived on every render so a premium_until expiry takes effect
  // immediately, without waiting for an auth event.
  const role = deriveRole(user);

  // Partners (app_metadata.partner_id) have two sides: their partner space and,
  // only once they hold Premium, the learner side. They land on the partner
  // space after every sign-in; a Premium partner switches with « Changer de
  // profil », whose chooser then offers « Espace partenaire » beside the
  // learner profiles. Kept per tab (sessionStorage) and reset on sign-out, so a
  // new session always opens on the partner side.
  const learnerAllowed = [ROLES.PREMIUM_USER, ROLES.ADMIN, ROLES.OWNER].includes(role);
  const [workspace, setWorkspaceState] = useState(() => {
    try { return sessionStorage.getItem(WORKSPACE_KEY) || "partner"; } catch { return "partner"; }
  });
  const setWorkspace = (w) => {
    setWorkspaceState(w);
    try { sessionStorage.setItem(WORKSPACE_KEY, w); } catch { /* private mode */ }
  };
  const partnerMode = !!user?.partnerId && (!learnerAllowed || workspace !== "learner");
  const [choosingWorkspace, setChoosingWorkspace] = useState(false);
  const canSwitchWorkspace = !!user?.partnerId && learnerAllowed;
  const pickWorkspace = (w, profile) => {
    if (profile) profileState.selectProfile(profile);
    setWorkspace(w);
    setChoosingWorkspace(false);
    nav(w === "partner" ? "partner-space" : "dashboard", { replace: true });
  };
  // « Changer de profil »: a Premium partner gets the chooser with the partner
  // tile; everyone else the usual profile chooser.
  const switchProfile = () => (canSwitchWorkspace ? setChoosingWorkspace(true) : profileState.switchProfile());

  // A partner who never opened their space yet: link the account at sign-in
  // (the server matches its verified email), once per tab, so the first login
  // after acceptance already lands on the partner side. Staff are skipped.
  useEffect(() => {
    if (!user?.id || user.partnerId || user.admin || user.owner) return;
    const key = `passerelle.partnerCheck:${user.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch { return; }
    getPartnerSpace().then(async (r) => {
      if (!r.ok || !r.partner) return;
      const session = await getSession();
      if (session) setUser(mapSupabaseUser(session));
    });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Aperçu visiteur": staff looking at the public landing page — the one most
  // traffic arrives on, and the one Home hides from anyone signed in.
  //
  // Scoped to what Home renders, and nothing else. An earlier version masked
  // `user` and `role` for the whole tree, which did produce a pixel-accurate
  // visitor view — signed-out nav and all — but a back office that suddenly
  // shows "Connexion" is indistinguishable from having been logged out, and
  // that is alarming in a way no amount of preview chrome fixes. The session
  // now stays visible and signed in; only the page body changes.
  const canPreviewAsVisitor = isStaff(role);
  const previewing = visitorPreview && canPreviewAsVisitor;
  const startVisitorPreview = () => { if (canPreviewAsVisitor) setVisitorPreview(true); };
  const exitVisitorPreview = () => setVisitorPreview(false);

  // Signed in, "/" is not a page of its own: it used to render the dashboard
  // under a second name ("Votre espace"), so one screen sat behind two
  // addresses and the nav offered two doors into the same room. It now sends
  // them to the dashboard's own URL, and Home renders nothing in the meantime.
  //
  // This lives HERE, and after the history-seeding effect above, for a reason
  // worth keeping: child effects run before a parent's, so the same redirect
  // written inside Home fired first and was then overwritten by that effect —
  // which replaceState's the canonical path for the route captured on the
  // FIRST render ("home"). The result was the dashboard rendering while the
  // address bar said "/". Declared here, the seed happens first and this
  // replaces it, which is the order that makes both true.
  //
  // `replace`, so Back leaves the site instead of returning to "/" and being
  // bounced here again. Staff previewing as a visitor are the exception: that
  // mode exists precisely to see the landing page while signed in.
  //
  // A partner on the partner side goes to their space instead, and the learner
  // dashboard sends them there too (it is not theirs until they hold Premium).
  useEffect(() => {
    if (!authReady || !user || previewing) return;
    if (route === "home") nav(partnerMode ? "partner-space" : "dashboard", { replace: true });
    else if (route === "dashboard" && partnerMode) nav("partner-space", { replace: true });
    // nav is redefined every render; the values above are what decide this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, previewing, route, partnerMode]);

  const value = {
    dark, setDark,
    lang, setLang, t,
    route, nav, back,
    checkoutStatus,
    user, setUser, authReady, signOut, deactivateAccount, role,
    partnerMode, learnerAllowed, canSwitchWorkspace, choosingWorkspace, pickWorkspace,
    closeWorkspaceChooser: () => setChoosingWorkspace(false),
    ...profileState,
    switchProfile, // partner-aware (see above); replaces the hook's own
    visitorPreview: previewing, canPreviewAsVisitor, startVisitorPreview, exitVisitorPreview,
    pendingOnboarding, needsProfile, completeOnboarding, authScreen, setAuthScreen,
    resolvingOAuth,
    tourStep, startTour, nextTourStep, endTour,
    c,
    toast, notify,
    bookmarks, toggleBookmark,
    favs, toggleFav,
    customListen, addListeningQuestions, removeListeningQuestion, clearListeningQuestions,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      {forcedLogout && <ForcedLogoutModal onDone={finishForcedLogout} t={t} c={c} />}
      {deletionNotice && <AccountDeactivatedModal {...deletionNotice} onClose={() => setDeletionNotice(null)} t={t} c={c} />}
    </AppContext.Provider>
  );
}

// A short countdown popup shown before a forced sign-out (admin disconnect /
// subscription approval). Auto-signs-out when it reaches 0; the user can click
// through sooner. `onDone` performs the actual sign-out.
const FORCED_LOGOUT_SECS = 15;
function ForcedLogoutModal({ onDone, t, c }) {
  const [left, setLeft] = useState(FORCED_LOGOUT_SECS);
  useEffect(() => {
    const iv = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    const to = setTimeout(onDone, FORCED_LOGOUT_SECS * 1000);
    return () => { clearInterval(iv); clearTimeout(to); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div role="alertdialog" aria-modal="true" aria-live="assertive" className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className={`w-full max-w-sm rounded-3xl border ${c.border} ${c.card} p-7 text-center shadow-2xl rise`}>
        <span className="w-14 h-14 rounded-full bg-blue-600/10 text-blue-600 flex items-center justify-center mx-auto"><LogOut size={26} /></span>
        <h3 className={`mt-4 font-display font-bold text-lg ${c.text}`}>{t("Reconnexion nécessaire")}</h3>
        <p className={`mt-2 text-sm ${c.sub}`}>{t("Votre accès a été mis à jour. Reconnectez-vous pour l'activer.")}</p>
        <p className={`mt-3 text-xs ${c.faint}`}>{t("Déconnexion automatique dans")} {left}s</p>
        <button onClick={onDone} className="mt-5 w-full px-5 py-3 rounded-full grad-brand text-white font-semibold shadow-lg shadow-blue-600/30">{t("Se reconnecter")}</button>
      </div>
    </div>,
    document.body,
  );
}

// Shown once the account has been deactivated from the profile page (the
// device is already signed out underneath it).
function AccountDeactivatedModal({ scheduledFor, emailed, onClose, t, c }) {
  const date = new Date(scheduledFor).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric" });
  return createPortal(
    <div role="alertdialog" aria-modal="true" aria-labelledby="deactivated-title" className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className={`w-full max-w-sm rounded-3xl border ${c.border} ${c.card} p-7 text-center shadow-2xl rise`}>
        <span className="w-14 h-14 rounded-full bg-rose-600/10 text-rose-600 flex items-center justify-center mx-auto"><UserX size={26} /></span>
        <h3 id="deactivated-title" className={`mt-4 font-display font-bold text-lg ${c.text}`}>{t("Compte désactivé")}</h3>
        <p className={`mt-2 text-sm ${c.sub}`}>{t("Votre compte et toutes ses informations sont désactivés. Ils seront définitivement supprimés le")} <strong className={c.text}>{t(date)}</strong>.</p>
        <p className={`mt-3 text-sm ${c.sub}`}>{t("Vous avez changé d'avis ? Reconnectez-vous avant cette date pour annuler la suppression.")}</p>
        {emailed && <p className={`mt-3 text-xs ${c.faint}`}>{t("Un courriel de confirmation vous a été envoyé.")}</p>}
        <button autoFocus onClick={onClose} className="mt-5 w-full px-5 py-3 rounded-full grad-brand text-white font-semibold shadow-lg shadow-blue-600/30">{t("J'ai compris")}</button>
      </div>
    </div>,
    document.body,
  );
}
