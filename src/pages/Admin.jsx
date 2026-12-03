import { useCallback, useEffect, useRef, useState } from "react";
import {
  LayoutDashboard, Users, FileText, MessageCircle, ScrollText,
  Trash2, Check, XCircle, Shield, Search, Crown, UserCog,
  Mail, Archive, RotateCcw, CloudOff, ExternalLink, Settings2, Gauge,
  Ticket, Plus, Inbox, ListChecks, Trophy, BarChart3, Megaphone, Save, Bold, Italic, Underline, ChevronUp, ChevronDown, ChevronRight,
  Radio, Clock, Globe, Eye, EyeOff, Link2, MapPin, Monitor, RefreshCw, Smartphone, Coins, LogOut, Quote,
  Wallet, Reply, Send, CornerDownRight, Gift, Copy, BadgeCheck, Laptop, Handshake, School, Video, GraduationCap, Download, UserPlus,
} from "lucide-react";
import { listPartnerApplications, updatePartnerApplication, deletePartnerApplication, PARTNER_STATUSES } from "@/services/partnerService";
import { useApp } from "@/context/AppContext";
import { PageShell, Card, Pill, Btn, ProgressBar } from "@/components/common";
import { getHomeLabel, setHomeLabel, LABEL_POSITIONS, getAnnouncementBar, setAnnouncementBar, getHomeStats, setHomeStats, getLiveStats } from "@/services/settingsService";
import { STAT_SOURCES, STAT_SOURCE_LABELS, STAT_DEFAULT_LABELS, LIVE_SOURCES, MAX_HOME_STATS } from "@/constants/home";
import { AUTO_SOURCES, resolveStatValue } from "@/constants/contentStats";
import { sanitizeRichText, richTextHasContent } from "@/utils/richText";
import { ANNOUNCEMENTS } from "@/constants/announcements";
import { SujetsManager } from "@/components/admin/SujetsManager";
import { PaymentSettingsTab, SubscriptionRequestsTab } from "@/components/admin/DzPayments";
import { RevenueTab } from "@/components/admin/Revenue";
import { UserActivityPanel } from "@/components/admin/UserActivity";
import { StatDetailModal } from "@/components/admin/StatDetail";
import { EmailTemplatesTab } from "@/components/admin/EmailTemplates";
import { listSubscriptionRequests } from "@/services/subscriptionService";
import { getSocialClickStats } from "@/services/socialClicksService";
import { DayBars } from "@/components/dashboard/charts";
import {
  fetchAdminStats, fetchAdminUsage, fetchAdminVercel, listAdminUsers, updateAdminUser,
  listContactMessages, setMessageStatus, deleteMessage, listAuditLog,
  listMessageReplies, sendMessageReply, fetchReplyMailStatus, listSentEmails,
  listPromoCodes, createPromoCode, togglePromoCode, deletePromoCode,
  listGiftLinks, createGiftLink, toggleGiftLink, deleteGiftLink,
  listPassPrices, setPassPrice,
  listPartners, activatePartner, declinePartner, recordPartnerPayout, updatePartner, createPartner, addPartnerSale, deletePartnerSale, setPartnerCode,
} from "@/services/adminService";
import { getLaunchDiscount, setLaunchDiscount, getHomeTestimonials, setHomeTestimonials, getWelcomeOffer, setWelcomeOffer, getSiteTheme, setSiteTheme } from "@/services/settingsService";
import { SITE_THEMES } from "@/constants/siteThemes";
import { useSiteTheme, applySiteTheme } from "@/hooks/useSiteTheme";
import { ThemePreview } from "@/components/decor/themes";
import { TINT } from "@/components/decor/WaveSection";
import {
  listAllTestimonials, setTestimonialStatus, setTestimonialFeatured, deleteTestimonial,
  listTestimonialIdentities,
} from "@/services/testimonialsService";
import { promoLabel } from "@/services/stripeService";
import { PLANS, currentPlanLabel } from "@/constants/pricing";
import { ACCENTS } from "@/components/pricing/PlanCard";

// The four paid pricing tiers, offered as one-click grants in the Users tab.
const PAID_PLANS = PLANS.filter((p) => p.slug);
// Increments offered by the "Prolonger" control, mirroring the pass durations
// so a goodwill gesture is expressed in the same units the user bought in.
const EXTEND_DAYS = [5, 15, 30, 90];

// Account-type chips for the Users tab. Keys match the server filter (users.js
// TYPE_FILTERS); the whole set of account types the platform has.
//
// Labels reflect the 2026-08 rename (Visa/Première classe/VIP →
// Starter/Pro/Ultimate); the KEYS are unchanged and still match either the
// legacy or current plan_label server-side — see the TYPE_FILTERS comment in
// users.js. "Passeport" stays visible so an admin can still find existing
// holders of the discontinued plan; there is no current label to rename it to.
const USER_FILTERS = [
  { key: "all", label: "Tous" },
  { key: "sans-papier", label: "Basic" },
  { key: "passeport", label: "Passeport" },
  { key: "visa", label: "Starter" },
  { key: "premiere-classe", label: "Pro" },
  { key: "vip", label: "Ultimate" },
  { key: "admin", label: "Admin" },
  { key: "owner", label: "Owner" },
  { key: "moderator", label: "Validateur" },
];

const when = (iso) =>
  iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const dateOnly = (iso) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "2-digit", month: "short", year: "numeric" }) : "—");

// Phone or laptop next to a member's name: the device of their latest
// presence ping (profiles.last_seen_device). Nothing for accounts never seen
// since the device started being recorded.
function DeviceIcon({ device, size = 13 }) {
  const { c } = useApp();
  if (device !== "mobile" && device !== "desktop") return null;
  const Icon = device === "mobile" ? Smartphone : Laptop;
  const label = device === "mobile" ? "Sur mobile" : "Sur ordinateur";
  return (
    <span title={label} className={`inline-flex shrink-0 ${c.faint}`}>
      <Icon size={size} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

// Shown when a data source needs either the serverless routes (absent under
// plain `vite`) or a migration that hasn't been applied yet.
function UnavailableCard({ children }) {
  const { c } = useApp();
  return (
    <Card className="p-4 mb-6 flex items-center gap-3 border-amber-500/40">
      <CloudOff size={18} className="text-amber-500 shrink-0" />
      <p className={`text-sm ${c.sub}`}>{children}</p>
    </Card>
  );
}

// Animated placeholder while a tab's data loads — same rounded geometry as
// the content it replaces, so the layout doesn't jump when data lands.
function Skeleton({ className = "" }) {
  const { c } = useApp();
  return <div aria-hidden="true" className={`animate-pulse rounded-2xl ${c.track} ${className}`} />;
}

function SkeletonRows({ n = 6, className = "h-12" }) {
  return (
    <div className="space-y-3 py-2">
      {Array.from({ length: n }).map((_, i) => <Skeleton key={i} className={className} />)}
    </div>
  );
}

// Pill row for the sections that group several panels (Accueil, Tarifs).
// `badge` is optional and renders the same counter as the sidebar rail.
function SubTabs({ tabs, active, onSelect }) {
  const { c } = useApp();
  return (
    <div className="flex gap-2 flex-wrap">
      {tabs.map(({ id, label, badge = 0 }) => {
        const on = active === id;
        return (
          <button key={id} onClick={() => onSelect(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold border transition-colors ${on ? "bg-slate-900 text-white border-slate-900" : `${c.border} ${c.card} ${c.sub} ${c.hoverSoft}`}`}>
            {label}
            {badge > 0 && (
              <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-none flex items-center justify-center ${on ? "bg-white/25 text-white" : "bg-rose-600 text-white"}`}>
                {badge > 9 ? "9+" : badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function EmptyState({ icon: Icon, title, sub }) {
  const { c } = useApp();
  return (
    <div className="py-12 text-center">
      <span className={`w-12 h-12 rounded-full mx-auto flex items-center justify-center border-2 border-dashed ${c.border} ${c.faint}`}><Icon size={20} /></span>
      <p className={`mt-3 font-display font-bold text-sm ${c.text}`}>{title}</p>
      {sub && <p className={`mt-1 text-sm ${c.faint}`}>{sub}</p>}
    </div>
  );
}

/* --------------------------------- overview ------------------------------- */

// Each metric's accent colour (icon chip and the hint's dot). Gold matches the
// pricing page's Premium/VIP tier.
const STAT_ACCENTS = {
  blue: "#2563EB", emerald: "#059669", gold: "#B8860B", violet: "#7C3AED",
  rose: "#E11D48", teal: "#0D9488", amber: "#D97706",
};

// `onClick` turns the card into a button that opens the pop-up listing what the
// number is made of (StatDetailModal). Without it the card is plain text — the
// same component serves both.
function StatCard({ icon: Icon, value, label, hint, accent = "blue", onClick }) {
  const { c } = useApp();
  const color = STAT_ACCENTS[accent] || STAT_ACCENTS.blue;
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className={`text-xs font-semibold ${c.faint}`}>{label}</p>
        {Icon && <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${color}1A`, color }}><Icon size={15} /></span>}
      </div>
      <p className={`font-display font-extrabold text-3xl mt-2 tabular-nums ${c.text}`}>{value}</p>
      <div className="mt-1.5 flex items-center justify-between gap-2 min-h-[18px]">
        {hint ? <p className={`text-xs font-medium flex items-center gap-1.5 ${c.sub}`}><span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />{hint}</p> : <span />}
        {onClick && <ChevronRight size={15} className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0" style={{ color }} aria-hidden="true" />}
      </div>
    </>
  );
  if (!onClick) return <Card className="p-5">{body}</Card>;
  return (
    <button type="button" onClick={onClick} aria-label={`${label} : voir le détail`}
      className="group text-left w-full rounded-3xl outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
      <Card className="p-5 h-full cursor-pointer transition-all group-hover:-translate-y-0.5 group-hover:shadow-md">{body}</Card>
    </button>
  );
}

// A card title in the console's style: small caps, muted.
function PanelTitle({ children, aside }) {
  const { c } = useApp();
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
      <h3 className={`text-xs font-bold uppercase tracking-widest ${c.faint}`}>{children}</h3>
      {aside}
    </div>
  );
}

/* ------------------------------ home label -------------------------------- */

const PROMO_SUGGESTION = "🎉 Offre de lancement : profitez de -50 % sur tous nos forfaits Premium ! Tous les quiz, les TCF blancs chronométrés et les simulations IA à moitié prix, pour une durée limitée. Lancez votre préparation dès aujourd'hui !";
const POSITION_LABELS = { "top-left": "En haut à gauche", "top-right": "En haut à droite", "bottom-left": "En bas à gauche", "bottom-right": "En bas à droite" };

// Minimal rich-text field. contentEditable gives native Ctrl/Cmd+B · I · U for
// free; the toolbar mirrors them. Controlled without fighting the cursor:
// innerHTML is rewritten only when the value changes from outside (e.g. the
// "Insérer" shortcut).
function RichEditor({ html, onChange, ariaLabel }) {
  const { c } = useApp();
  const ref = useRef(null);
  const last = useRef(html);
  useEffect(() => {
    if (ref.current && html !== last.current) { ref.current.innerHTML = html || ""; last.current = html; }
  }, [html]);
  const emit = () => { const v = ref.current.innerHTML; last.current = v; onChange(v); };
  const cmd = (name) => { document.execCommand(name, false); ref.current.focus(); emit(); };
  const Tool = ({ icon: Icon, name, title }) => (
    <button type="button" onMouseDown={(e) => { e.preventDefault(); cmd(name); }} title={title} aria-label={title}
      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${c.hoverSoft} ${c.sub}`}><Icon size={15} /></button>
  );
  return (
    <div className={`rounded-2xl border overflow-hidden focus-within:border-blue-600 ${c.inputCls}`}>
      <div className={`flex items-center gap-1 px-2 py-1.5 border-b ${c.border}`}>
        <Tool icon={Bold} name="bold" title="Gras (Ctrl+B)" />
        <Tool icon={Italic} name="italic" title="Italique (Ctrl+I)" />
        <Tool icon={Underline} name="underline" title="Souligné (Ctrl+U)" />
      </div>
      <div ref={ref} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={ariaLabel}
        onInput={emit} className="px-4 py-3 text-sm min-h-[96px] leading-relaxed outline-none" />
    </div>
  );
}

// Edits the public landing-page banner (site_settings.home_label, a small JSON
// config). Reads/writes go straight to Supabase (admin-only by RLS), so this
// works without the serverless admin API. Needs migration
// 20260721_site_settings.sql applied.
function HomeLabelTab() {
  const { c, notify } = useApp();
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const inp = `w-full px-4 py-3 rounded-2xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const set = (k, v) => setCfg((p) => ({ ...p, [k]: v }));

  // Pre-fill the 50%-off suggestion the first time (no saved text yet).
  useEffect(() => { getHomeLabel().then((v) => setCfg(v.text ? v : { ...v, text: PROMO_SUGGESTION })); }, []);

  const save = async () => {
    setBusy(true);
    const r = await setHomeLabel(cfg);
    setBusy(false);
    notify(r.ok ? "Bannière d'accueil enregistrée." : (r.error || "Enregistrement refusé. Vérifiez que la migration site_settings est appliquée."));
  };

  if (!cfg) return <SkeletonRows n={2} className="h-28" />;
  const fillPct = ((cfg.opacity - 0.3) / 0.7) * 100;

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Bannière d'accueil</h3>
          <button onClick={() => set("enabled", !cfg.enabled)} role="switch" aria-checked={cfg.enabled} aria-label="Activer la bannière"
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${cfg.enabled ? "bg-blue-600" : c.track}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${cfg.enabled ? "translate-x-5" : ""}`} />
          </button>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>Affichée sur la page d'accueil publique, visible par tous les visiteurs (même non connectés). Activez-la, ajustez sa transparence et sa position.</p>

        <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`}>Texte</label>
        <RichEditor html={cfg.text} onChange={(v) => set("text", v)} ariaLabel="Texte de la bannière" />
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <span className={`text-xs ${c.faint}`}>Mettez en forme avec la barre d'outils ou Ctrl/Cmd + B · I · U.</span>
          <button onClick={() => set("text", PROMO_SUGGESTION)} className="text-xs font-semibold text-blue-600 hover:underline shrink-0">Insérer le message −50 %</button>
        </div>

        <div className="grid sm:grid-cols-2 gap-5 mt-5">
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`}>Position sur la page</label>
            <select value={cfg.position} onChange={(e) => set("position", e.target.value)} aria-label="Position" className={inp}>
              {LABEL_POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABELS[p]}</option>)}
            </select>
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`}>Transparence · {Math.round(cfg.opacity * 100)} %</label>
            <input type="range" min="0.3" max="1" step="0.05" value={cfg.opacity} onChange={(e) => set("opacity", Number(e.target.value))} aria-label="Transparence"
              className="range-brand w-full mt-3" style={{ background: `linear-gradient(90deg,#2E6BE6 ${fillPct}%, #cbd5e1 ${fillPct}%)` }} />
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <Btn small icon={Save} disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Btn>
        </div>
      </Card>

      <Card className="p-6">
        <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Aperçu {!cfg.enabled && "· (désactivée)"}</p>
        {richTextHasContent(cfg.text) ? (
          <div style={{ opacity: cfg.opacity }} className={`flex items-start gap-3 rounded-2xl border-2 border-blue-600/30 ${c.card} px-4 py-3 max-w-sm shadow-md`}>
            <Megaphone size={18} className="text-blue-600 shrink-0 mt-0.5" />
            <p className={`text-sm leading-relaxed ${c.text}`} dangerouslySetInnerHTML={{ __html: sanitizeRichText(cfg.text) }} />
          </div>
        ) : <p className={`text-sm ${c.faint}`}>Aucune bannière ne sera affichée.</p>}
        <p className={`mt-3 text-xs ${c.faint}`}>Position : {POSITION_LABELS[cfg.position]} · {cfg.enabled ? "Activée" : "Désactivée"}</p>
      </Card>
    </div>
  );
}

// Editor for the top scrolling marquee (site_settings.announcement_bar). Starts
// from the built-in defaults so the admin edits from the current content.
function AnnouncementBarTab() {
  const { c, notify } = useApp();
  const [enabled, setEnabled] = useState(true);
  const [messages, setMessages] = useState(null);
  const [busy, setBusy] = useState(false);
  const inp = `w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;

  useEffect(() => { getAnnouncementBar().then((cfg) => { setEnabled(cfg.enabled); setMessages(cfg.messages?.length ? cfg.messages : [...ANNOUNCEMENTS]); }); }, []);

  const setMsg = (i, v) => setMessages((m) => m.map((x, j) => (j === i ? v : x)));
  const add = () => setMessages((m) => [...m, ""]);
  const remove = (i) => setMessages((m) => m.filter((_, j) => j !== i));
  const move = (i, d) => setMessages((m) => { const a = [...m]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });

  const save = async () => {
    setBusy(true);
    const r = await setAnnouncementBar({ enabled, messages });
    setBusy(false);
    notify(r.ok ? "Barre d'annonces enregistrée." : (r.error || "Enregistrement refusé. Vérifiez que la migration site_settings est appliquée."));
  };

  if (!messages) return <SkeletonRows n={4} className="h-10" />;
  const preview = messages.filter((x) => x.trim());

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Barre d'annonces (haut du site)</h3>
          <button onClick={() => setEnabled((v) => !v)} role="switch" aria-checked={enabled} aria-label="Afficher la barre"
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${enabled ? "bg-blue-600" : c.track}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : ""}`} />
          </button>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>Le bandeau défilant en haut de toutes les pages. Modifiez, réordonnez ou supprimez les messages (jusqu'à 12 messages, 120 caractères chacun).</p>

        <div className="space-y-2">
          {messages.map((m, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className={`text-xs font-mono2 w-5 text-center shrink-0 ${c.faint}`}>{i + 1}</span>
              <input value={m} onChange={(e) => setMsg(i, e.target.value)} maxLength={120} placeholder="Message…" aria-label={`Message ${i + 1}`} className={`flex-1 ${inp}`} />
              <div className="flex items-center shrink-0">
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter" className={`p-1.5 rounded-lg ${c.hoverSoft} ${c.faint} disabled:opacity-30`}><ChevronUp size={15} /></button>
                <button onClick={() => move(i, 1)} disabled={i === messages.length - 1} aria-label="Descendre" className={`p-1.5 rounded-lg ${c.hoverSoft} ${c.faint} disabled:opacity-30`}><ChevronDown size={15} /></button>
                <button onClick={() => remove(i)} aria-label="Supprimer" className={`p-1.5 rounded-lg ${c.hoverSoft} text-rose-600`}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <Btn small variant="ghost" icon={Plus} disabled={messages.length >= 12} onClick={add}>Ajouter un message</Btn>
          <Btn small icon={Save} disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Btn>
        </div>
      </Card>

      <Card className="p-6">
        <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Aperçu {!enabled && "· (masquée)"}</p>
        {preview.length ? (
          <div className="rounded-xl grad-brand text-white overflow-hidden">
            <div className="flex items-center gap-4 px-4 py-2 text-sm font-semibold whitespace-nowrap overflow-x-auto">
              {preview.map((m, i) => (<span key={i} className="flex items-center gap-4 shrink-0">{m}<span className="opacity-60" aria-hidden="true">✦</span></span>))}
            </div>
          </div>
        ) : <p className={`text-sm ${c.faint}`}>Aucun message — la barre sera masquée.</p>}
      </Card>
    </div>
  );
}

/* ------------------------------ home stats -------------------------------- */

// Editor for the "Statistique" band on the public landing page
// (site_settings.home_stats). Values are never invented here: a row either
// counts the shipped content, or reads a live database figure through
// /api/public/stats on every page load, or is typed by hand (« Valeur libre »).
function HomeStatsTab() {
  const { c, notify } = useApp();
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  // /api/public/stats: undefined until fetched, null if it failed.
  const [live, setLive] = useState(undefined);
  const inp = `w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;

  useEffect(() => { getHomeStats().then(setCfg); }, []);

  // Read once, the moment a row first asks for it — the same call the public
  // landing page makes, so the preview shows exactly what a visitor will see.
  const needsLive = !!cfg?.items.some((it) => LIVE_SOURCES.includes(it.src));
  useEffect(() => {
    if (!needsLive || live !== undefined) return undefined;
    let cancelled = false;
    getLiveStats().then((j) => { if (!cancelled) setLive(j); });
    return () => { cancelled = true; };
  }, [needsLive, live]);
  const liveData = live || null;

  const setItem = (i, k, v) => setCfg((p) => ({ ...p, items: p.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  // A new source brings its usual label, unless one was typed by hand.
  const setSource = (i, src) => setCfg((p) => ({ ...p, items: p.items.map((x, j) => (j !== i ? x : {
    ...x, src, l: !x.l.trim() || Object.values(STAT_DEFAULT_LABELS).includes(x.l) ? STAT_DEFAULT_LABELS[src] : x.l,
  })) }));
  // A new row starts on the first source not yet in the band.
  const add = () => setCfg((p) => {
    const src = AUTO_SOURCES.find((x) => !p.items.some((it) => it.src === x)) || "manual";
    return { ...p, items: [...p.items, { src, n: "", l: STAT_DEFAULT_LABELS[src] }] };
  });
  const remove = (i) => setCfg((p) => ({ ...p, items: p.items.filter((_, j) => j !== i) }));
  const move = (i, d) => setCfg((p) => {
    const a = [...p.items];
    const j = i + d;
    if (j < 0 || j >= a.length) return p;
    [a[i], a[j]] = [a[j], a[i]];
    return { ...p, items: a };
  });

  const save = async () => {
    setBusy(true);
    // The live figures are also stored as the rows' values, so the public page
    // has a last-known number to show if the read ever fails.
    const payload = liveData
      ? { ...cfg, items: cfg.items.map((it) => (LIVE_SOURCES.includes(it.src) && Number.isFinite(liveData[it.src]) ? { ...it, n: String(liveData[it.src]) } : it)) }
      : cfg;
    const r = await setHomeStats(payload);
    setBusy(false);
    if (r.ok) setCfg(payload);
    notify(r.ok ? "Statistique enregistrée." : (r.error || "Enregistrement refusé. Vérifiez que la migration site_settings est appliquée."));
  };

  if (!cfg) return <SkeletonRows n={4} className="h-12" />;
  const preview = cfg.items.filter((it) => it.l.trim());

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Statistique (accueil)</h3>
          <button onClick={() => setCfg((p) => ({ ...p, enabled: !p.enabled }))} role="switch" aria-checked={cfg.enabled} aria-label="Afficher la statistique"
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${cfg.enabled ? "bg-blue-600" : c.track}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${cfg.enabled ? "translate-x-5" : ""}`} />
          </button>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>
          La bande de statistiques sur la page d'accueil publique. Désactivez-la pour la faire disparaître entièrement.
          Tous les chiffres « Auto » se mettent à jour tout seuls : le contenu du site est compté à chaque visite, et les
          chiffres de la base (étudiants inscrits, comptes admin exclus · quiz · TCF blancs · réponses · dictées ·
          corrections par l'IA) sont relus toutes les cinq minutes. Jusqu'à {MAX_HOME_STATS} chiffres ; 3, 6 ou 8 font des lignes complètes.
        </p>

        <div className="space-y-2">
          {cfg.items.map((it, i) => {
            const auto = AUTO_SOURCES.includes(it.src);
            return (
              <div key={i} className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <span className={`text-xs font-mono2 w-5 text-center shrink-0 ${c.faint}`}>{i + 1}</span>
                <select value={it.src} onChange={(e) => setSource(i, e.target.value)} aria-label={`Source du chiffre ${i + 1}`} className={`${inp} sm:w-64 shrink-0`}>
                  {STAT_SOURCES.map((s) => <option key={s} value={s}>{STAT_SOURCE_LABELS[s]}</option>)}
                </select>
                <input value={auto ? resolveStatValue(it, liveData) : it.n} onChange={(e) => setItem(i, "n", e.target.value)} disabled={auto} maxLength={24}
                  placeholder="Valeur" aria-label={`Valeur du chiffre ${i + 1}`} className={`${inp} sm:w-28 shrink-0 disabled:opacity-60`} />
                <input value={it.l} onChange={(e) => setItem(i, "l", e.target.value)} maxLength={60} placeholder="Libellé (ex. étudiants inscrits)"
                  aria-label={`Libellé du chiffre ${i + 1}`} className={`flex-1 min-w-[12rem] ${inp}`} />
                <div className="flex items-center shrink-0">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter" className={`p-1.5 rounded-lg ${c.hoverSoft} ${c.faint} disabled:opacity-30`}><ChevronUp size={15} /></button>
                  <button onClick={() => move(i, 1)} disabled={i === cfg.items.length - 1} aria-label="Descendre" className={`p-1.5 rounded-lg ${c.hoverSoft} ${c.faint} disabled:opacity-30`}><ChevronDown size={15} /></button>
                  <button onClick={() => remove(i)} aria-label="Supprimer" className={`p-1.5 rounded-lg ${c.hoverSoft} text-rose-600`}><Trash2 size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <Btn small variant="ghost" icon={Plus} disabled={cfg.items.length >= MAX_HOME_STATS} onClick={add}>Ajouter un chiffre</Btn>
          </div>
          <Btn small icon={Save} disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</Btn>
        </div>

        {needsLive && live === null && (
          <p className="mt-3 text-xs text-amber-500">
            Les chiffres en direct n'ont pas pu être lus (/api/public/stats). En attendant, la dernière valeur enregistrée s'affiche.
          </p>
        )}
      </Card>

      <Card className="p-6">
        <p className={`text-xs font-bold uppercase tracking-wider mb-4 ${c.faint}`}>Aperçu {!cfg.enabled && "· (masquée)"}</p>
        {preview.length ? (
          <div className={`rounded-2xl border ${c.border} ${c.tint} px-4 py-8 grid grid-cols-2 gap-6 ${preview.length % 3 === 0 ? "md:grid-cols-3" : "md:grid-cols-4"}`}>
            {preview.map((it, i) => (
              <div key={i} className="text-center">
                <p className="font-display font-extrabold text-3xl grad-text">{resolveStatValue(it, liveData)}</p>
                <p className={`mt-1.5 text-sm ${c.sub}`}>{it.l}</p>
              </div>
            ))}
          </div>
        ) : <p className={`text-sm ${c.faint}`}>Aucun chiffre — la bande sera masquée.</p>}
      </Card>
    </div>
  );
}

// The "Accueil" admin section — everything that shapes the public landing page,
// in the order it appears there: the top marquee, the corner banner, the
// statistics band, then the testimonials grid.
function AccueilTab({ pendingTestimonials, onTestimonialCount }) {
  const [sub, setSub] = useState("marquee");
  const subs = [
    { id: "marquee", label: "Barre d'annonces" },
    { id: "banner", label: "Bannière" },
    { id: "stats", label: "Statistique" },
    { id: "testimonials", label: "Avis", badge: pendingTestimonials },
    { id: "theme", label: "Thème" },
  ];
  return (
    <div className="space-y-5">
      <SubTabs tabs={subs} active={sub} onSelect={setSub} />
      {sub === "theme" && <SiteThemeTab />}
      {sub === "marquee" && <AnnouncementBarTab />}
      {sub === "banner" && <HomeLabelTab />}
      {sub === "stats" && <HomeStatsTab />}
      {sub === "testimonials" && <TestimonialsTab onCount={onTestimonialCount} />}
    </div>
  );
}

// Seasonal theme picker (site_settings.site_theme). Picking a card only previews
// it; "Appliquer" publishes it to every visitor and updates this tab's own
// stickers at once.
function SiteThemeTab() {
  const { c, dark, notify } = useApp();
  const live = useSiteTheme();
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);

  // Read the table rather than the cached value, so the picker starts from
  // what is really published.
  useEffect(() => { getSiteTheme().then(setPick, () => setPick(live)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    const r = await setSiteTheme(pick);
    setBusy(false);
    if (r.ok) applySiteTheme(pick);
    notify(r.ok ? "Thème appliqué à tout le site." : (r.error || "Enregistrement refusé. Vérifiez que la migration site_settings est appliquée."));
  };

  if (!pick) return <SkeletonRows n={1} className="h-56" />;
  const current = SITE_THEMES.find((x) => x.id === live);

  return (
    <Card className="p-6">
      <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>Thème du site</h3>
      <p className={`text-sm mb-5 ${c.sub}`}>Habille les décorations de toutes les pages (autocollants dans les marges, neige ou araignées) pour une saison. Le contenu et les couleurs de la marque ne changent pas.</p>

      <div role="radiogroup" aria-label="Thème du site" className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {SITE_THEMES.map((th) => {
          const on = pick === th.id;
          return (
            <button key={th.id} role="radio" aria-checked={on} onClick={() => setPick(th.id)}
              className={`text-left rounded-2xl border-2 p-3 transition-colors ${on ? "border-blue-600" : `${c.border} ${c.hoverSoft}`}`}>
              <div className="min-h-32 rounded-xl grid place-items-center" style={{ background: dark ? TINT.dark : TINT.light }}>
                <ThemePreview theme={th.id} />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className={`font-display font-bold ${c.text}`}>{th.label}</span>
                {live === th.id && <Pill tone="green">En ligne</Pill>}
              </div>
              <p className={`mt-1 text-xs leading-relaxed ${c.sub}`}>{th.description}</p>
            </button>
          );
        })}
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <span className={`text-xs ${c.faint}`}>Actuellement en ligne : {current?.label}</span>
        <Btn small icon={Save} disabled={busy || pick === live} onClick={save}>{busy ? "Enregistrement…" : "Appliquer"}</Btn>
      </div>
    </Card>
  );
}

// The "Tarifs" admin section: promo codes first, then the DZD (Algeria)
// manual-payment settings.
function TarifsSection() {
  const [sub, setSub] = useState("prices");
  const subs = [{ id: "prices", label: "Prix" }, { id: "promos", label: "Promos" }, { id: "gift", label: "Liens cadeaux" }, { id: "dzd", label: "DZD" }];
  return (
    <div className="space-y-5">
      <SubTabs tabs={subs} active={sub} onSelect={setSub} />
      {sub === "prices" && <PricesTab />}
      {sub === "promos" && <PromosTab />}
      {sub === "gift" && <GiftLinksTab />}
      {sub === "dzd" && <PaymentSettingsTab />}
    </div>
  );
}

// Live pass prices, editable.
//
// A Stripe Price is immutable in its amount, so saving here does not "edit" a
// price — the server creates a new one and moves the pass's lookup key onto it,
// then archives the old. Nothing in the code holds a price id, so the change is
// live everywhere (checkout, the pricing page) without a deploy.
function PricesTab() {
  const { c, notify } = useApp();
  const [passes, setPasses] = useState(null);
  const [draft, setDraft] = useState({});      // slug -> string being typed
  const [savingSlug, setSavingSlug] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [badge, setBadge] = useState(null);       // launch "−N %" toggle
  const [badgeBusy, setBadgeBusy] = useState(false);
  const [percent, setPercent] = useState(50);      // saved value, from the server
  const [percentDraft, setPercentDraft] = useState("50"); // what the admin is typing
  const [percentBusy, setPercentBusy] = useState(false);
  const [welcome, setWelcome] = useState(null);   // offre de bienvenue TCF30
  const [welcomeBusy, setWelcomeBusy] = useState(false);

  const load = () => listPassPrices().then((r) => {
    if (r.ok) { setPasses(r.data.passes); setDraft({}); } else setUnavailable(!!r.unavailable);
  });
  useEffect(() => {
    load();
    getLaunchDiscount().then((d) => { setBadge(d.enabled); setPercent(d.percent); setPercentDraft(String(d.percent)); });
    getWelcomeOffer().then((w) => setWelcome(w.enabled));
  }, []);

  const toggleBadge = async () => {
    const next = !badge;
    setBadgeBusy(true);
    const r = await setLaunchDiscount(next, percent);
    setBadgeBusy(false);
    if (!r.ok) return notify(r.error || "Changement refusé.", "error");
    setBadge(next);
    notify(next ? `Badge −${percent} % affiché sur la page Tarifs.` : "Badge masqué.");
  };

  const toggleWelcome = async () => {
    const next = !welcome;
    setWelcomeBusy(true);
    const r = await setWelcomeOffer(next);
    setWelcomeBusy(false);
    if (!r.ok) return notify(r.error || "Changement refusé.", "error");
    setWelcome(next);
    notify(next
      ? "Offre de bienvenue réactivée : TCF30 est de nouveau pré-rempli pendant 24 h."
      : "Offre de bienvenue arrêtée. Le champ promo part vide.");
  };

  const savePercent = async () => {
    const value = Math.round(Number(percentDraft));
    if (!Number.isFinite(value) || value < 1 || value > 95) return notify("Entrez un pourcentage entre 1 et 95.", "error");
    if (value === percent) return;
    setPercentBusy(true);
    const r = await setLaunchDiscount(badge, value);
    setPercentBusy(false);
    if (!r.ok) return notify(r.error || "Changement refusé.", "error");
    setPercent(value);
    setPercentDraft(String(value));
    notify(`Badge de lancement réglé sur −${value} %.`);
  };

  const save = async (pass) => {
    const typed = (draft[pass.slug] ?? "").trim().replace(",", ".");
    const value = Number(typed);
    if (!typed || !Number.isFinite(value) || value <= 0) return notify("Entrez un montant valide.", "error");
    const cents = Math.round(value * 100);
    if (cents === pass.amount) return notify("Ce forfait est déjà à ce prix.");
    setSavingSlug(pass.slug);
    const r = await setPassPrice(pass.slug, cents);
    setSavingSlug(null);
    if (!r.ok) return notify(r.error || "Changement de prix refusé.", "error");
    notify(`${pass.label} passe à ${value.toFixed(2)} $.`);
    load();
  };

  if (unavailable) {
    return <UnavailableCard>Les tarifs passent par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>.</UnavailableCard>;
  }
  if (!passes) return <Card className="p-6"><p className={`text-sm ${c.sub}`}>Chargement des tarifs…</p></Card>;

  return (
    <Card className="p-6">
      <h3 className={`font-display font-bold ${c.text}`}>Prix des pass</h3>
      <p className={`text-sm mt-1 mb-5 ${c.sub}`}>
        Le montant est lu dans Stripe et appliqué immédiatement, sans redéploiement. L&apos;ancien prix est archivé : les
        achats déjà payés ne changent pas.
      </p>
      {/* Presentational only: the struck-through price is computed backwards
          from the percentage below, and nothing about it reaches Stripe. */}
      <div className={`flex items-center gap-3 flex-wrap p-4 mb-5 rounded-2xl border ${c.border}`}>
        <div className="min-w-[14rem]">
          <p className={`font-semibold text-sm ${c.text}`}>Badge « −{percent} % » de lancement</p>
          <p className={`text-xs ${c.faint}`}>Affiche un prix barré au-dessus du prix réel sur chaque forfait payant, réduit du pourcentage choisi.</p>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="number" min={1} max={95} value={percentDraft}
            onChange={(e) => setPercentDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") savePercent(); }}
            aria-label="Pourcentage du badge de lancement"
            className={`w-16 px-2.5 py-2 rounded-xl border text-sm font-mono2 text-center outline-none focus:border-blue-600 ${c.inputCls}`}
          />
          <span className={`text-sm ${c.sub}`}>%</span>
          <Btn small variant="ghost" disabled={percentBusy || percentDraft === String(percent)} onClick={savePercent}>
            {percentBusy ? "…" : "Régler"}
          </Btn>
        </div>
        <Btn small variant="ghost" className="ml-auto sm:ml-0" disabled={badge === null || badgeBusy}
          icon={badge ? Eye : EyeOff} onClick={toggleBadge}>
          {badge === null ? "…" : badge ? "Affiché — masquer" : "Masqué — afficher"}
        </Btn>
      </div>

      {/* Contrairement au badge ci-dessus, celui-ci ne change pas seulement
          l'affichage : il décide si TCF30 est appliqué pour le visiteur. */}
      <div className={`flex items-center gap-3 flex-wrap p-4 mb-5 rounded-2xl border ${c.border}`}>
        <div className="min-w-[14rem] flex-1">
          <p className={`font-semibold text-sm ${c.text}`}>Offre de bienvenue « TCF30 »</p>
          <p className={`text-xs ${c.faint}`}>
            Pendant 24 h après l&apos;inscription, la page Tarifs affiche un compte à rebours et
            <strong> remplit le champ promo</strong> avec TCF30. Arrêtée, le champ part vide — indispensable
            quand vous diffusez un autre code, sinon les deux se collent et le visiteur lit « code invalide ».
          </p>
        </div>
        <Btn small variant="ghost" className="ml-auto" disabled={welcome === null || welcomeBusy}
          icon={welcome ? Eye : EyeOff} onClick={toggleWelcome}>
          {welcome === null ? "…" : welcome ? "Active — arrêter" : "Arrêtée — réactiver"}
        </Btn>
      </div>

      <div className="space-y-3">
        {passes.map((p) => (
          <div key={p.slug} className={`flex items-center gap-3 flex-wrap p-4 rounded-2xl border ${c.border}`}>
            <div className="min-w-[10rem]">
              <p className={`font-semibold text-sm ${c.text}`}>{p.label}</p>
              <p className={`text-xs ${c.faint}`}>{p.days} jours d&apos;accès</p>
            </div>
            <p className={`font-mono2 font-bold ${p.resolved ? c.text : "text-rose-600"}`}>
              {p.resolved ? `${(p.amount / 100).toFixed(2)} ${String(p.currency).toUpperCase()}` : "introuvable"}
            </p>
            <span className={`ml-auto flex items-center gap-2`}>
              <input
                type="text" inputMode="decimal" placeholder={p.resolved ? (p.amount / 100).toFixed(2) : "0.00"}
                value={draft[p.slug] ?? ""} onChange={(e) => setDraft({ ...draft, [p.slug]: e.target.value })}
                aria-label={`Nouveau prix pour ${p.label}`}
                className={`w-28 px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`} />
              <Btn small variant="ghost" icon={Save} disabled={savingSlug === p.slug || !p.resolved}
                onClick={() => save(p)}>{savingSlug === p.slug ? "…" : "Appliquer"}</Btn>
            </span>
          </div>
        ))}
      </div>
      <p className={`text-xs mt-4 ${c.faint}`}>
        Montants en {String(passes[0]?.currency || "usd").toUpperCase()}. Pour une remise temporaire, préférez un code
        promo : il ne touche pas au prix affiché.
      </p>
    </Card>
  );
}

function OverviewTab({ go }) {
  const { c } = useApp();
  const [stats, setStats] = useState(null);
  const [state, setState] = useState("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  // Which stat card's detail pop-up is open: { key, label } or null.
  const [detail, setDetail] = useState(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    const r = await fetchAdminStats();
    if (r.ok) { setStats(r.data); setState("ready"); setUpdatedAt(Date.now()); }
    // On a background/refresh failure, keep the last good data on screen; only
    // fall into the empty error/unavailable state on the very first load.
    else setState((s) => (s === "loading" ? (r.unavailable ? "unavailable" : "error") : s));
    setRefreshing(false);
  }, []);

  // Initial load, then auto-refresh every minute so the live figures
  // ("connectés maintenant", today's counts) stay current without a reload.
  useEffect(() => {
    load();
    const id = setInterval(() => load(), 60_000);
    return () => clearInterval(id);
  }, [load]);

  if (state === "loading") {
    return (
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="p-5"><Skeleton className="h-9 w-20" /><Skeleton className="h-4 w-36 mt-3" /></Card>
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="p-6"><Skeleton className="h-5 w-56 mb-4" /><Skeleton className="h-24" /></Card>
          <Card className="p-6"><Skeleton className="h-5 w-56 mb-4" /><Skeleton className="h-24" /></Card>
        </div>
      </div>
    );
  }
  if (state === "unavailable") {
    return <UnavailableCard>Les statistiques passent par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>. Déployez sur Vercel ou lancez <span className="font-mono2">vercel dev</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger les statistiques. Vérifiez que la migration <span className="font-mono2">20260715_admin.sql</span> est appliquée et réessayez.</UnavailableCard>;

  const u = stats.users;
  const a = stats.activity;
  const conversion = u.total ? Math.round((u.premium / u.total) * 100) : 0;
  const split = [
    { label: "Premium (actif)", n: u.premium, color: "#B8860B" },
    { label: "Basic", n: u.free, color: "#94A3B8" },
    { label: "Administrateurs", n: u.admins, color: "#E11D48" },
  ];
  const splitTotal = Math.max(1, split.reduce((x, r) => x + (r.n || 0), 0));
  const actions = [
    { icon: Inbox, label: "Boîte de réception", hint: stats.messagesNew > 0 ? `${stats.messagesNew} à traiter` : "À jour", to: "messages", color: "#D97706" },
    { icon: Ticket, label: "Créer un code promo", hint: "Tarifs", to: "pricing", color: "#B8860B" },
    { icon: FileText, label: "Gérer les sujets", hint: "Expression écrite · orale", to: "questions", color: "#7C3AED" },
    { icon: Users, label: "Gérer les comptes", hint: "Forfaits et accès", to: "users", color: "#2563EB" },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-end gap-3 flex-wrap">
        {updatedAt && (
          <span className={`text-xs flex items-center gap-1.5 ${c.faint}`}>
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
            </span>
            Actualisé à {new Date(updatedAt).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · auto chaque minute
          </span>
        )}
        <Btn small variant="ghost" disabled={refreshing} onClick={() => load(true)}>
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {refreshing ? "Actualisation…" : "Actualiser"}
        </Btn>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Each card opens the list behind its number (api/_lib/admin/stats.js
            ?detail=…): who is online, which quiz was just finished, and so on. */}
        <StatCard icon={Users} value={u.total} label="Utilisateurs inscrits" hint={u.new7d > 0 ? `+${u.new7d} ces 7 derniers jours` : null}
          onClick={() => setDetail({ key: "users", label: "Utilisateurs inscrits" })} />
        <StatCard icon={Radio} value={u.online ?? 0} label="Connectés maintenant" hint={u.online > 0 ? "en direct" : null} accent="emerald"
          onClick={() => setDetail({ key: "online", label: "Connectés maintenant" })} />
        <StatCard icon={Crown} value={u.premium} label="Abonnés Premium actifs" hint={`${conversion} % des comptes`} accent="gold"
          onClick={() => setDetail({ key: "premium", label: "Abonnés Premium actifs" })} />
        <StatCard icon={Inbox} value={stats.messagesNew} label="Messages à traiter" accent="amber"
          onClick={() => setDetail({ key: "messages", label: "Messages à traiter" })} />
        <StatCard icon={ListChecks} value={a.quizzesTotal} label="Quiz complétés" hint={a.quizzes7d > 0 ? `+${a.quizzes7d} ces 7 derniers jours` : null} accent="violet"
          onClick={() => setDetail({ key: "quizzes", label: "Quiz complétés" })} />
        <StatCard icon={Trophy} value={a.examsCompleted} label="TCF blancs terminés" hint={a.examsTotal > a.examsCompleted ? `${a.examsTotal - a.examsCompleted} en cours` : null} accent="rose"
          onClick={() => setDetail({ key: "exams", label: "TCF blancs terminés" })} />
        <StatCard icon={BarChart3} value={a.questionAttempts} label="Réponses enregistrées" accent="teal"
          onClick={() => setDetail({ key: "attempts", label: "Réponses enregistrées" })} />
      </div>
      {detail && (
        <StatDetailModal statKey={detail.key} fallbackTitle={detail.label} go={go} onClose={() => setDetail(null)} />
      )}

      {/* Quick actions as tiles. */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {actions.map((x) => (
          <button key={x.to} type="button" onClick={() => go(x.to)}
            className={`group flex items-center gap-3 p-4 rounded-2xl border text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${c.border} ${c.card}`}>
            <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0 text-white" style={{ background: x.color }}><x.icon size={18} /></span>
            <span className="flex-1 min-w-0">
              <span className={`block text-sm font-semibold ${c.text}`}>{x.label}</span>
              <span className={`block text-xs ${c.faint}`}>{x.hint}</span>
            </span>
            <ChevronRight size={16} className={`${c.faint} transition-transform group-hover:translate-x-0.5`} />
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-6">
          <PanelTitle aside={<span className={`text-xs font-mono2 font-semibold ${c.sub}`}>{u.new7d > 0 ? `+${u.new7d} / 7 j` : ""}</span>}>Inscriptions · 14 derniers jours</PanelTitle>
          <DayBars days={u.signupsByDay} label="Inscriptions par jour sur 14 jours" />
        </Card>
        <Card className="p-6">
          <PanelTitle aside={<span className={`text-xs font-mono2 font-semibold ${c.sub}`}>{a.quizzes7d > 0 ? `+${a.quizzes7d} / 7 j` : ""}</span>}>Quiz complétés · 14 derniers jours</PanelTitle>
          <DayBars days={a.quizzesByDay} label="Quiz complétés par jour sur 14 jours" />
        </Card>
      </div>

      {/* Plan split as one stacked bar with its legend. */}
      <Card className="p-6">
        <PanelTitle aside={
          <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
            Facturation & remboursements sur Stripe <ExternalLink size={12} />
          </a>
        }>Répartition des forfaits</PanelTitle>
        <div className={`flex h-3 rounded-full overflow-hidden ${c.track}`} role="img" aria-label="Répartition des comptes par forfait">
          {split.map((r) => r.n > 0 && <div key={r.label} style={{ width: `${(r.n / splitTotal) * 100}%`, background: r.color }} title={`${r.label} · ${r.n}`} />)}
        </div>
        <div className="mt-4 grid sm:grid-cols-3 gap-3">
          {split.map((r) => (
            <div key={r.label} className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border ${c.border}`}>
              <span className={`flex items-center gap-2 text-sm ${c.sub}`}><span className="w-2.5 h-2.5 rounded-full" style={{ background: r.color }} />{r.label}</span>
              <span className={`text-sm font-mono2 font-bold ${c.text}`}>{r.n}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/* ---------------------------------- users --------------------------------- */

function UsersTab() {
  const { c, user: me, notify } = useApp();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [openId, setOpenId] = useState(null); // user id whose action panel is expanded
  const [confirmId, setConfirmId] = useState(null); // pending delete confirmation
  const [activityId, setActivityId] = useState(null); // user id whose activity panel is open
  const [busy, setBusy] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false); // "Charger plus" in flight

  // "Load more" pagination: page 1 replaces the list, later pages append, so the
  // view grows from 5 rows outward instead of paging back and forth.
  const load = (pageToLoad = 1, mode = "replace") => {
    if (mode === "append") setMoreBusy(true); else setState("loading");
    listAdminUsers({ search, page: pageToLoad, filter }).then((r) => {
      if (r.ok) {
        setData((prev) => (mode === "append" && prev ? { ...r.data, users: [...prev.users, ...r.data.users] } : r.data));
        setState("ready");
      } else setState(r.unavailable ? "unavailable" : "error");
      setMoreBusy(false);
    });
  };
  // Reload from the top whenever the search or the active filter changes.
  useEffect(() => { setPage(1); load(1, "replace"); }, [search, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live search, debounced so a keystroke burst issues one request.
  useEffect(() => {
    const id = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(id);
  }, [query]);

  const loadMore = () => { const next = page + 1; setPage(next); load(next, "append"); };

  const act = async (payload, done) => {
    setBusy(true);
    const r = await updateAdminUser(payload);
    setBusy(false);
    if (!r.ok) return notify(r.error || "Action refusée.");
    // `done` may read the response (naming a moderator reports who it replaced).
    notify(typeof done === "function" ? done(r.data) : done);
    setOpenId(null);
    setConfirmId(null);
    setPage(1);
    load(1, "replace");
  };

  if (state === "unavailable") {
    return <UnavailableCard>La gestion des comptes passe par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger les comptes. Réessayez.</UnavailableCard>;

  // One grant button per paid pricing tier, coloured in that tier's accent, so
  // the admin assigns the exact same plans (and access durations) offered on the
  // Tarifs page. All four map to the single "Premium" role; only the access
  // window and the display label differ.
  const planButton = (u, plan) => {
    const a = ACCENTS[plan.accent] || ACCENTS.blue;
    return (
      <Btn key={plan.name} small variant="ghost" style={{ color: a.solid, borderColor: a.solid + "66" }} disabled={busy} icon={Crown}
        onClick={() => act({ action: "set-plan", userId: u.id, plan: "Premium", days: plan.days, label: plan.name }, `${plan.name} accordé à ${u.email} (${plan.days} j).`)}>
        {plan.name}
      </Btn>
    );
  };

  const selectFilter = (key) => { setPage(1); setOpenId(null); setConfirmId(null); setFilter(key); };
  const avatarChar = (x) => (x.name || x.username || x.email || "?").trim()[0]?.toUpperCase();

  return (
    <div className="space-y-4">
      {/* Live connections + most recent logins — computed over all accounts. */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-5">
          <div className="flex items-center gap-2.5 mb-3">
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
            </span>
            <h3 className={`font-display font-bold ${c.text}`}>Connectés maintenant</h3>
            <span className="ml-auto font-mono2 font-extrabold text-lg text-emerald-600">{data?.onlineCount ?? 0}</span>
          </div>
          {data?.onlineUsers?.length ? (
            <div className="flex flex-wrap gap-2">
              {data.onlineUsers.map((o) => (
                <span key={o.id} className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border ${c.border}`}>
                  <span className="relative w-6 h-6 rounded-full grad-brand text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {avatarChar(o)}
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                  </span>
                  <span className={`text-xs font-medium ${c.text}`}>{o.name || o.username || o.email}</span>
                  <DeviceIcon device={o.lastSeenDevice} size={12} />
                </span>
              ))}
              {data.onlineCount > data.onlineUsers.length && (
                <span className={`inline-flex items-center px-2.5 py-1.5 text-xs font-semibold ${c.faint}`}>+{data.onlineCount - data.onlineUsers.length}</span>
              )}
            </div>
          ) : (
            <p className={`text-sm ${c.faint}`}>Personne en ligne pour le moment.</p>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2.5 mb-3">
            <Clock size={16} className="text-blue-600" />
            <h3 className={`font-display font-bold ${c.text}`}>Dernières connexions</h3>
          </div>
          {data?.recentLogins?.length ? (
            <div className="space-y-1.5">
              {data.recentLogins.slice(0, 6).map((r) => (
                <div key={r.id} className="flex items-center gap-2.5">
                  <span className="relative w-7 h-7 rounded-full grad-brand text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {avatarChar(r)}
                    {r.online && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />}
                  </span>
                  <span className={`text-sm font-medium truncate ${c.text}`}>{r.name || r.username || r.email}</span>
                  <DeviceIcon device={r.lastSeenDevice} />
                  <span className={`ml-auto text-xs font-mono2 shrink-0 ${c.faint}`}>{when(r.lastSignInAt)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className={`text-sm ${c.faint}`}>Aucune connexion enregistrée.</p>
          )}
        </Card>
      </div>

      <Card className="p-4 flex items-center gap-3">
        <Search size={16} className={c.faint} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher par courriel, nom ou nom d'utilisateur…"
          aria-label="Rechercher un utilisateur"
          className={`flex-1 bg-transparent text-sm outline-none ${c.text}`}
        />
        {data && <span className={`text-xs font-mono2 shrink-0 ${c.faint}`}>{data.total} compte{data.total > 1 ? "s" : ""}</span>}
        {query && (
          <button onClick={() => setQuery("")} aria-label="Effacer la recherche" className={`p-1.5 rounded-full ${c.hoverSoft} ${c.faint}`}><XCircle size={15} /></button>
        )}
      </Card>

      {/* Account-type filter chips. */}
      <div className="flex items-center gap-2 flex-wrap">
        {USER_FILTERS.map((f) => {
          // How many accounts this chip would show, the current search
          // included. Undefined until the first response — rendering a 0 then
          // would claim every plan is empty.
          const n = data?.counts?.[f.key];
          const on = filter === f.key;
          return (
            <button
              key={f.key}
              onClick={() => selectFilter(f.key)}
              aria-pressed={on}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors flex items-center gap-1.5 ${on ? "bg-blue-600 border-blue-600 text-white" : `${c.border} ${c.sub} ${c.hoverSoft}`}`}
            >
              {f.label}
              {typeof n === "number" && (
                <span className={`font-mono2 tabular-nums px-1.5 rounded-full ${on ? "bg-white/20" : `${c.tint} ${c.faint}`}`}>{n}</span>
              )}
            </button>
          );
        })}
      </div>

      <Card className="p-6 overflow-x-auto">
        {state === "loading" || !data ? (
          <SkeletonRows n={6} className="h-14" />
        ) : data.users.length === 0 ? (
          <EmptyState icon={Users} title="Aucun compte ne correspond" sub="Essayez un autre courriel, nom ou nom d'utilisateur." />
        ) : (
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className={`text-left text-xs uppercase tracking-wider ${c.faint}`}>
                <th className="pb-3 pr-4 font-semibold">Utilisateur</th>
                <th className="pb-3 pr-4 font-semibold">Forfait</th>
                <th className="pb-3 pr-4 font-semibold">Pays</th>
                <th className="pb-3 pr-4 font-semibold">Rôle</th>
                <th className="pb-3 pr-4 font-semibold">Inscrit le</th>
                <th className="pb-3 pr-4 font-semibold">Dernière connexion</th>
                <th className="pb-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <UserRow
                  key={u.id}
                  u={u}
                  isSelf={u.id === me?.id}
                  canManageAdmins={!!me?.owner}
                  open={openId === u.id}
                  confirming={confirmId === u.id}
                  busy={busy}
                  onToggle={() => { setOpenId(openId === u.id ? null : u.id); setConfirmId(null); }}
                  onConfirmDelete={() => setConfirmId(u.id)}
                  onCancelDelete={() => setConfirmId(null)}
                  onOpenActivity={() => setActivityId(u.id)}
                  act={act}
                  planButton={planButton}
                />
              ))}
            </tbody>
          </table>
        )}
        {data && data.users.length > 0 && (
          <div className="flex flex-col items-center gap-2 mt-5">
            {data.users.length < data.total ? (
              <Btn small variant="ghost" icon={ChevronDown} disabled={moreBusy} onClick={loadMore}>
                {moreBusy ? "Chargement…" : "Charger plus"}
              </Btn>
            ) : data.total > data.perPage ? (
              <span className={`text-xs font-mono2 ${c.faint}`}>Tous les comptes sont affichés</span>
            ) : null}
            <span className={`text-xs font-mono2 ${c.faint}`}>{data.users.length} / {data.total} compte{data.total > 1 ? "s" : ""}</span>
          </div>
        )}
      </Card>
      {activityId && <UserActivityPanel userId={activityId} onClose={() => setActivityId(null)} />}
    </div>
  );
}

/* ------------------------- countries & payments --------------------------- */

// Country names in French from the ISO code ("DZ" → "Algérie"). No flag emoji:
// Windows renders them as two bare letters.
const REGION_NAMES = (() => { try { return new Intl.DisplayNames(["fr"], { type: "region" }); } catch { return null; } })();
const countryName = (code) => { try { return REGION_NAMES?.of(code) || code; } catch { return code; } };

const PAY_SOURCE = { stripe: "Carte · Stripe", dzd: "Demande DZD", manual: "Saisi à la main" };
const PAY_METHOD = { card: "", ccp: "CCP", baridimob: "BaridiMob", cash: "Espèces", other: "Autre" };

const payAmount = (p) => {
  if (p.amount == null) return "montant inconnu";
  if (p.currency === "dzd") return `${Math.round(p.amount).toLocaleString("fr-FR")} DA`;
  try { return new Intl.NumberFormat("fr-CA", { style: "currency", currency: String(p.currency).toUpperCase() }).format(p.amount); }
  catch { return `${p.amount} ${String(p.currency).toUpperCase()}`; }
};
// Stripe records the plan slug ("visa"), the DZD side its display name.
const payPlan = (p) => (p.plan ? PLANS.find((x) => x.slug === p.plan)?.name || currentPlanLabel(p.plan) || p.plan : null);

// The table cell: latest connection country, plus how many others.
function CountryCell({ u }) {
  const { c } = useApp();
  const [latest, ...others] = u.countries || [];
  if (!latest) return <span className={`text-xs ${c.faint}`} title={u.signupCountry ? `Déclaré à l'inscription : ${u.signupCountry}` : "Aucune connexion enregistrée"}>—</span>;
  const tip = (u.countries || []).map((x) => `${countryName(x.country)} — ${x.visits} visite${x.visits > 1 ? "s" : ""}, dernière le ${dateOnly(x.lastSeenAt)}`).join("\n");
  return (
    <span className="inline-flex items-center gap-1.5" title={tip}>
      <span className="font-mono2 text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-blue-600/10 text-blue-600">{latest.country}</span>
      <span className={`text-xs truncate max-w-[110px] ${c.sub}`}>{countryName(latest.country)}</span>
      {others.length > 0 && <span className={`text-[11px] font-semibold ${c.faint}`}>+{others.length}</span>}
    </span>
  );
}

// Detail shown when a row is opened (⚙): every connection country and every
// payment on record for the account.
function UserInsights({ u }) {
  const { c } = useApp();
  const countries = u.countries || [];
  const payments = u.payments || [];
  return (
    <div className="grid md:grid-cols-2 gap-3 mb-3">
      <div className={`rounded-2xl border p-3 ${c.border}`}>
        <p className={`text-[11px] font-bold uppercase tracking-wide mb-2 ${c.faint}`}>Pays de connexion</p>
        {countries.length === 0
          ? <p className={`text-xs ${c.faint}`}>Aucune connexion enregistrée depuis le suivi des pays.</p>
          : (
            <ul className="space-y-1.5">
              {countries.map((x) => (
                <li key={x.country} className="flex items-center gap-2 text-xs">
                  <span className="font-mono2 text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-blue-600/10 text-blue-600">{x.country}</span>
                  <span className={`font-medium ${c.text}`}>{countryName(x.country)}</span>
                  <span className={c.faint}>· {x.visits} visite{x.visits > 1 ? "s" : ""} · du {dateOnly(x.firstSeenAt)} au {dateOnly(x.lastSeenAt)}</span>
                </li>
              ))}
            </ul>
          )}
        {u.signupCountry && <p className={`text-[11px] mt-2 ${c.faint}`}>Déclaré à l'inscription : {u.signupCountry}</p>}
      </div>
      <div className={`rounded-2xl border p-3 ${c.border}`}>
        <p className={`text-[11px] font-bold uppercase tracking-wide mb-2 ${c.faint}`}>Paiements{u.paymentCount > payments.length ? ` (${payments.length} derniers sur ${u.paymentCount})` : ""}</p>
        {payments.length === 0
          ? <p className={`text-xs ${c.faint}`}>Aucun paiement enregistré{u.premiumActive ? " — accès accordé à la main ou par un code cadeau" : ""}.</p>
          : (
            <ul className="space-y-1.5">
              {payments.map((p, i) => (
                <li key={i} className="flex items-center gap-2 text-xs flex-wrap">
                  <span className={`font-semibold ${c.text}`}>{when(p.date)}</span>
                  <span className={`font-mono2 font-semibold ${c.text}`}>{payAmount(p)}</span>
                  {payPlan(p) && <Pill tone="blue">{payPlan(p)}</Pill>}
                  <span className={c.faint}>{PAY_SOURCE[p.source] || p.source}{PAY_METHOD[p.method] ? ` · ${PAY_METHOD[p.method]}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}

function UserRow({ u, isSelf, canManageAdmins, open, confirming, busy, onToggle, onConfirmDelete, onCancelDelete, onOpenActivity, act, planButton }) {
  const { c } = useApp();
  // Mirrors the server rule in api/_lib/admin/users.js: never yourself, never
  // an owner, and an admin only if you are the owner. The endpoint enforces
  // this on its own — it is callable directly — so this only spares the admin a
  // refused request and explains why the button is dead.
  const deleteBlockedReason =
    isSelf ? "Vous ne pouvez pas supprimer votre propre compte"
      : u.owner ? "Le compte propriétaire ne peut pas être supprimé ici"
        : u.admin && !canManageAdmins ? "Seul le propriétaire peut supprimer un administrateur"
          : null;
  const canDelete = !deleteBlockedReason;
  return (
    <>
      <tr className={`border-t transition-colors ${c.border} ${open ? "" : c.hoverSoft}`}>
        <td className="py-3.5 pr-4">
          {/* The identity cell opens the activity panel: what this candidate has
              actually done is the question you ask BEFORE deciding to act on
              the account, so it sits on the name rather than behind the gear. */}
          <button onClick={onOpenActivity} className="flex items-center gap-3 min-w-0 text-left group" title={`Voir l'activité de ${u.email}`}>
            <span className="relative w-9 h-9 rounded-full grad-brand text-white text-xs font-bold flex items-center justify-center shrink-0">
              {(u.name || u.username || u.email || "?").trim()[0]?.toUpperCase()}
              {u.online && <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" title="En ligne" />}
            </span>
            <div className="min-w-0">
              <p className={`font-medium truncate group-hover:text-blue-600 transition-colors ${c.text}`}>{u.name || u.username || "—"}{isSelf && <span className="ml-2 text-[10px] font-bold text-blue-600">VOUS</span>}{u.online && <span className="ml-2 text-[10px] font-bold text-emerald-600">EN LIGNE</span>}{u.online && <span className="ml-1.5 align-[-2px] inline-flex"><DeviceIcon device={u.lastSeenDevice} /></span>}</p>
              <p className={`text-xs truncate ${c.faint}`}>{u.email}{u.username ? ` · @${u.username}` : ""}</p>
            </div>
          </button>
        </td>
        <td className="py-3.5 pr-4">
          <Pill tone={u.premiumActive ? "gold" : "slate"}>{u.premiumActive ? <><Crown size={11} /> {currentPlanLabel(u.planLabel) || "Premium"}</> : "Basic"}</Pill>
          {u.premiumActive && <p className={`text-[11px] mt-1 ${c.faint}`}>{u.premiumUntil ? `jusqu'au ${dateOnly(u.premiumUntil)}` : "sans expiration"}</p>}
          {u.lastPaidAt && <p className="text-[11px] mt-0.5 font-semibold text-emerald-600" title={`${u.paymentCount} paiement${u.paymentCount > 1 ? "s" : ""} — détail dans ⚙`}>payé le {dateOnly(u.lastPaidAt)}</p>}
        </td>
        <td className="py-3.5 pr-4"><CountryCell u={u} /></td>
        <td className="py-3.5 pr-4">{u.owner ? <Pill tone="amber"><Shield size={11} /> Owner</Pill> : u.admin ? <Pill tone="red"><Shield size={11} /> Admin</Pill> : u.moderator ? <Pill tone="green"><BadgeCheck size={11} /> Validateur</Pill> : <span className={`text-xs ${c.faint}`}>—</span>}</td>
        <td className={`py-3.5 pr-4 text-xs ${c.sub}`}>{dateOnly(u.createdAt)}</td>
        {/* Latest of the last visit (presence ping) and the last sign-in:
            sessions persist, so a returning candidate rarely signs in again
            and last_sign_in_at alone stays stuck at the sign-up time. */}
        <td className={`py-3.5 pr-4 text-xs ${c.sub}`} title={u.lastSignInAt ? `Dernière authentification : ${when(u.lastSignInAt)}` : undefined}>
          {when([u.lastSeenAt, u.lastSignInAt].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null)}
        </td>
        <td className="py-3.5">
          <button onClick={onToggle} aria-expanded={open} aria-label={`Gérer ${u.email}`} className={`p-2 rounded-xl ${open ? "bg-blue-600/10 text-blue-600" : `${c.hoverSoft} ${c.sub}`}`}><Settings2 size={15} /></button>
        </td>
      </tr>
      {open && (
        <tr className={`border-t ${c.border}`}>
          <td colSpan={7} className="py-3">
            <UserInsights u={u} />
            <div className="flex items-center gap-2 flex-wrap">
              {PAID_PLANS.map((p) => planButton(u, p))}
              {/* Prolonger ADDS to what is left; the plan buttons above restart
                  the window from today. Using those to grant a few extra days
                  would throw away the remainder of a pass the user paid for. */}
              <span className={`inline-flex items-center gap-1.5 pl-2 ml-1 border-l ${c.border}`}>
                <span className={`text-[11px] font-semibold ${c.faint}`}>Prolonger</span>
                {EXTEND_DAYS.map((d) => (
                  <Btn key={d} small variant="ghost" disabled={busy}
                    onClick={() => act({ action: "extend-access", userId: u.id, days: d }, `${u.email} prolongé de ${d} jours.`)}
                    title={u.premiumActive
                      ? `Ajoute ${d} jours à l'accès en cours${u.planLabel ? ` (${currentPlanLabel(u.planLabel)} conservé)` : ""}`
                      : `Ouvre un accès Starter de ${d} jours à partir d'aujourd'hui`}>
                    +{d} j
                  </Btn>
                ))}
              </span>
              {u.plan === "Premium" && (
                <Btn small variant="ghost" disabled={busy} icon={RotateCcw} onClick={() => act({ action: "set-plan", userId: u.id, plan: "Basic" }, `${u.email} repassé en Basic.`)}>Retirer Premium</Btn>
              )}
              {/* Only an Owner can promote/demote admins; an Owner account is never
                  demoted from here (owner assignment is service-role only). */}
              {canManageAdmins && !u.owner && (
                <Btn small variant="ghost" disabled={busy || isSelf} icon={UserCog}
                  onClick={() => act({ action: "set-role", userId: u.id, role: u.admin ? null : "admin" }, u.admin ? `Rôle admin retiré à ${u.email}.` : `${u.email} est maintenant admin.`)}
                  title={isSelf ? "Vous ne pouvez pas modifier votre propre rôle" : undefined}>
                  {u.admin ? "Retirer admin" : "Nommer admin"}
                </Btn>
              )}
              {/* Moderator = may approve DZD payment requests (its own
                  "Validation" page), nothing else. Not offered on an admin row:
                  it would silently demote them. */}
              {canManageAdmins && !u.owner && !u.admin && (
                <Btn small variant="ghost" disabled={busy || isSelf} icon={BadgeCheck}
                  onClick={() => act({ action: "set-role", userId: u.id, role: u.moderator ? null : "moderator" }, u.moderator ? `Rôle validateur retiré à ${u.email}.` : (d) => `${u.email} est maintenant le validateur${d?.replaced?.length ? ` (remplace ${d.replaced.join(", ")})` : ""}. Effectif à sa prochaine connexion.`)}
                  title={isSelf ? "Vous ne pouvez pas modifier votre propre rôle" : "Un seul validateur : le nommer retire le rôle au validateur actuel. Il peut uniquement approuver les demandes CCP / BaridiMob."}>
                  {u.moderator ? "Retirer validateur" : "Nommer validateur"}
                </Btn>
              )}
              <Btn small variant="ghost" disabled={busy} icon={Smartphone}
                onClick={() => act({ action: "reset-sessions", userId: u.id }, `Appareils réinitialisés pour ${u.email}.`)}
                title="Libère tous les créneaux d'appareils (débloque un compte verrouillé hors de ses appareils)">
                Réinitialiser les appareils
              </Btn>
              {/* Ends the account's live sessions. Disabled on your own row: it
                  would sign you out of this panel mid-action. */}
              <Btn small variant="ghost" disabled={busy || isSelf} icon={LogOut}
                onClick={() => act({ action: "disconnect", userId: u.id }, `${u.email} déconnecté de tous ses appareils.`)}
                title={isSelf ? "Vous ne pouvez pas vous déconnecter depuis ce panneau" : "Ferme la session sur tous ses appareils (sous 45 s ; il peut se reconnecter ensuite)"}>
                Déconnecter
              </Btn>
              {confirming ? (
                <span className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-rose-600">Supprimer définitivement ce compte et toutes ses données ?</span>
                  <Btn small variant="ghost" className="text-rose-600" disabled={busy} icon={Trash2} onClick={() => act({ action: "delete", userId: u.id }, `Compte ${u.email} supprimé.`)}>Confirmer</Btn>
                  <Btn small variant="ghost" disabled={busy} onClick={onCancelDelete}>Annuler</Btn>
                </span>
              ) : (
                <Btn small variant="ghost" className="text-rose-600" disabled={busy || !canDelete} icon={Trash2} onClick={onConfirmDelete}
                  title={deleteBlockedReason || undefined}>Supprimer</Btn>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/* ------------------------------- promo codes ------------------------------ */

const DURATION_LABELS = { once: "Premier paiement", repeating: "mois", forever: "Tous les paiements" };
const promoDuration = (p) =>
  p.duration === "repeating" ? `${p.durationInMonths} ${DURATION_LABELS.repeating}` : DURATION_LABELS[p.duration] || p.duration;

const EMPTY_PROMO_FORM = { code: "", type: "percent", value: "", duration: "once", months: "3", maxRedemptions: "", expiresAt: "" };

function PromosTab() {
  const { c, notify } = useApp();
  const [codes, setCodes] = useState(null);
  const [state, setState] = useState("loading");
  const [form, setForm] = useState(EMPTY_PROMO_FORM);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  // Id of the row awaiting a delete confirmation; only ever one at a time.
  const [confirmingId, setConfirmingId] = useState(null);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setFormError(""); };
  const inp = `px-3.5 py-2.5 rounded-2xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;

  const load = () => {
    listPromoCodes().then((r) => {
      if (r.ok) { setCodes(r.data.codes); setState("ready"); }
      else setState(r.unavailable ? "unavailable" : "error");
    });
  };
  useEffect(load, []);

  const create = async () => {
    if (!form.code.trim()) return setFormError("Indiquez le code (ex. : BIENVENUE20).");
    if (!(Number(form.value) > 0)) return setFormError(form.type === "percent" ? "Indiquez le pourcentage de rabais." : "Indiquez le montant du rabais en dollars US.");
    setBusy(true);
    const r = await createPromoCode({
      code: form.code.trim().toUpperCase(),
      ...(form.type === "percent" ? { percentOff: Number(form.value) } : { amountOff: Number(form.value) }),
      duration: form.duration,
      durationInMonths: form.duration === "repeating" ? Number(form.months) : null,
      maxRedemptions: Number(form.maxRedemptions) || null,
      expiresAt: form.expiresAt ? `${form.expiresAt}T23:59:59` : null,
    });
    setBusy(false);
    if (!r.ok) return setFormError(r.error || "Création refusée.");
    notify(`Code ${r.data.code.code} créé.`);
    setForm(EMPTY_PROMO_FORM);
    load();
  };

  const toggle = async (p) => {
    setBusy(true);
    const r = await togglePromoCode(p.id, !p.active);
    setBusy(false);
    if (!r.ok) return notify(r.error || "Action refusée.");
    notify(p.active ? `Code ${p.code} désactivé.` : `Code ${p.code} réactivé.`);
    load();
  };

  const remove = async (p) => {
    setBusy(true);
    const r = await deletePromoCode(p.id);
    setBusy(false);
    setConfirmingId(null);
    if (!r.ok) return notify(r.error || "Suppression refusée.");
    notify(`Code ${p.code} supprimé.`);
    load();
  };

  if (state === "unavailable") {
    return <UnavailableCard>La gestion des codes promo passe par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger les codes promo. Vérifiez la clé Stripe et réessayez.</UnavailableCard>;

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>Créer un code promo</h3>
        <p className={`text-sm mb-5 ${c.sub}`}>Le code est créé dans Stripe (coupon + code promotionnel) : limites d'utilisation et expiration sont appliquées par Stripe au moment du paiement. Les clients l'entrent sur la page Tarifs ou directement sur la page de paiement Stripe.</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="promo-code">Code</label>
            <input id="promo-code" value={form.code} onChange={set("code")} placeholder="BIENVENUE20" className={`w-full font-mono2 ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="promo-value">Rabais</label>
            <div className="flex gap-2">
              <input id="promo-value" type="number" min="1" value={form.value} onChange={set("value")} placeholder={form.type === "percent" ? "20" : "5"} className={`w-full ${inp}`} />
              <select value={form.type} onChange={set("type")} aria-label="Type de rabais" className={inp}>
                <option value="percent">%</option>
                <option value="amount">$ USD</option>
              </select>
            </div>
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="promo-duration">S'applique sur</label>
            <div className="flex gap-2">
              <select id="promo-duration" value={form.duration} onChange={set("duration")} className={`w-full ${inp}`}>
                <option value="once">Le premier paiement</option>
                <option value="repeating">Plusieurs mois</option>
                <option value="forever">Tous les paiements</option>
              </select>
              {form.duration === "repeating" && (
                <input type="number" min="1" max="36" value={form.months} onChange={set("months")} aria-label="Nombre de mois" className={`w-20 ${inp}`} />
              )}
            </div>
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="promo-max">Limite d'utilisations <span className="normal-case font-medium">(optionnel)</span></label>
            <input id="promo-max" type="number" min="1" value={form.maxRedemptions} onChange={set("maxRedemptions")} placeholder="Illimité" className={`w-full ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="promo-exp">Expire le <span className="normal-case font-medium">(optionnel)</span></label>
            <input id="promo-exp" type="date" value={form.expiresAt} onChange={set("expiresAt")} className={`w-full ${inp}`} />
          </div>
          <div className="flex items-end">
            <Btn icon={Plus} disabled={busy} onClick={create} className="w-full">{busy ? "Création…" : "Créer le code"}</Btn>
          </div>
        </div>
        {formError && <p className="mt-3 text-sm text-rose-600 flex items-center gap-1.5"><XCircle size={15} /> {formError}</p>}
      </Card>

      <Card className="p-6 overflow-x-auto">
        <h3 className={`font-display font-bold mb-4 ${c.text}`}>Codes existants</h3>
        {state === "loading" || codes === null ? (
          <SkeletonRows n={4} className="h-10" />
        ) : codes.length === 0 ? (
          <EmptyState icon={Ticket} title="Aucun code promo pour l'instant" sub="Créez-en un ci-dessus — il sera utilisable immédiatement sur la page Tarifs." />
        ) : (
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className={`text-left text-xs uppercase tracking-wider ${c.faint}`}>
                <th className="pb-3 pr-4 font-semibold">Code</th>
                <th className="pb-3 pr-4 font-semibold">Rabais</th>
                <th className="pb-3 pr-4 font-semibold">S'applique sur</th>
                <th className="pb-3 pr-4 font-semibold">Utilisations</th>
                <th className="pb-3 pr-4 font-semibold">Expire</th>
                <th className="pb-3 pr-4 font-semibold">Statut</th>
                <th className="pb-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((p) => (
                <tr key={p.id} className={`border-t ${c.border}`}>
                  <td className={`py-3 pr-4 font-mono2 font-semibold ${c.text}`}>{p.code}</td>
                  <td className="py-3 pr-4"><Pill tone="blue">{promoLabel(p)}</Pill></td>
                  <td className={`py-3 pr-4 text-xs ${c.sub}`}>{promoDuration(p)}</td>
                  <td className={`py-3 pr-4 text-xs font-mono2 ${c.sub}`}>{p.timesRedeemed}{p.maxRedemptions ? ` / ${p.maxRedemptions}` : ""}</td>
                  <td className={`py-3 pr-4 text-xs ${c.sub}`}>{p.expiresAt ? dateOnly(p.expiresAt) : "—"}</td>
                  <td className="py-3 pr-4"><Pill tone={p.active ? "green" : "slate"}>{p.active ? "Actif" : "Inactif"}</Pill></td>
                  <td className="py-3">
                    {confirmingId === p.id ? (
                      <span className="flex items-center gap-2">
                        {/* Deleting drops the code's Stripe coupon: it can never be
                            reissued under the same history, so say so plainly. */}
                        <span className="text-xs font-semibold text-rose-600">Supprimer définitivement ce code ?</span>
                        <Btn small variant="ghost" className="text-rose-600" disabled={busy} icon={Trash2} onClick={() => remove(p)}>Confirmer</Btn>
                        <Btn small variant="ghost" disabled={busy} onClick={() => setConfirmingId(null)}>Annuler</Btn>
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Btn small variant="ghost" disabled={busy} className={p.active ? "text-rose-600" : ""} onClick={() => toggle(p)}>
                          {p.active ? "Désactiver" : "Réactiver"}
                        </Btn>
                        <Btn small variant="ghost" className="text-rose-600" disabled={busy} icon={Trash2} onClick={() => setConfirmingId(p.id)}
                          title="Suppression définitive — pour une pause réversible, utilisez Désactiver">
                          Supprimer
                        </Btn>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

const EMPTY_GIFT_FORM = { planSlug: PAID_PLANS[0]?.slug || "", maxRedemptions: "", days: "", code: "", note: "", expiresAt: "" };

// Builds the shareable URL for a gift code — the landing page reads it back
// via the `?gift=` param (see AppProvider's capture effect) and stashes it
// for redemption the moment the visitor has an account.
const giftUrl = (code) => `${window.location.origin}/?gift=${code}`;

function GiftLinksTab() {
  const { c, notify } = useApp();
  const [links, setLinks] = useState(null);
  const [state, setState] = useState("loading");
  const [form, setForm] = useState(EMPTY_GIFT_FORM);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setFormError(""); };
  const inp = `px-3.5 py-2.5 rounded-2xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const selectedPlan = PAID_PLANS.find((p) => p.slug === form.planSlug);

  const load = () => {
    listGiftLinks().then((r) => {
      if (r.ok) { setLinks(r.data.links); setState("ready"); }
      else setState(r.unavailable ? "unavailable" : "error");
    });
  };
  useEffect(load, []);

  const create = async () => {
    if (!form.planSlug) return setFormError("Choisissez le forfait offert.");
    if (!(Number(form.maxRedemptions) > 0)) return setFormError("Indiquez pour combien de comptes ce lien est valable.");
    setBusy(true);
    const r = await createGiftLink({
      planSlug: form.planSlug,
      maxRedemptions: Number(form.maxRedemptions),
      days: form.days ? Number(form.days) : null,
      code: form.code.trim().toUpperCase() || undefined,
      note: form.note.trim() || null,
      expiresAt: form.expiresAt ? `${form.expiresAt}T23:59:59` : null,
    });
    setBusy(false);
    if (!r.ok) return setFormError(r.error || "Création refusée.");
    notify(`Lien ${r.data.link.code} créé.`);
    setForm(EMPTY_GIFT_FORM);
    load();
  };

  const copy = async (link) => {
    try {
      await navigator.clipboard.writeText(giftUrl(link.code));
      notify("Lien copié dans le presse-papiers.");
    } catch {
      notify(giftUrl(link.code));
    }
  };

  const toggle = async (link) => {
    setBusy(true);
    const r = await toggleGiftLink(link.id, !link.active);
    setBusy(false);
    if (!r.ok) return notify(r.error || "Action refusée.");
    notify(link.active ? `Lien ${link.code} désactivé.` : `Lien ${link.code} réactivé.`);
    load();
  };

  const remove = async (link) => {
    setBusy(true);
    const r = await deleteGiftLink(link.id);
    setBusy(false);
    setConfirmingId(null);
    if (!r.ok) return notify(r.error || "Suppression refusée.");
    notify(`Lien ${link.code} supprimé.`);
    load();
  };

  if (state === "unavailable") {
    return <UnavailableCard>La gestion des liens cadeaux passe par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger les liens cadeaux. Vérifiez que la migration 20260914_gift_links.sql a été appliquée.</UnavailableCard>;

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>Créer un lien cadeau</h3>
        <p className={`text-sm mb-5 ${c.sub}`}>
          Partagez le lien sur les réseaux sociaux : quiconque l'ouvre et crée un compte (ou en a déjà un) reçoit le
          forfait choisi gratuitement, aucun paiement requis — jusqu'à ce que le nombre de comptes fixé soit atteint.
          La durée suit celle du forfait sauf si vous la personnalisez ci-dessous. Un compte ne peut utiliser qu'un
          seul lien cadeau, une seule fois.
        </p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-plan">Forfait offert</label>
            <select id="gift-plan" value={form.planSlug} onChange={set("planSlug")} className={`w-full ${inp}`}>
              {PAID_PLANS.map((p) => <option key={p.slug} value={p.slug}>{p.name} — {p.days} jours</option>)}
            </select>
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-max">Valable pour</label>
            <input id="gift-max" type="number" min="1" value={form.maxRedemptions} onChange={set("maxRedemptions")} placeholder="Nombre de comptes" className={`w-full ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-days">Durée <span className="normal-case font-medium">(optionnel)</span></label>
            <input id="gift-days" type="number" min="1" max="3650" value={form.days} onChange={set("days")} placeholder={selectedPlan ? `${selectedPlan.days} jours (défaut)` : "jours"} className={`w-full ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-code">Code <span className="normal-case font-medium">(optionnel, sinon généré)</span></label>
            <input id="gift-code" value={form.code} onChange={set("code")} placeholder="INSTAGRAM2026" className={`w-full font-mono2 ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-note">Note <span className="normal-case font-medium">(usage interne, optionnel)</span></label>
            <input id="gift-note" value={form.note} onChange={set("note")} placeholder="Campagne Instagram sept." className={`w-full ${inp}`} />
          </div>
          <div>
            <label className={`block text-xs font-bold uppercase tracking-wide mb-1.5 ${c.sub}`} htmlFor="gift-exp">Expire le <span className="normal-case font-medium">(optionnel)</span></label>
            <input id="gift-exp" type="date" value={form.expiresAt} onChange={set("expiresAt")} className={`w-full ${inp}`} />
          </div>
          <div className="flex items-end">
            <Btn icon={Plus} disabled={busy} onClick={create} className="w-full">{busy ? "Création…" : "Créer le lien"}</Btn>
          </div>
        </div>
        {formError && <p className="mt-3 text-sm text-rose-600 flex items-center gap-1.5"><XCircle size={15} /> {formError}</p>}
      </Card>

      <Card className="p-6 overflow-x-auto">
        <h3 className={`font-display font-bold mb-4 ${c.text}`}>Liens existants</h3>
        {state === "loading" || links === null ? (
          <SkeletonRows n={4} className="h-10" />
        ) : links.length === 0 ? (
          <EmptyState icon={Gift} title="Aucun lien cadeau pour l'instant" sub="Créez-en un ci-dessus — il sera utilisable immédiatement." />
        ) : (
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className={`text-left text-xs uppercase tracking-wider ${c.faint}`}>
                <th className="pb-3 pr-4 font-semibold">Code</th>
                <th className="pb-3 pr-4 font-semibold">Offre</th>
                <th className="pb-3 pr-4 font-semibold">Comptes</th>
                <th className="pb-3 pr-4 font-semibold">Note</th>
                <th className="pb-3 pr-4 font-semibold">Expire</th>
                <th className="pb-3 pr-4 font-semibold">Statut</th>
                <th className="pb-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {links.map((g) => {
                const exhausted = g.timesRedeemed >= g.maxRedemptions;
                return (
                  <tr key={g.id} className={`border-t ${c.border}`}>
                    <td className={`py-3 pr-4 font-mono2 font-semibold ${c.text}`}>{g.code}</td>
                    <td className="py-3 pr-4">
                      <Pill tone="blue">{g.planLabel}</Pill>
                      <span className={`ml-1.5 text-xs font-mono2 ${c.faint}`}>{g.effectiveDays} j.{g.days ? " (perso.)" : ""}</span>
                    </td>
                    <td className={`py-3 pr-4 text-xs font-mono2 ${exhausted ? "text-amber-600" : c.sub}`}>{g.timesRedeemed} / {g.maxRedemptions}</td>
                    <td className={`py-3 pr-4 text-xs truncate max-w-[160px] ${c.sub}`} title={g.note || ""}>{g.note || "—"}</td>
                    <td className={`py-3 pr-4 text-xs ${c.sub}`}>{g.expiresAt ? dateOnly(g.expiresAt) : "—"}</td>
                    <td className="py-3 pr-4">
                      <Pill tone={!g.active ? "slate" : exhausted ? "amber" : "green"}>
                        {!g.active ? "Inactif" : exhausted ? "Épuisé" : "Actif"}
                      </Pill>
                    </td>
                    <td className="py-3">
                      {confirmingId === g.id ? (
                        <span className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-rose-600">Supprimer définitivement ce lien ?</span>
                          <Btn small variant="ghost" className="text-rose-600" disabled={busy} icon={Trash2} onClick={() => remove(g)}>Confirmer</Btn>
                          <Btn small variant="ghost" disabled={busy} onClick={() => setConfirmingId(null)}>Annuler</Btn>
                        </span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <Btn small variant="ghost" icon={Copy} onClick={() => copy(g)}>Copier</Btn>
                          <Btn small variant="ghost" disabled={busy} className={g.active ? "text-rose-600" : ""} onClick={() => toggle(g)}>
                            {g.active ? "Désactiver" : "Réactiver"}
                          </Btn>
                          <Btn small variant="ghost" className="text-rose-600" disabled={busy} icon={Trash2} onClick={() => setConfirmingId(g.id)}
                            title="Suppression définitive — pour une pause réversible, utilisez Désactiver">
                            Supprimer
                          </Btn>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- usage --------------------------------- */

const fmtBytes = (n) => {
  if (n == null) return "—";
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} Mo`;
  return `${Math.round(n / 1e3)} ko`;
};
const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : String(n ?? 0));

// Supabase PRO plan allowances — what the subscription includes before usage
// is billed on top, not a hard stop. Shown as denominators only; nothing here
// gates anything. Update if the plan changes again.
const TOKENS_PER_ANALYSIS = 2016;

const SUPABASE_LIMITS = { dbBytes: 8e9, storageBytes: 100e9, mau: 100000 };

function TopAiUsers({ rows, unit }) {
  const { c } = useApp();
  if (!rows || rows.length === 0) {
    return <p className={`text-sm py-4 text-center ${c.faint}`}>Aucun appel sur la période.</p>;
  }
  return (
    <div className="space-y-1">
      {rows.map((u) => (
        <div key={u.email} className={`flex items-center justify-between px-3 py-2 rounded-xl ${c.hoverSoft}`}>
          <span className={`text-sm truncate ${c.text}`}>{u.email}</span>
          <span className={`text-xs font-mono2 shrink-0 ${c.sub}`}>
            {u.calls} appel{u.calls > 1 ? "s" : ""} · {fmtTokens(u.units)} {unit}
          </span>
        </div>
      ))}
    </div>
  );
}

// "12 appels refusés" told an admin that something was wrong and nothing about
// what to do. This panel answers the two questions that follow: refusé À QUI,
// et POURQUOI. Both come straight from ai_usage_log — the user behind the call
// and the status Groq answered with, plus Groq's own sentence when the row is
// recent enough to have one.
function FailureBreakdown({ reasons, recent, affected24h }) {
  const { c } = useApp();
  if (!reasons?.length) {
    return <p className={`text-sm py-4 text-center ${c.faint}`}>Aucun appel refusé sur 30 jours.</p>;
  }
  const time = (iso) =>
    new Date(iso).toLocaleString("fr-CA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <div className="space-y-2 mb-6">
        {reasons.map((r) => (
          <div key={r.status} className={`p-3 rounded-2xl border ${c.border}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="flex items-center gap-2">
                <Pill tone={r.tone}>{r.label}</Pill>
                <span className={`text-xs font-mono2 ${c.faint}`}>HTTP {r.status || "—"}</span>
              </span>
              <span className={`text-xs font-mono2 ${c.sub}`}>
                {r.count24h > 0 && <strong className="text-rose-600">{r.count24h} en 24 h</strong>}
                {r.count24h > 0 && " · "}
                {r.count30d} sur 30 j
              </span>
            </div>
            <p className={`text-xs mt-1.5 ${c.sub}`}>{r.hint}</p>
          </div>
        ))}
      </div>

      <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>
        Derniers refus — qui et pourquoi
        {affected24h > 0 && <span className="ml-2 normal-case tracking-normal font-medium text-rose-600">{affectedLabel(affected24h)}</span>}
      </p>
      <div className="space-y-1">
        {recent.map((f, i) => (
          <div key={i} className={`px-3 py-2 rounded-xl ${c.hoverSoft}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              {/* Unattributed = the request failed before we knew who was
                  calling. Saying so beats inventing a name for the row. */}
              <span className={`text-sm truncate ${f.email ? c.text : c.faint}`}>
                {f.email || "Utilisateur non identifié"}
              </span>
              <span className={`text-xs font-mono2 shrink-0 ${c.faint}`}>{time(f.at)}</span>
            </div>
            <p className={`text-xs mt-0.5 ${c.sub}`}>
              {f.label}
              {f.model && <> · <span className="font-mono2">{f.model.replace("openai/", "")}</span></>}
              {f.endpoint && <> · {f.endpoint}</>}
            </p>
            {/* Groq's verbatim answer: it names the exhausted bucket and the
                wait. Absent on rows logged before the error_detail migration. */}
            {f.detail && <p className={`text-xs mt-1 font-mono2 break-words ${c.faint}`}>{f.detail}</p>}
            <ContextFacts facts={f.facts} />
            {/* The direct answer to "did this candidate get stuck, or did the
                retry just work" — a successful grading call for the same
                person on the same endpoint, shortly after this refusal. */}
            {f.resolvedAt && (
              <p className="text-xs mt-1 flex items-center gap-1 text-emerald-600">
                <Check size={12} /> Analyse obtenue à {time(f.resolvedAt)} — probablement résolu par une nouvelle tentative.
              </p>
            )}
            {/* What the candidate actually wrote, pulled out of the request so
                it doesn't take reading raw JSON to check. Absent on a
                transcription refusal (no text was ever produced) or on rows
                from before the error_request migration. */}
            <CandidateInput text={f.candidateText} />
            {/* What WE sent, next to what Groq said back above. Absent on rows
                logged before the error_request migration. */}
            <RequestSnapshot request={f.request} />
          </div>
        ))}
      </div>
    </>
  );
}

// The situation around one failure (api/_lib/admin/usage.js → contextFacts):
// plan, tâche, device and browser, recording size, what the candidate was
// shown, whether their analysis was handed back. One chip each, so a row can
// be read in a glance. Absent on rows from before error_context existed.
function ContextFacts({ facts }) {
  const { c } = useApp();
  if (!facts?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {facts.map((fact, i) => (
        <span key={i} className={`text-[11px] px-2 py-0.5 rounded-full border ${c.border} ${c.sub}`}>{fact}</span>
      ))}
    </div>
  );
}

// Problems AROUND an analysis rather than inside Groq: a silent microphone, a
// connection lost, a function cut off by its time limit, a bug of ours. Kept
// apart from Groq's refusals (and out of every Groq figure), because the
// action is different — help the candidate or fix our code, not wait for a
// quota. The "appareil" ones are reported by the candidate's own browser:
// without that report, nothing of them would exist anywhere.
function IncidentBreakdown({ reasons, recent }) {
  const { c } = useApp();
  if (!reasons?.length) {
    return <p className={`text-sm py-4 text-center ${c.faint}`}>Aucun incident sur 30 jours.</p>;
  }
  const time = (iso) =>
    new Date(iso).toLocaleString("fr-CA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <div className="space-y-2 mb-6">
        {reasons.map((r) => (
          <div key={r.label} className={`p-3 rounded-2xl border ${c.border}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <Pill tone={r.tone}>{r.label}</Pill>
              <span className={`text-xs font-mono2 ${c.sub}`}>
                {r.count24h > 0 && <strong className="text-rose-600">{r.count24h} en 24 h</strong>}
                {r.count24h > 0 && " · "}
                {r.count30d} sur 30 j
              </span>
            </div>
            <p className={`text-xs mt-1.5 ${c.sub}`}>{r.hint}</p>
          </div>
        ))}
      </div>
      <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Derniers incidents — qui et dans quelle situation</p>
      <div className="space-y-1">
        {recent.map((f, i) => (
          <div key={i} className={`px-3 py-2 rounded-xl ${c.hoverSoft}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className={`text-sm truncate ${f.email ? c.text : c.faint}`}>{f.email || "Utilisateur non identifié"}</span>
              <span className={`text-xs font-mono2 shrink-0 ${c.faint}`}>{time(f.at)}</span>
            </div>
            <p className={`text-xs mt-0.5 ${c.sub}`}>
              {f.label}
              {f.status ? <> · <span className="font-mono2">HTTP {f.status}</span></> : null}
              {f.endpoint && <> · {f.endpoint}</>}
            </p>
            {f.detail && <p className={`text-xs mt-1 font-mono2 break-words whitespace-pre-wrap ${c.faint}`}>{f.detail}</p>}
            <ContextFacts facts={f.facts} />
            {f.resolvedAt ? (
              <p className="text-xs mt-1 flex items-center gap-1 text-emerald-600">
                <Check size={12} /> Analyse obtenue à {time(f.resolvedAt)} — le candidat a pu reprendre.
              </p>
            ) : (
              <p className="text-xs mt-1 text-amber-600">Aucune analyse obtenue dans les 2 h suivantes — candidat peut-être bloqué.</p>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

const affectedLabel = (n) => `${n} candidat${n > 1 ? "s" : ""} touché${n > 1 ? "s" : ""} en 24 h`;

// What the candidate actually submitted, extracted from the stored request
// rather than left for an admin to dig out of the raw JSON below (which also
// carries the full grading system prompt — the same every time and of no
// diagnostic value repeated per row). This is the direct answer to "did they
// write something reasonable, or was the refusal beside the point anyway".
function CandidateInput({ text }) {
  const { c } = useApp();
  if (!text) return null;
  return (
    <details className="mt-1.5 group">
      <summary className="text-xs font-semibold text-blue-600 cursor-pointer select-none list-none flex items-center gap-1">
        <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
        Voir ce que le candidat a envoyé
      </summary>
      <p className={`mt-1.5 p-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap break-words ${c.tint} ${c.text}`}>{text}</p>
    </details>
  );
}

// The exact request a refused call sent to Groq — model, messages (system
// prompt and any per-model calibration included, exactly as sent) for a chat
// call, or mime/size/filename only for a transcription (never the audio
// itself). Collapsed by default so the failure list stays scannable; the
// point of keeping this at all is to let an admin reproduce or diagnose a
// SPECIFIC refusal without guessing at what the call must have looked like.
function RequestSnapshot({ request }) {
  const { c } = useApp();
  if (!request) return null;
  return (
    <details className="mt-1.5 group">
      <summary className="text-xs font-semibold text-blue-600 cursor-pointer select-none list-none flex items-center gap-1">
        <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
        Voir la requête envoyée à Groq
      </summary>
      <pre className={`mt-1.5 p-2.5 rounded-xl text-xs overflow-x-auto whitespace-pre-wrap break-words ${c.tint} ${c.faint}`}>
        {JSON.stringify(request, null, 2)}
      </pre>
    </details>
  );
}

function LimitBar({ label, used, limit, format }) {
  const { c } = useApp();
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className={`font-medium ${c.sub}`}>{label}</span>
        <span className={`font-mono2 font-semibold ${pct >= 90 ? "text-rose-600" : pct >= 70 ? "text-amber-600" : c.text}`}>
          {format(used)} / {format(limit)} · {pct} %
        </span>
      </div>
      <ProgressBar pct={pct} tone={pct >= 70 ? "blue" : "grad"} />
    </div>
  );
}

function UsageTab() {
  const { c } = useApp();
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    fetchAdminUsage().then((r) => {
      if (r.ok) { setData(r.data); setState("ready"); }
      else setState(r.unavailable ? "unavailable" : "error");
    });
  }, []);

  if (state === "loading") {
    return (
      <div className="space-y-4">
        <Card className="p-6"><Skeleton className="h-5 w-64 mb-5" /><SkeletonRows n={3} className="h-8" /></Card>
        <Card className="p-6"><Skeleton className="h-5 w-64 mb-5" /><SkeletonRows n={3} className="h-8" /></Card>
      </div>
    );
  }
  if (state === "unavailable") {
    return <UnavailableCard>Le suivi d'utilisation passe par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger l'utilisation. Réessayez.</UnavailableCard>;

  const { ai, platform, mau } = data;
  const storageTotal = platform ? (platform.storage || []).reduce((s, b) => s + (b.bytes || 0), 0) : null;

  return (
    <div className="space-y-4">
      {ai?.saturated > 0 && (
        <Card className="p-5 border-2 border-rose-500/50">
          <p className={`font-semibold ${c.text}`}>Le service IA refuse des analyses en ce moment</p>
          <p className={`mt-1 text-sm ${c.sub}`}>
            {ai.saturated} appel{ai.saturated > 1 ? "s" : ""} rejeté{ai.saturated > 1 ? "s" : ""} pour dépassement de quota dans la dernière heure
            {ai.affectedUsers24h > 0 && <> — {affectedLabel(ai.affectedUsers24h)}</>}.
            La limite de Groq est glissante sur 24 h : elle se libère progressivement, sans attendre minuit.{" "}
            <a href="https://console.groq.com/settings/billing" target="_blank" rel="noreferrer" className="font-semibold text-blue-600 hover:underline">
              Relever la limite
            </a>
          </p>
        </Card>
      )}

      {/* ── Consommation Groq et plafonds ── */}
      {ai?.windows && (
        <Card className="p-6">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
            <h3 className={`font-display font-bold ${c.text}`}>Groq — consommation et plafonds</h3>
            <a href="https://console.groq.com/settings/limits" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
              Plafonds du compte <ExternalLink size={12} />
            </a>
          </div>
          <p className={`text-sm mb-5 ${c.sub}`}>
            Le plafond de Groq est <strong className={c.text}>glissant sur 24 h</strong> : il se libère progressivement, il n'attend pas minuit.
            Seule la fenêtre de 24 h a donc un plafond ; 7 et 30 jours servent à voir la tendance.
          </p>

          <div className="grid sm:grid-cols-3 gap-4 mb-6">
            {ai.windows.map((w) => (
              <div key={w.days} className={`p-4 rounded-2xl border ${c.border}`}>
                <p className={`text-xs font-bold uppercase tracking-wider ${c.faint}`}>
                  {w.days === 1 ? "24 heures" : `${w.days} jours`}
                </p>
                <p className="font-display font-extrabold text-2xl mt-1 grad-text">{fmtTokens(w.tokens)}</p>
                <p className={`text-sm ${c.text}`}>jetons · {w.calls} appel{w.calls > 1 ? "s" : ""}</p>
                {w.failures > 0 && <p className="text-xs mt-0.5 text-rose-600">{w.failures} refusé{w.failures > 1 ? "s" : ""}</p>}
              </div>
            ))}
          </div>

          {/* Per bucket, because the chain is only as deep as its buckets: one at
              100% is one the fallback has already moved past, which a single
              total would hide. */}
          <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Par modèle — 24 h glissantes</p>
          <div className="space-y-4">
            {ai.buckets.map((b) => (
              <LimitBar
                key={b.model}
                label={`${b.model.replace("openai/", "")} · ${b.calls} appel${b.calls > 1 ? "s" : ""}`}
                used={b.tokens}
                limit={b.limit}
                format={fmtTokens}
              />
            ))}
          </div>

          {(() => {
            const left = ai.buckets.reduce((n, b) => n + Math.max(0, b.limit - b.tokens), 0);
            return (
              <p className={`mt-5 text-sm ${c.sub}`}>
                Reste environ <strong className={c.text}>{Math.floor(left / TOKENS_PER_ANALYSIS)} analyses</strong> d'expression écrite
                sur les 24 prochaines heures ({fmtTokens(left)} jetons disponibles).
              </p>
            );
          })()}
        </Card>
      )}

      {/* ── IA (Groq) ── */}
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>IA — Groq (30 derniers jours)</h3>
          <a href="https://console.groq.com/settings/billing" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
            Facturation exacte sur console.groq.com <ExternalLink size={12} />
          </a>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>Corrections écrites et transcriptions audio, journalisées par la plateforme (Groq n'expose pas d'API d'utilisation). La synthèse vocale est comptée à part, ci-dessous.</p>
        {!ai ? (
          <p className={`text-sm py-4 text-center ${c.faint}`}>Aucune donnée — appliquez la migration <span className="font-mono2">20260715_usage_tracking.sql</span> ; les appels seront comptés à partir de là.</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {[
                [ai.calls30d, "Appels IA (30 j)", ai.calls7d > 0 ? `${ai.calls7d} ces 7 derniers jours` : null],
                [fmtTokens(ai.promptTokens30d), "Jetons d'entrée", null],
                [fmtTokens(ai.completionTokens30d), "Jetons de sortie", null],
                [ai.transcriptions30d, "Transcriptions audio", `${fmtBytes(ai.audioBytes30d)} envoyés`],
                [ai.failures30d ?? 0, "Appels refusés (30 j)", ai.failures24h ? `${ai.failures24h} ces 24 dernières heures` : "quota, panne amont…"],
              ].map(([v, l, h]) => (
                <div key={l}>
                  <p className="font-display font-extrabold text-2xl grad-text">{v}</p>
                  <p className={`text-sm font-medium mt-0.5 ${c.text}`}>{l}</p>
                  {h && <p className={`text-xs mt-0.5 ${c.faint}`}>{h}</p>}
                </div>
              ))}
            </div>
            <div className="grid lg:grid-cols-2 gap-6">
              <div>
                <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Appels par jour — 14 jours</p>
                <DayBars days={ai.callsByDay} label="Appels IA par jour sur 14 jours" />
              </div>
              <div>
                <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Plus gros utilisateurs (30 j)</p>
                <TopAiUsers rows={ai.topUsers} unit="jetons" />
              </div>
            </div>
          </>
        )}
      </Card>

      {/* ── Appels refusés : à qui, et pourquoi ── */}
      {ai && (
        <Card className="p-6">
          <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>Appels refusés — à qui et pourquoi</h3>
          <p className={`text-sm mb-5 ${c.sub}`}>
            Un refus n'est pas une panne : le plus souvent, le plafond de Groq est atteint et l'analyse repartira seule.
            Ce qui compte est de savoir <strong className={c.text}>quels candidats</strong> ont été touchés,{" "}
            <strong className={c.text}>pour quelle raison</strong>, et <strong className={c.text}>s'ils ont fini par obtenir une analyse</strong> —
            chaque ligne peut afficher ce que le candidat a envoyé et si une tentative suivante a réussi.
          </p>
          <FailureBreakdown reasons={ai.failureReasons} recent={ai.recentFailures} affected24h={ai.affectedUsers24h} />
        </Card>
      )}

      {/* ── Incidents : micro, connexion, délai, bug — hors Groq ── */}
      {ai && (
        <Card className="p-6">
          <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>
            Incidents côté candidat ou serveur
            {ai.incidents24h > 0 && <span className="ml-2 text-sm font-semibold text-rose-600">{ai.incidents24h} en 24 h</span>}
          </h3>
          <p className={`text-sm mb-5 ${c.sub}`}>
            Ce que Groq ne voit pas : un <strong className={c.text}>micro silencieux</strong>, une <strong className={c.text}>connexion perdue</strong>,
            une analyse <strong className={c.text}>coupée par le délai de Vercel</strong>, ou une erreur de notre code. Chaque ligne dit qui, sur quel
            appareil et quel navigateur, ce qui était envoyé, le message affiché — et si le candidat a fini par obtenir son analyse.
          </p>
          <IncidentBreakdown reasons={ai.incidentReasons} recent={ai.recentIncidents || []} />
        </Card>
      )}

      {/* ── Azure (voix de l'examinateur) ── */}
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Voix — Azure Speech (30 derniers jours)</h3>
          <a href="https://portal.azure.com/#view/Microsoft_Azure_CostManagement/Menu/~/costanalysis" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
            Facturation exacte sur portal.azure.com <ExternalLink size={12} />
          </a>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>La voix de l'examinateur dans l'entretien de la tâche 2. Facturée au <strong className={c.text}>caractère</strong> synthétisé, sur un compte distinct de Groq.</p>
        {!ai?.azure ? (
          <p className={`text-sm py-4 text-center ${c.faint}`}>Aucune donnée — les synthèses vocales sont comptées à partir de la migration <span className="font-mono2">20260715_usage_tracking.sql</span>.</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-3 gap-4 mb-6">
              {[
                [ai.azure.calls30d, "Synthèses vocales (30 j)", ai.azure.calls7d > 0 ? `${ai.azure.calls7d} ces 7 derniers jours` : null],
                [fmtTokens(ai.azure.characters30d), "Caractères synthétisés", "l'unité facturée"],
                [fmtBytes(ai.azure.audioBytes30d), "Audio produit", null],
              ].map(([v, l, h]) => (
                <div key={l}>
                  <p className="font-display font-extrabold text-2xl grad-text">{v}</p>
                  <p className={`text-sm font-medium mt-0.5 ${c.text}`}>{l}</p>
                  {h && <p className={`text-xs mt-0.5 ${c.faint}`}>{h}</p>}
                </div>
              ))}
            </div>
            <div className="grid lg:grid-cols-2 gap-6">
              <div>
                <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Synthèses par jour — 14 jours</p>
                <DayBars days={ai.azure.callsByDay} label="Synthèses vocales par jour sur 14 jours" />
              </div>
              <div>
                <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Plus gros utilisateurs (30 j)</p>
                <TopAiUsers rows={ai.azure.topUsers} unit="caractères" />
              </div>
            </div>
          </>
        )}
      </Card>

      {/* ── Supabase ── */}
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Supabase — consommation du forfait</h3>
          <a href="https://supabase.com/dashboard/project/_/settings/billing/usage" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
            Détail complet (dont l'egress) sur supabase.com <ExternalLink size={12} />
          </a>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>Mesuré depuis la base elle-même. Les valeurs affichées en dénominateur sont ce que le forfait <strong className={c.text}>Pro</strong> comprend : les dépasser n'interrompt rien, la consommation supplémentaire est facturée à l'usage.</p>
        {!platform ? (
          <p className={`text-sm py-4 text-center ${c.faint}`}>Aucune donnée — appliquez la migration <span className="font-mono2">20260715_usage_tracking.sql</span> (fonction <span className="font-mono2">admin_platform_usage</span>).</p>
        ) : (
          <div className="space-y-5">
            <LimitBar label="Base de données" used={platform.db_bytes || 0} limit={SUPABASE_LIMITS.dbBytes} format={fmtBytes} />
            <LimitBar label="Stockage (tous les buckets)" used={storageTotal || 0} limit={SUPABASE_LIMITS.storageBytes} format={fmtBytes} />
            <LimitBar label="Utilisateurs actifs mensuels (MAU)" used={mau || 0} limit={SUPABASE_LIMITS.mau} format={(n) => String(Math.round(n))} />
            {(platform.storage || []).length > 0 && (
              <div>
                <p className={`text-xs font-bold uppercase tracking-wider mb-2 ${c.faint}`}>Stockage par bucket</p>
                {(platform.storage || []).map((b) => (
                  <div key={b.bucket} className={`flex items-center justify-between px-3 py-2 rounded-xl ${c.hoverSoft}`}>
                    <span className={`text-sm font-mono2 ${c.text}`}>{b.bucket}</span>
                    <span className={`text-xs font-mono2 ${c.sub}`}>{fmtBytes(b.bytes)} · {b.files} fichier{b.files > 1 ? "s" : ""}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- trafic -------------------------------- */

const fmtNum = (n) => (n == null ? "—" : Number(n).toLocaleString("fr-CA"));

// One ranked breakdown (top pages / referrers / countries / devices). Each row
// carries a page-views bar relative to the leader, so the shape reads at a
// glance without a separate chart.
function RankList({ icon: Icon, title, rows, emptyLabel, format = (l) => l }) {
  const { c } = useApp();
  const max = Math.max(1, ...rows.map((r) => r.pageviews));
  return (
    <Card className="p-6">
      <div className="flex items-center gap-2.5 mb-4">
        <span className="w-8 h-8 rounded-xl bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0"><Icon size={15} /></span>
        <h3 className={`font-display font-bold ${c.text}`}>{title}</h3>
      </div>
      {rows.length === 0 ? (
        <p className={`text-sm py-4 text-center ${c.faint}`}>Aucune donnée sur la période.</p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r, i) => (
            <div key={`${r.label ?? "—"}-${i}`}>
              <div className="flex items-center justify-between gap-3 text-sm mb-1">
                <span className={`truncate ${r.label ? c.text : c.faint}`}>{r.label ? format(r.label) : emptyLabel}</span>
                <span className={`font-mono2 text-xs shrink-0 ${c.sub}`}>{fmtNum(r.pageviews)} vue{r.pageviews > 1 ? "s" : ""} · {fmtNum(r.visitors)} visiteur{r.visitors > 1 ? "s" : ""}</span>
              </div>
              <ProgressBar pct={Math.round((r.pageviews / max) * 100)} tone="grad" />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// Click-throughs to the public channels, counted in our own database (see
// socialClicksService). Rendered outside VercelTraffic on purpose: that section
// bails out early when the Vercel token is missing or the serverless routes are
// absent in local `vite`, and these numbers come from Supabase, so they are
// available in exactly the cases where the Vercel half is not.
function SocialClicksCard() {
  const { c } = useApp();
  const [stats, setStats] = useState(null);
  const [days, setDays] = useState(30);

  useEffect(() => { setStats(null); getSocialClickStats(days).then(setStats); }, [days]);

  const rows = stats?.rows || [];
  const total = rows.reduce((t, r) => t + r.clicks, 0);
  const max = Math.max(1, ...rows.map((r) => r.clicks));

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0"><Link2 size={15} /></span>
          <h3 className={`font-display font-bold ${c.text}`}>Clics vers les réseaux sociaux</h3>
        </div>
        <div className="flex gap-1.5">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${days === d ? "bg-blue-600 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`}>
              {d} j
            </button>
          ))}
        </div>
      </div>
      <p className={`text-sm mb-5 ${c.sub}`}>Mesuré sur le site, pas par un raccourcisseur de liens : chaque clic sur une icône du pied de page ou sur une carte de la page Contact. Anonyme — ni compte, ni adresse IP.</p>

      {stats === null ? (
        <SkeletonRows n={4} className="h-9" />
      ) : stats.unavailable ? (
        <p className={`text-sm ${c.sub}`}>Migration <span className="font-mono2">20260807_social_clicks.sql</span> pas encore appliquée : exécutez-la dans l'éditeur SQL Supabase pour commencer à compter.</p>
      ) : rows.length === 0 ? (
        <p className={`text-sm py-4 text-center ${c.faint}`}>Aucun clic sur la période. Les compteurs démarrent au déploiement — rien n'est rétroactif.</p>
      ) : (
        <>
          <div className="space-y-2.5">
            {rows.map((r) => (
              <div key={r.network}>
                <div className="flex items-center justify-between gap-3 text-sm mb-1">
                  <span className={`truncate capitalize ${c.text}`}>{r.network}</span>
                  <span className={`font-mono2 text-xs shrink-0 ${c.sub}`}>
                    {fmtNum(r.clicks)} clic{r.clicks > 1 ? "s" : ""}
                    <span className={c.faint}> · {fmtNum(r.footer)} pied de page · {fmtNum(r.contact)} contact</span>
                  </span>
                </div>
                <ProgressBar pct={Math.round((r.clicks / max) * 100)} tone="grad" />
              </div>
            ))}
          </div>
          <p className={`mt-4 text-xs ${c.faint}`}>{fmtNum(total)} clic{total > 1 ? "s" : ""} au total sur {days} jours.</p>
        </>
      )}
    </Card>
  );
}

function TrafficTab() {
  return (
    <div className="space-y-4">
      <VercelTraffic />
      <SocialClicksCard />
    </div>
  );
}

function VercelTraffic() {
  const { c } = useApp();
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    fetchAdminVercel().then((r) => {
      if (r.ok) { setData(r.data); setState("ready"); }
      else setState(r.unavailable ? "unavailable" : "error");
    });
  }, []);

  if (state === "loading") {
    return (
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="p-5"><Skeleton className="h-9 w-20" /><Skeleton className="h-4 w-28 mt-3" /></Card>
          ))}
        </div>
        <Card className="p-6"><Skeleton className="h-5 w-56 mb-4" /><Skeleton className="h-24" /></Card>
      </div>
    );
  }
  if (state === "unavailable") {
    return <UnavailableCard>Le trafic passe par les fonctions serverless (<span className="font-mono2">/api/admin</span>), absentes en dev local <span className="font-mono2">vite</span>. Déployez sur Vercel ou lancez <span className="font-mono2">vercel dev</span>.</UnavailableCard>;
  }
  if (state === "error") return <UnavailableCard>Impossible de charger le trafic. Vérifiez le jeton Vercel (<span className="font-mono2">VERCEL_ANALYTICS_TOKEN</span>) et que Web Analytics est activé sur le projet.</UnavailableCard>;

  // Env not set yet — walk the owner through the one-time setup.
  if (!data.configured) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0"><Globe size={17} /></span>
          <h3 className={`font-display font-bold ${c.text}`}>Connecter Vercel Web Analytics</h3>
        </div>
        <p className={`text-sm mb-4 ${c.sub}`}>Affichez ici les visiteurs, les pages vues et les principales sources de trafic mesurés par Vercel. Configuration en une fois :</p>
        <ol className={`text-sm space-y-2.5 ${c.sub}`}>
          <li className="flex gap-2.5"><span className="font-mono2 font-bold text-blue-600">1.</span><span>Activez <span className="font-semibold">Web Analytics</span> sur le projet (tableau de bord Vercel → onglet <span className="font-mono2">Analytics</span>).</span></li>
          <li className="flex gap-2.5"><span className="font-mono2 font-bold text-blue-600">2.</span><span>Créez un jeton d'accès sur <a href="https://vercel.com/account/tokens" target="_blank" rel="noreferrer" className="text-blue-600 font-semibold hover:underline">vercel.com/account/tokens <ExternalLink size={11} className="inline" /></a>.</span></li>
          <li className="flex gap-2.5"><span className="font-mono2 font-bold text-blue-600">3.</span><span>Dans les variables d'environnement du projet Vercel, ajoutez <span className="font-mono2">VERCEL_ANALYTICS_TOKEN</span> et <span className="font-mono2">VERCEL_PROJECT_ID</span> (dans Project → Settings). Ajoutez <span className="font-mono2">VERCEL_TEAM_ID</span> seulement si le projet appartient à une équipe.</span></li>
          <li className="flex gap-2.5"><span className="font-mono2 font-bold text-blue-600">4.</span><span>Redéployez — les chiffres apparaîtront ici automatiquement.</span></li>
        </ol>
      </Card>
    );
  }

  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={Eye} value={fmtNum(t.pageviews30d)} label="Pages vues (30 j)" hint={t.pageviews7d > 0 ? `${fmtNum(t.pageviews7d)} ces 7 derniers jours` : null} />
        <StatCard icon={Users} value={fmtNum(t.visitors30d)} label="Visiteurs (30 j)" hint={t.visitors7d > 0 ? `${fmtNum(t.visitors7d)} ces 7 derniers jours` : null} accent="emerald" />
        <StatCard icon={Eye} value={fmtNum(t.lifetimePageviews)} label="Pages vues (total)" accent="gold" />
        <StatCard icon={Users} value={fmtNum(t.lifetimeVisitors)} label="Visiteurs (total)" accent="gold" />
      </div>

      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Fréquentation — 14 derniers jours</h3>
          <a href="https://vercel.com/dashboard/analytics" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 flex items-center gap-1 hover:underline">
            Détail complet sur vercel.com <ExternalLink size={12} />
          </a>
        </div>
        <p className={`text-sm mb-5 ${c.sub}`}>Mesuré par Vercel Web Analytics. Les visiteurs par jour comptent chaque visiteur unique une fois par journée ; le total sur 30 jours en est la somme (approximation) — le lien ci-dessus donne le chiffre unique exact.</p>
        <div className="grid lg:grid-cols-2 gap-6">
          <div>
            <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Pages vues par jour</p>
            <DayBars days={data.byDay} label="Pages vues par jour sur 14 jours" />
          </div>
          <div>
            <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${c.faint}`}>Visiteurs par jour</p>
            <DayBars days={data.byDay.map((d) => ({ ...d, count: d.visitors }))} label="Visiteurs par jour sur 14 jours" />
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <RankList icon={FileText} title="Pages les plus visitées" rows={data.topPages} emptyLabel="—" />
        <RankList icon={Link2} title="Sources de trafic" rows={data.topReferrers} emptyLabel="Direct / sans référent" />
        <RankList icon={MapPin} title="Pays" rows={data.topCountries} emptyLabel="Inconnu" />
        <RankList icon={Monitor} title="Appareils" rows={data.devices} emptyLabel="Inconnu" format={(l) => ({ desktop: "Ordinateur", mobile: "Mobile", tablet: "Tablette" }[l] || l)} />
      </div>
    </div>
  );
}

/* --------------------------------- messages ------------------------------- */

// "sent" is not a status: it lists the emails written from Emails → « Nouveau
// courriel » (admin_audit_log, action "send-email"), not contact messages.
const MSG_FILTERS = [["new", "Nouveaux"], ["resolved", "Résolus"], ["archived", "Archivés"], ["all", "Tous"], ["sent", "Envoyés"]];
const MSG_TONES = { new: "amber", resolved: "green", archived: "slate" };
const MSG_LABELS = { new: "Nouveau", resolved: "Résolu", archived: "Archivé" };

const MAX_REPLY = 4000;

// The answers already sent on one message, shown under it so the inbox is a
// conversation rather than a list of things we hope were dealt with.
function ReplyThread({ replies }) {
  const { c } = useApp();
  if (!replies?.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {replies.map((r) => (
        <div key={r.id} className={`flex gap-2.5 pl-3 border-l-2 border-blue-600/40`}>
          <CornerDownRight size={14} className="text-blue-600 shrink-0 mt-1" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className={`text-sm whitespace-pre-wrap ${c.sub}`}>{r.body}</p>
            <p className={`text-xs mt-1 ${c.faint}`}>
              Envoyé le {when(r.created_at)}
              {r.sent_by_email ? ` par ${r.sent_by_email}` : ""}
              {r.emailed ? " · copie par courriel" : ""}
              {r.read_at ? ` · lu le ${when(r.read_at)}` : " · pas encore lu"}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

// Compose box. Which channels are available is a property of the MESSAGE, not
// a choice: a member who wrote while signed in has an in-app inbox, a visitor
// has only their email address.
function ReplyBox({ message, mailReady, onSent, onCancel }) {
  const { c, notify } = useApp();
  const [body, setBody] = useState("");
  const [alsoEmail, setAlsoEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const hasAccount = !!message.user_id;
  const emailOnly = !hasAccount;
  const blocked = emailOnly && mailReady === false;

  const send = async () => {
    const text = body.trim();
    if (!text) return notify("Écrivez la réponse avant de l'envoyer.");
    setBusy(true);
    const r = await sendMessageReply({ messageId: message.id, body: text, alsoEmail: hasAccount ? alsoEmail : true });
    setBusy(false);
    if (!r.ok) return notify(r.error || "Réponse non envoyée.");
    const { inApp, email } = r.data.delivered;
    notify(
      inApp && email ? "Réponse envoyée : sur son compte et par courriel."
        : inApp ? "Réponse envoyée sur son compte."
          : "Réponse envoyée par courriel.",
    );
    // The email is the only part that can fail on its own: the reply is stored
    // and delivered in-app either way, so this is a warning, not an error.
    if (r.data.emailError && inApp) notify(`Copie par courriel non envoyée : ${r.data.emailError}`);
    setBody("");
    onSent();
  };

  return (
    <div className={`mt-3 p-3 rounded-2xl border ${c.border}`}>
      <textarea
        value={body} onChange={(e) => setBody(e.target.value.slice(0, MAX_REPLY))} rows={4} autoFocus
        placeholder={`Répondre à ${message.name}…`} aria-label="Votre réponse"
        className={`w-full px-3 py-2.5 rounded-xl border text-sm outline-none focus:border-blue-600 resize-y ${c.inputCls}`} />
      <div className="flex items-center gap-3 flex-wrap mt-2.5">
        {hasAccount ? (
          <label className={`flex items-center gap-2 text-xs ${mailReady === false ? c.faint : c.sub}`}>
            <input type="checkbox" checked={alsoEmail && mailReady !== false} disabled={mailReady === false}
              onChange={(e) => setAlsoEmail(e.target.checked)} className="accent-blue-600" />
            Envoyer aussi une copie par courriel
          </label>
        ) : (
          <p className={`text-xs ${blocked ? "text-amber-500" : c.faint}`}>
            {blocked
              ? "Visiteur sans compte et envoi d'emails non configuré (SMTP_USER / SMTP_PASS) : impossible de répondre d'ici."
              : `Visiteur sans compte : la réponse partira uniquement par courriel à ${message.email}.`}
          </p>
        )}
        <span className={`text-xs font-mono2 ml-auto ${c.faint}`}>{body.length}/{MAX_REPLY}</span>
        <Btn small variant="ghost" onClick={onCancel} disabled={busy}>Annuler</Btn>
        <Btn small icon={Send} onClick={send} disabled={busy || blocked || !body.trim()}>
          {busy ? "Envoi…" : "Envoyer"}
        </Btn>
      </div>
      {hasAccount && (
        <p className={`text-xs mt-2 ${c.faint}`}>
          La réponse apparaîtra dans son compte (profil et cloche de notification) dès son prochain passage.
        </p>
      )}
    </div>
  );
}

// Emails sent from Emails → « Nouveau courriel », newest first.
function SentEmails({ emails }) {
  const { c } = useApp();
  if (emails === null) return <SkeletonRows n={4} className="h-24" />;
  if (!emails.length) return <EmptyState icon={Send} title="Aucun courriel envoyé." sub="Les courriels écrits depuis Emails → Nouveau courriel apparaîtront ici." />;
  return (
    <div className="space-y-2">
      {emails.map((e) => (
        <div key={e.id} className={`p-4 rounded-2xl border ${c.border}`}>
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <Pill tone="blue">Envoyé</Pill>
            <span className={`text-sm font-semibold ${c.text}`}>{e.target}</span>
            {e.detail?.cc?.length > 0 && <span className={`text-xs ${c.sub}`}>Cc : {e.detail.cc.join(", ")}</span>}
            <span className={`text-xs ${c.faint}`}>{when(e.created_at)}{e.actor_email ? ` · par ${e.actor_email}` : ""}</span>
          </div>
          <p className={`text-sm font-semibold ${c.text}`}>{e.detail?.subject}</p>
          {e.detail?.firstName && <p className={`text-sm mt-1 ${c.sub}`}>Bonjour {e.detail.firstName},</p>}
          <p className={`text-sm mt-1 whitespace-pre-wrap ${c.sub}`}>{e.detail?.body}</p>
        </div>
      ))}
    </div>
  );
}

function MessagesTab({ onCount }) {
  const { c, notify } = useApp();
  const [messages, setMessages] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [filter, setFilter] = useState("new");
  const [replies, setReplies] = useState({});
  const [repliesMissing, setRepliesMissing] = useState(false);
  const [replyTo, setReplyTo] = useState(null); // message id whose compose box is open
  const [mailReady, setMailReady] = useState(null); // null while unknown
  const [sent, setSent] = useState(null); // emails from « Nouveau courriel »

  const load = () => listContactMessages().then(async (r) => {
    setMessages(r.messages);
    setUnavailable(!r.ok);
    onCount?.((r.messages || []).filter((m) => m.status === "new").length); // keep the sidebar badge in sync
    const threads = await listMessageReplies((r.messages || []).map((m) => m.id));
    setReplies(threads.byMessage);
    setRepliesMissing(!threads.ok);
  });
  useEffect(() => {
    load();
    listSentEmails().then((r) => setSent(r.emails));
    // Asked once: the answer only changes with a redeploy.
    fetchReplyMailStatus().then((r) => setMailReady(r.ok ? !!r.data.mailConfigured : false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = async (id, status, msg) => {
    const r = await setMessageStatus(id, status);
    notify(r.ok ? msg : "Action refusée.");
    load();
  };
  const remove = async (id) => {
    const r = await deleteMessage(id);
    notify(r.ok ? "Message supprimé." : "Suppression refusée.");
    load();
  };

  if (unavailable) {
    return <UnavailableCard>La boîte de réception nécessite la table <span className="font-mono2">contact_messages</span> — appliquez la migration <span className="font-mono2">20260715_admin.sql</span>.</UnavailableCard>;
  }
  const list = (messages || []).filter((m) => filter === "all" || m.status === filter);
  return (
    <div className="space-y-4">
      {repliesMissing && (
        <UnavailableCard>
          Les réponses nécessitent la table <span className="font-mono2">contact_replies</span> — appliquez la migration <span className="font-mono2">20260813_contact_replies.sql</span> dans Supabase (SQL Editor). En attendant, seul le courriel fonctionne.
        </UnavailableCard>
      )}
      <div className="flex gap-2 flex-wrap">
        {MSG_FILTERS.map(([id, l]) => (
          <button key={id} onClick={() => setFilter(id)} className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${filter === id ? "bg-blue-600 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`}>
            {l}{id === "sent" ? (sent ? ` · ${sent.length}` : "") : id !== "all" && messages ? ` · ${messages.filter((m) => m.status === id).length}` : ""}
          </button>
        ))}
      </div>
      <Card className="p-6">
        {filter === "sent" ? (
          <SentEmails emails={sent} />
        ) : messages === null ? (
          <SkeletonRows n={4} className="h-24" />
        ) : list.length === 0 ? (
          <EmptyState icon={Inbox} title={filter === "new" ? "File de modération vide. Beau travail !" : "Aucun message dans cette catégorie."} sub={filter === "new" ? "Les nouveaux messages du formulaire de contact apparaîtront ici." : null} />
        ) : (
          <div className="space-y-2">
            {list.map((m) => (
              <div key={m.id} className={`p-4 rounded-2xl border ${m.status === "new" ? "border-amber-500/40 bg-amber-500/5" : c.border}`}>
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <Pill tone={MSG_TONES[m.status]}>{MSG_LABELS[m.status]}</Pill>
                  <span className={`text-sm font-semibold ${c.text}`}>{m.name}</span>
                  <span className={`text-xs ${c.faint}`}>{m.email} · {when(m.created_at)}</span>
                </div>
                {m.subject && <p className={`text-sm font-semibold ${c.text}`}>{m.subject}</p>}
                <p className={`text-sm mt-1 whitespace-pre-wrap ${c.sub}`}>{m.message}</p>
                <ReplyThread replies={replies[m.id]} />
                {replyTo === m.id && (
                  <ReplyBox message={m} mailReady={mailReady}
                    onCancel={() => setReplyTo(null)}
                    onSent={() => { setReplyTo(null); load(); }} />
                )}
                <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                  {replyTo !== m.id && (
                    <Btn small variant="ghost" icon={Reply} onClick={() => setReplyTo(m.id)}>
                      {replies[m.id]?.length ? "Répondre encore" : "Répondre"}
                    </Btn>
                  )}
                  <a href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject || "votre message à Passerelle"}`)}`} className={`p-2 rounded-xl ${c.hoverSoft} text-blue-600`} aria-label="Répondre depuis ma messagerie" title="Répondre depuis ma messagerie"><Mail size={15} /></a>
                  {m.status !== "resolved" && <button onClick={() => patch(m.id, "resolved", "Message marqué résolu.")} className={`p-2 rounded-xl ${c.hoverSoft} text-emerald-500`} aria-label="Marquer résolu" title="Marquer résolu"><Check size={16} /></button>}
                  {m.status !== "archived" && <button onClick={() => patch(m.id, "archived", "Message archivé.")} className={`p-2 rounded-xl ${c.hoverSoft} ${c.sub}`} aria-label="Archiver" title="Archiver"><Archive size={15} /></button>}
                  {m.status !== "new" && <button onClick={() => patch(m.id, "new", "Message remis en file.")} className={`p-2 rounded-xl ${c.hoverSoft} ${c.sub}`} aria-label="Remettre en file" title="Remettre en file"><RotateCcw size={15} /></button>}
                  <button onClick={() => remove(m.id)} className={`p-2 rounded-xl ${c.hoverSoft} text-rose-600`} aria-label="Supprimer" title="Supprimer"><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* -------------------------------- partners -------------------------------- */

// The partner programme (src/pages/Partenaires.jsx → api/_lib/admin/partners.js).
// Two views:
//   - « Demandes »: applications, worked through as Nouveau → Rendez-vous →
//     Accepté | Refusé, with private notes. Accepting is « Activer l'espace
//     partenaire »: the code goes live in Stripe at the agreed discount (teachers
//     and creators), the partner is created with its commission or its seats,
//     and the welcome email — editable here — gives the code and the link to
//     /espace-partenaire. Declining can send a short, editable email.
//   - « Partenaires actifs »: each partner's sales and commission per currency,
//     the payouts made, and a form to record a new one.
const PARTNER_KINDS = {
  school: { label: "École / centre", icon: School },
  teacher: { label: "Professeur", icon: GraduationCap },
  creator: { label: "Créateur", icon: Video },
  other: { label: "Autre", icon: Handshake },
};
const COURSE_FORMAT_LABELS = { online: "En ligne", onsite: "En présentiel", both: "En ligne et en présentiel" };
const PAYOUT_LABELS = { bank: "Virement bancaire", baridimob: "BaridiMob / CCP", cash: "Espèces", other: "Autre" };
const PARTNER_TONES = { new: "amber", meeting: "blue", accepted: "green", declined: "slate" };
const partnerStatusLabel = (id) => PARTNER_STATUSES.find((s) => s.id === id)?.label || id;
// Same defaults as DEFAULT_MESSAGES in api/_lib/partners.js; edited before sending.
const PARTNER_MESSAGES = {
  fr: {
    accepted: "Merci pour notre échange. Nous sommes ravis de vous compter parmi les partenaires de TCF Passerelle.",
    declined: "Merci pour votre demande et pour l'intérêt que vous portez à TCF Passerelle.\n\nAprès étude, nous ne pouvons pas donner suite pour le moment. Nous gardons vos coordonnées et n'hésiterons pas à revenir vers vous si l'occasion se présente.\n\nNous vous souhaitons une belle continuation.",
  },
  en: {
    accepted: "Thank you for our conversation. We are delighted to welcome you as a TCF Passerelle partner.",
    declined: "Thank you for your application and for your interest in TCF Passerelle.\n\nAfter review, we are unable to move forward at this time. We will keep your details and will not hesitate to get back to you if an opportunity arises.\n\nWe wish you all the best.",
  },
};
const partnerMoney = (n, cur) => {
  try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur, maximumFractionDigits: cur === "DZD" ? 0 : 2 }).format(n); } catch { return `${n} ${cur}`; }
};

function PartnersTab({ onCount }) {
  const { c } = useApp();
  const [view, setView] = useState("applications");
  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        {[["applications", "Demandes"], ["partners", "Partenaires actifs"]].map(([id, l]) => (
          <button key={id} onClick={() => setView(id)} className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${view === id ? "bg-slate-900 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`}>{l}</button>
        ))}
      </div>
      {view === "applications" ? <PartnerApplications onCount={onCount} /> : <ActivePartners />}
    </div>
  );
}

function PartnerApplications({ onCount }) {
  const { c, notify } = useApp();
  const [items, setItems] = useState(null);
  const [partnerOf, setPartnerOf] = useState({}); // application id -> partner
  const [unavailable, setUnavailable] = useState(false);
  const [filter, setFilter] = useState("new");
  const [kind, setKind] = useState("all");
  const [notes, setNotes] = useState({}); // id -> draft text
  const [panel, setPanel] = useState(null); // { id, type: "activate" | "decline" }

  const load = () => Promise.all([listPartnerApplications(), listPartners()]).then(([r, p]) => {
    setItems(r.items);
    setUnavailable(!!r.unavailable);
    onCount?.(r.items.filter((x) => x.status === "new").length);
    setPartnerOf(Object.fromEntries((p.ok ? p.data.partners : []).filter((x) => x.application_id).map((x) => [x.application_id, x])));
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const setStatus = async (id, status) => {
    const r = await updatePartnerApplication(id, { status });
    notify(r.ok ? `Statut : ${partnerStatusLabel(status)}.` : "Action refusée.");
    load();
  };
  const saveNote = async (id) => {
    const r = await updatePartnerApplication(id, { admin_notes: (notes[id] ?? "").slice(0, 4000) || null });
    notify(r.ok ? "Note enregistrée." : "Enregistrement refusé.");
    if (r.ok) setNotes((n) => { const next = { ...n }; delete next[id]; return next; });
    load();
  };
  const remove = async (id) => {
    if (!window.confirm("Supprimer définitivement cette demande ?")) return;
    const r = await deletePartnerApplication(id);
    notify(r.ok ? "Demande supprimée." : "Suppression refusée.");
    load();
  };

  if (unavailable) {
    return <UnavailableCard>Les demandes de partenariat nécessitent la table <span className="font-mono2">partner_applications</span> — appliquez la migration <span className="font-mono2">20261121_partner_applications.sql</span> dans Supabase (SQL Editor).</UnavailableCard>;
  }
  const count = (s) => (items || []).filter((x) => (s === "all" || x.status === s) && (kind === "all" || x.kind === kind)).length;
  const list = (items || []).filter((x) => (filter === "all" || x.status === filter) && (kind === "all" || x.kind === kind));
  const chip = (on) => `px-4 py-2 rounded-full text-sm font-semibold transition-colors ${on ? "bg-blue-600 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`;
  const field = (k, v) => (v ? <p className={`text-sm ${c.sub}`}><span className={c.faint}>{k} : </span><span className="whitespace-pre-wrap">{v}</span></p> : null);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        {[...PARTNER_STATUSES, { id: "all", label: "Toutes" }].map((s) => (
          <button key={s.id} onClick={() => setFilter(s.id)} className={chip(filter === s.id)}>
            {s.label}{items ? ` · ${count(s.id)}` : ""}
          </button>
        ))}
      </div>
      <div className="flex gap-2 flex-wrap">
        {[["all", "Tous les types"], ...Object.entries(PARTNER_KINDS).map(([id, k]) => [id, k.label])].map(([id, l]) => (
          <button key={id} onClick={() => setKind(id)} className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${kind === id ? "bg-slate-900 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`}>{l}</button>
        ))}
      </div>
      <Card className="p-6">
        {items === null ? (
          <SkeletonRows n={4} className="h-24" />
        ) : list.length === 0 ? (
          <EmptyState icon={Handshake} title={filter === "new" ? "Aucune nouvelle demande." : "Aucune demande dans cette catégorie."} sub={filter === "new" ? "Les demandes du formulaire « Devenir partenaire » apparaîtront ici." : null} />
        ) : (
          <div className="space-y-3">
            {list.map((x) => {
              const K = PARTNER_KINDS[x.kind] || PARTNER_KINDS.other;
              const digits = String(x.phone || "").replace(/\D/g, "");
              const wa = String(x.phone || "").startsWith("+") && digits.length >= 8 ? `https://wa.me/${digits}` : null;
              const links = Object.entries(x.links || {});
              const draft = notes[x.id];
              const partner = partnerOf[x.id];
              return (
                <div key={x.id} className={`p-4 rounded-2xl border ${x.status === "new" ? "border-amber-500/40 bg-amber-500/5" : c.border}`}>
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <Pill tone={PARTNER_TONES[x.status]}>{partnerStatusLabel(x.status)}</Pill>
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${c.sub}`}><K.icon size={13} /> {K.label}</span>
                    <span className={`text-sm font-semibold ${c.text}`}>{x.organisation || x.name}</span>
                    <span className={`text-xs ${c.faint}`}>{x.organisation ? `${x.name} · ` : ""}{x.email} · {when(x.created_at)}</span>
                  </div>
                  <div className="space-y-1">
                    {field("Fonction", x.role)}
                    {field("WhatsApp", x.phone)}
                    {field("Lieu", [x.city, x.country].filter(Boolean).join(", "))}
                    {field("Élèves", x.students_per_year)}
                    {field("Format des cours", COURSE_FORMAT_LABELS[x.course_format])}
                    {field("Examens", (x.tests || []).join(", "))}
                    {field("Préparation actuelle", x.current_prep)}
                    {field("Audience", [x.audience_size, x.audience_country].filter(Boolean).join(" · "))}
                    {field("Sujets", x.topics)}
                    {links.length > 0 && (
                      <p className={`text-sm ${c.sub}`}><span className={c.faint}>Liens : </span>
                        {links.map(([k, v], i) => (
                          <span key={k}>{i ? " · " : ""}<a href={/^https?:\/\//.test(v) ? v : `https://${v}`} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{k}</a></span>
                        ))}
                      </p>
                    )}
                    {field("Code souhaité", x.desired_code)}
                    {field("Paiement", [PAYOUT_LABELS[x.payout_method], x.payout_details].filter(Boolean).join(" · "))}
                    {field("Conditions acceptées", x.terms_version ? `version ${x.terms_version} · ${when(x.terms_accepted_at)}` : null)}
                    {x.message && <p className={`text-sm mt-2 whitespace-pre-wrap border-l-2 border-blue-600/40 pl-3 ${c.text}`}>{x.message}</p>}
                  </div>

                  {partner && (
                    <div className={`mt-3 flex items-center gap-2 flex-wrap p-3 rounded-xl ${c.tint}`}>
                      <BadgeCheck size={15} className="text-emerald-600" />
                      <span className={`text-sm font-semibold ${c.text}`}>Espace partenaire actif</span>
                      {partner.code && <span className="font-mono2 font-bold text-sm tracking-wider">{partner.code}</span>}
                      <span className={`text-xs ${c.faint}`}>{partner.linked ? "compte relié" : "en attente de sa première connexion"}</span>
                    </div>
                  )}

                  <div className="mt-3">
                    <textarea
                      value={draft ?? x.admin_notes ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [x.id]: e.target.value }))}
                      placeholder="Notes privées (rendez-vous, conditions discutées…)"
                      rows={2} maxLength={4000}
                      className={`w-full px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`}
                    />
                    {draft != null && draft !== (x.admin_notes ?? "") && (
                      <div className="mt-1.5"><Btn small icon={Save} onClick={() => saveNote(x.id)}>Enregistrer la note</Btn></div>
                    )}
                  </div>

                  {panel?.id === x.id && panel.type === "activate" && <ActivatePanel app={x} onDone={() => { setPanel(null); load(); }} onCancel={() => setPanel(null)} />}
                  {panel?.id === x.id && panel.type === "decline" && <DeclinePanel app={x} onDone={() => { setPanel(null); load(); }} onCancel={() => setPanel(null)} />}

                  <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                    {!partner && x.status !== "declined" && panel?.id !== x.id && (
                      <Btn small icon={BadgeCheck} onClick={() => setPanel({ id: x.id, type: "activate" })}>Activer l'espace partenaire</Btn>
                    )}
                    {x.status !== "meeting" && !partner && <button onClick={() => setStatus(x.id, "meeting")} className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${c.border} ${c.sub} ${c.hoverSoft}`}>Rendez-vous</button>}
                    {x.status !== "new" && !partner && <button onClick={() => setStatus(x.id, "new")} className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${c.border} ${c.sub} ${c.hoverSoft}`}>Nouveau</button>}
                    {x.status !== "declined" && !partner && panel?.id !== x.id && <button onClick={() => setPanel({ id: x.id, type: "decline" })} className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${c.border} ${c.sub} ${c.hoverSoft}`}>Refuser…</button>}
                    <span className="flex-1" />
                    {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={`p-2 rounded-xl ${c.hoverSoft} text-emerald-600`} aria-label="Écrire sur WhatsApp" title="Écrire sur WhatsApp"><MessageCircle size={15} /></a>}
                    <a href={`mailto:${x.email}?subject=${encodeURIComponent("Votre demande de partenariat — TCF Passerelle")}`} className={`p-2 rounded-xl ${c.hoverSoft} text-blue-600`} aria-label="Répondre par email" title="Répondre par email"><Mail size={15} /></a>
                    <button onClick={() => remove(x.id)} className={`p-2 rounded-xl ${c.hoverSoft} text-rose-600`} aria-label="Supprimer" title="Supprimer"><Trash2 size={15} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// « Activer l'espace partenaire »: the agreed terms, then the welcome email.
// Teachers and creators earn a fixed amount in dinars per plan on every
// purchase of the accounts they bring (prefilled with the defaults); a discount
// for their students is optional — only then is their code created in Stripe.
// A partner's earnings grid, as edited here (strings while typing). Mirrors
// DEFAULT_COMMISSIONS / DEFAULT_THRESHOLD / DEFAULT_ABOVE in api/_lib/partners.js:
// each month, sales 1..threshold earn the base amounts, the next ones the higher.
const GRID_PLANS = ["Starter", "Pro", "Ultimate"];
const GRID_DEFAULT = { Starter: "500", Pro: "1000", Ultimate: "2500", threshold: "10", aStarter: "600", aPro: "1200", aUltimate: "2800" };
const gridFrom = (g) => (g ? {
  ...Object.fromEntries(GRID_PLANS.map((k) => [k, String(g.base[k])])),
  threshold: String(g.threshold),
  ...Object.fromEntries(GRID_PLANS.map((k) => [`a${k}`, String(g.above[k])])),
} : { ...GRID_DEFAULT });
const gridValid = (v) => Object.values(v).every((x) => x !== "" && Number.isInteger(Number(x)) && Number(x) >= 0);
const gridPayload = (v) => ({
  ...Object.fromEntries(GRID_PLANS.map((k) => [k, Number(v[k])])),
  threshold: Number(v.threshold),
  above: Object.fromEntries(GRID_PLANS.map((k) => [k, Number(v[`a${k}`])])),
});
function GridEditor({ value, onChange }) {
  const { c } = useApp();
  const inp = `w-full px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const t = Number(value.threshold) || 0;
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2 flex-wrap">
        <p className={`text-xs font-semibold w-full ${c.sub}`}>Palier 1 — du 1er au {t}e achat du mois (DA)</p>
        {GRID_PLANS.map((k) => (
          <label key={k} className="text-xs w-28"><span className={`block mb-1 ${c.faint}`}>{k}</span><input type="number" min={0} step={50} value={value[k]} onChange={set(k)} className={inp} /></label>
        ))}
        <label className="text-xs w-28"><span className={`block mb-1 ${c.faint}`}>Seuil (ventes/mois)</span><input type="number" min={0} value={value.threshold} onChange={set("threshold")} className={inp} /></label>
      </div>
      <div className="flex items-end gap-2 flex-wrap">
        <p className={`text-xs font-semibold w-full ${c.sub}`}>Palier 2 — à partir du {t + 1}e achat du mois (DA)</p>
        {GRID_PLANS.map((k) => (
          <label key={k} className="text-xs w-28"><span className={`block mb-1 ${c.faint}`}>{k}</span><input type="number" min={0} step={50} value={value[`a${k}`]} onChange={set(`a${k}`)} className={inp} /></label>
        ))}
      </div>
      <p className={`text-xs ${c.faint}`}>Le compte repart à zéro chaque mois ; chaque vente garde le palier où elle a été faite.</p>
    </div>
  );
}
const gridSummary = (g, dzd) => `${dzd(g.base.Starter)} / ${dzd(g.base.Pro)} / ${dzd(g.base.Ultimate)} jusqu'à ${g.threshold} ventes par mois, puis ${dzd(g.above.Starter)} / ${dzd(g.above.Pro)} / ${dzd(g.above.Ultimate)}`;
function ActivatePanel({ app, onDone, onCancel }) {
  const { c, notify } = useApp();
  const withCode = ["teacher", "creator"].includes(app.kind) && !!app.desired_code;
  const school = app.kind === "school";
  const [discount, setDiscount] = useState("");
  const [grid, setGrid] = useState({ ...GRID_DEFAULT });
  const [seats, setSeats] = useState("");
  const [until, setUntil] = useState("");
  const [message, setMessage] = useState(PARTNER_MESSAGES[app.lang === "en" ? "en" : "fr"].accepted);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inp = `w-full px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const withDiscount = withCode && discount !== "" && Number(discount) > 0;

  const go = async () => {
    if (withDiscount && !(Number(discount) >= 1 && Number(discount) <= 100)) return setError("La remise doit être entre 1 et 100 %, ou vide.");
    if (withCode && !gridValid(grid)) return setError("Indiquez chaque montant en dinars et le seuil (nombres entiers, 0 si aucun).");
    setBusy(true);
    const r = await activatePartner({
      applicationId: app.id,
      ...(withCode ? { discountPct: withDiscount ? Number(discount) : null, commissions: gridPayload(grid) } : {}),
      ...(school ? { seats: seats === "" ? null : Number(seats), accessUntil: until || null } : {}),
      message, sendEmail,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error || "Activation refusée.");
    notify(r.data.emailed ? "Espace activé, email de bienvenue envoyé." : sendEmail ? "Espace activé, mais l'email n'a pas pu partir." : "Espace activé.");
    onDone();
  };

  return (
    <div className={`mt-3 p-4 rounded-2xl border-2 border-blue-600/40 space-y-3`}>
      <p className={`text-sm font-semibold ${c.text}`}>Activer l'espace partenaire</p>
      {withCode && (
        <>
          <p className={`text-xs ${c.sub}`}>Lien de parrainage : <span className="font-mono2 font-bold">…/?ref={app.desired_code}</span>. Chaque personne qui crée son compte par ce lien est rattachée au partenaire pour toujours.</p>
          <GridEditor value={grid} onChange={setGrid} />
          <label className="text-xs block"><span className={`block mb-1 font-semibold ${c.sub}`}>Remise pour ses inscrits (%) — facultatif</span>
            <input type="number" min={1} max={100} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Vide = pas de remise" className={inp} disabled={!!app.code_created_at} />
          </label>
          {app.code_created_at && <p className={`text-xs ${c.faint}`}>Le code existe déjà dans Stripe : sa remise ne change pas ici (Tarifs → Promos).</p>}
        </>
      )}
      {school && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Places élèves</span><input type="number" min={0} value={seats} onChange={(e) => setSeats(e.target.value)} placeholder="ex. 40" className={inp} /></label>
          <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Accès jusqu'au</span><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inp} /></label>
        </div>
      )}
      <label className={`flex items-center gap-2 text-sm ${c.sub}`}>
        <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="accent-blue-600" />
        Envoyer l'email de bienvenue à {app.email}
      </label>
      {sendEmail && (
        <>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={4000} className={inp} />
          <p className={`text-xs ${c.faint}`}>L'email ajoute ensuite {withCode ? "son lien de parrainage, ses gains par forfait, " : ""}la marche à suivre pour se connecter avec {app.email}, et le bouton « Ouvrir mon espace partenaire ».</p>
        </>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <Btn small icon={BadgeCheck} disabled={busy} onClick={go}>{busy ? "Activation…" : withDiscount && !app.code_created_at ? "Créer le code et activer" : "Activer"}</Btn>
        <Btn small variant="ghost" onClick={onCancel}>Annuler</Btn>
      </div>
    </div>
  );
}

function DeclinePanel({ app, onDone, onCancel }) {
  const { c, notify } = useApp();
  const [message, setMessage] = useState(PARTNER_MESSAGES[app.lang === "en" ? "en" : "fr"].declined);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await declinePartner({ applicationId: app.id, message, sendEmail });
    setBusy(false);
    notify(!r.ok ? r.error || "Action refusée." : r.data.emailed ? "Demande refusée, email envoyé." : "Demande refusée.");
    if (r.ok) onDone();
  };
  return (
    <div className={`mt-3 p-4 rounded-2xl border ${c.border} space-y-3`}>
      <label className={`flex items-center gap-2 text-sm ${c.sub}`}>
        <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="accent-blue-600" />
        Prévenir {app.email} par email
      </label>
      {sendEmail && <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={4000} className={`w-full px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`} />}
      <div className="flex gap-2">
        <Btn small disabled={busy} onClick={go}>{busy ? "…" : "Refuser la demande"}</Btn>
        <Btn small variant="ghost" onClick={onCancel}>Annuler</Btn>
      </div>
    </div>
  );
}

// « Partenaires actifs »: per partner, their rates, what they earned, what was
// paid and what is still owed. Partners are paid on the 28th once their
// balance reaches 5 000 DA (PAYOUT_MINIMUM, api/_lib/partners.js); « Payer le
// solde » records one payout for the month it is made in, and the statement
// marks the months it covers, oldest first, as « Payé le … ». In dinars.
const PAYOUT_MINIMUM = 5000; // = PAYOUT_MINIMUM in api/_lib/partners.js
const monthLabel = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

// Payouts as a CSV for the accounts: Excel-friendly (BOM, « ; » separator).
function exportPayoutsCsv(partners, month) {
  const rows = [["Date du versement", "Mois", "Partenaire", "Email", "Code", "Montant (DA)", "Moyen", "Note"]];
  let total = 0;
  for (const p of partners) {
    for (const x of p.payouts || []) {
      const day = String(x.paid_at).slice(0, 10);
      if (month !== "all" && day.slice(0, 7) !== month) continue;
      total += Number(x.amount) || 0;
      rows.push([day, x.period || day.slice(0, 7), p.name, p.email, p.code || "", x.amount, PAYOUT_LABELS[x.method] || "", x.note || ""]);
    }
  }
  rows.sort((a, b) => (a[0] === "Date du versement" ? -1 : b[0] === "Date du versement" ? 1 : a[0].localeCompare(b[0])));
  rows.push(["", "", "Total", "", "", total, "", ""]);
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `versements-partenaires-${month === "all" ? "tous" : month}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// « Créer un partenaire »: someone recruited directly, activated in one step
// (api/_lib/admin/partners.js, action "create"). Same terms as an activation.
function CreatePartnerPanel({ onDone, onCancel }) {
  const { c, notify } = useApp();
  const [f, setF] = useState({ kind: "teacher", name: "", email: "", phone: "", organisation: "", code: "", discount: "", seats: "", until: "" });
  const [grid, setGrid] = useState({ ...GRID_DEFAULT });
  const [message, setMessage] = useState(PARTNER_MESSAGES.fr.accepted);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setError(""); };
  const inp = `w-full px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const withCode = ["teacher", "creator"].includes(f.kind);
  const school = f.kind === "school";

  const go = async () => {
    if (withCode && !gridValid(grid)) return setError("Indiquez chaque montant en dinars et le seuil (nombres entiers).");
    setBusy(true);
    const r = await createPartner({
      kind: f.kind, name: f.name, email: f.email, phone: f.phone || null, organisation: f.organisation || null,
      ...(withCode ? { code: f.code, discountPct: f.discount === "" ? null : Number(f.discount), commissions: gridPayload(grid) } : {}),
      ...(school ? { seats: f.seats === "" ? null : Number(f.seats), accessUntil: f.until || null } : {}),
      message, sendEmail,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error || "Création refusée.");
    notify(r.data.emailed ? "Partenaire créé, email de bienvenue envoyé." : "Partenaire créé.");
    onDone();
  };

  return (
    <Card className="p-5 space-y-3 !border-blue-600/40 border-2">
      <p className={`font-semibold ${c.text}`}>Créer un partenaire</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Type</span>
          <select value={f.kind} onChange={set("kind")} className={inp}>
            {Object.entries(PARTNER_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Nom *</span><input value={f.name} onChange={set("name")} className={inp} /></label>
        <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Email (sa connexion) *</span><input type="email" value={f.email} onChange={set("email")} className={inp} /></label>
        <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>WhatsApp</span><input value={f.phone} onChange={set("phone")} placeholder="+213…" className={inp} /></label>
        {(school || f.kind === "other") && <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Établissement / organisme</span><input value={f.organisation} onChange={set("organisation")} className={inp} /></label>}
        {withCode && <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Code du lien * (…/?ref=CODE)</span><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15) })} placeholder="ABIR" className={`${inp} font-mono2`} /></label>}
      </div>
      {withCode && (
        <>
          <GridEditor value={grid} onChange={setGrid} />
          <label className="text-xs block max-w-[14rem]"><span className={`block mb-1 font-semibold ${c.sub}`}>Remise inscrits (%)</span><input type="number" min={1} max={100} value={f.discount} onChange={set("discount")} placeholder="vide = aucune" className={inp} /></label>
        </>
      )}
      {school && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Places élèves</span><input type="number" min={0} value={f.seats} onChange={set("seats")} className={inp} /></label>
          <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Accès jusqu'au</span><input type="date" value={f.until} onChange={set("until")} className={inp} /></label>
        </div>
      )}
      <label className={`flex items-center gap-2 text-sm ${c.sub}`}>
        <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="accent-blue-600" />
        Envoyer l'email de bienvenue (lien, gains, accès à l'espace, conditions du programme)
      </label>
      {sendEmail && <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={4000} className={inp} />}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <Btn small icon={UserPlus} disabled={busy} onClick={go}>{busy ? "Création…" : "Créer et activer"}</Btn>
        <Btn small variant="ghost" onClick={onCancel}>Annuler</Btn>
      </div>
    </Card>
  );
}

function ActivePartners() {
  const { c, notify } = useApp();
  const [partners, setPartners] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null); // partner id whose sales are shown
  const [settle, setSettle] = useState(null); // « Payer le solde »: { id, amount, method, note }
  const [pay, setPay] = useState(null); // free payout: { id, amount, method, note }
  const [rates, setRates] = useState(null); // « Modifier les gains »: { id, ...grid as strings }
  const [creating, setCreating] = useState(false); // « Créer un partenaire » panel
  const [sale, setSale] = useState(null); // « Ajouter une vente »: { id, plan, source, buyerEmail, buyerName, amount, date, note }
  const [exportMonth, setExportMonth] = useState("all");
  const [giveCode, setGiveCode] = useState(null); // « Donner un code »: { id, kind, code, discountPct }

  const load = () => listPartners().then((r) => {
    if (r.ok) { setPartners(r.data.partners); setError(null); }
    else { setPartners([]); setError(r.error === "missing-table" ? "missing" : r.error || "Chargement impossible."); }
  });
  useEffect(() => { load(); }, []);

  const saveSettle = async () => {
    const period = new Date().toISOString().slice(0, 7); // the month the payout is made in
    const r = await recordPartnerPayout({ partnerId: settle.id, amount: Number(settle.amount), currency: "DZD", period, method: settle.method || null, note: settle.note || null, notify: settle.notify !== false });
    notify(!r.ok ? r.error || "Enregistrement refusé." : r.data.emailed ? "Versement enregistré, email « Versement effectué » envoyé." : "Versement enregistré : le partenaire le voit dans son espace.");
    if (r.ok) { setSettle(null); load(); }
  };
  const savePayout = async () => {
    const r = await recordPartnerPayout({ partnerId: pay.id, amount: Number(pay.amount), currency: "DZD", method: pay.method || null, note: pay.note || null, notify: pay.notify !== false });
    notify(!r.ok ? r.error || "Enregistrement refusé." : r.data.emailed ? "Versement enregistré, email envoyé au partenaire." : "Versement enregistré.");
    if (r.ok) { setPay(null); load(); }
  };
  const saveSale = async () => {
    const r = await addPartnerSale({ partnerId: sale.id, plan: sale.plan, source: sale.source, buyerEmail: sale.buyerEmail || null, buyerName: sale.buyerName || null, amount: sale.amount === "" ? null : Number(sale.amount), date: sale.date || null, note: sale.note || null });
    if (!r.ok) return notify(r.error || "Ajout refusé.");
    notify(r.data.buyerFound ? (r.data.attached ? "Vente ajoutée ; l'acheteur est désormais rattaché à ce partenaire." : "Vente ajoutée ; l'acheteur reste rattaché à un autre partenaire pour ses prochains achats.") : "Vente ajoutée.");
    setSale(null);
    load();
  };
  const removeSale = async (id) => {
    if (!window.confirm("Supprimer cette vente ajoutée à la main ?")) return;
    const r = await deletePartnerSale(id);
    notify(r.ok ? "Vente supprimée." : r.error || "Suppression refusée.");
    load();
  };
  const saveCode = async () => {
    const r = await setPartnerCode({ partnerId: giveCode.id, kind: giveCode.kind, code: giveCode.code, discountPct: giveCode.discountPct === "" ? null : Number(giveCode.discountPct) });
    if (!r.ok) return notify(r.error || "Code refusé.");
    notify("Code activé : le partenaire a maintenant son lien et ses gains.");
    setGiveCode(null);
    load();
  };
  const patch = async (partnerId, body, msg) => {
    const r = await updatePartner({ partnerId, ...body });
    notify(r.ok ? msg : r.error || "Modification refusée.");
    if (r.ok) setRates(null);
    load();
  };

  if (error === "missing") {
    return <UnavailableCard>L'espace partenaire nécessite les tables <span className="font-mono2">partners</span>, <span className="font-mono2">partner_sales</span> et <span className="font-mono2">partner_payouts</span> — appliquez la migration <span className="font-mono2">20261122_partners.sql</span> dans Supabase (SQL Editor).</UnavailableCard>;
  }
  const inp = `px-3 py-2 rounded-xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`;
  const dzd = (n) => partnerMoney(n, "DZD");
  const chip = `px-3 py-1.5 rounded-full text-xs font-semibold border ${c.border} ${c.sub} ${c.hoverSoft} inline-flex items-center gap-1`;
  const methodSelect = (value, onChange) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inp}>
      <option value="">—</option>
      {Object.entries(PAYOUT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
  const dues = (partners || []).map((p) => Math.max(0, p.summary?.totals?.due || 0));
  const payableTotal = dues.filter((d) => d >= PAYOUT_MINIMUM).reduce((n, d) => n + d, 0);
  const carriedTotal = dues.filter((d) => d > 0 && d < PAYOUT_MINIMUM).reduce((n, d) => n + d, 0);
  const nextPayout = partners?.[0]?.summary?.totals?.nextPayout;

  const payoutMonths = [...new Set((partners || []).flatMap((p) => (p.payouts || []).map((x) => String(x.paid_at).slice(0, 7))))].sort().reverse();

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {!creating && <Btn small icon={UserPlus} onClick={() => setCreating(true)}>Créer un partenaire</Btn>}
        <span className="flex-1" />
        <select value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} className={inp} aria-label="Mois à exporter">
          <option value="all">Tous les versements</option>
          {payoutMonths.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <Btn small variant="ghost" icon={Download} disabled={!payoutMonths.length} onClick={() => exportPayoutsCsv(partners || [], exportMonth)}>Exporter (CSV)</Btn>
      </div>
      {creating && <CreatePartnerPanel onDone={() => { setCreating(false); load(); }} onCancel={() => setCreating(false)} />}
    <Card className="p-6">
      {partners === null ? (
        <SkeletonRows n={3} className="h-24" />
      ) : error ? (
        <p className="text-sm text-rose-600">{error}</p>
      ) : partners.length === 0 ? (
        <EmptyState icon={Handshake} title="Aucun partenaire actif." sub="Activez un espace depuis une demande, dans « Demandes », ou créez-en un directement." />
      ) : (
        <div className="space-y-3">
          <p className={`text-sm ${c.sub}`}>
            À payer{nextPayout ? ` le ${new Date(`${nextPayout}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : ""} : <strong className={payableTotal > 0 ? "text-amber-600" : c.text}>{dzd(payableTotal)}</strong>
            {carriedTotal > 0 && <> · reporté (soldes sous {dzd(PAYOUT_MINIMUM)}) : <strong className={c.text}>{dzd(carriedTotal)}</strong></>}
          </p>
          {partners.map((p) => {
            const K = PARTNER_KINDS[p.kind] || PARTNER_KINDS.other;
            const tot = p.summary?.totals || { sales: 0, commission: 0, paid: 0, due: 0 };
            const months = p.summary?.months || [];
            const g = p.grid || { base: {}, above: {}, threshold: 10 };
            return (
              <div key={p.id} className={`p-4 rounded-2xl border ${c.border}`}>
                <div className="flex items-center gap-2 flex-wrap">
                  <Pill tone={p.status === "active" ? "green" : "amber"}>{p.status === "active" ? "Actif" : "En pause"}</Pill>
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${c.sub}`}><K.icon size={13} /> {K.label}</span>
                  <span className={`text-sm font-semibold ${c.text}`}>{p.name}</span>
                  <span className={`text-xs ${c.faint}`}>{p.email} · {p.linked ? "compte relié" : "pas encore connecté"}</span>
                  {p.code && <span className="ml-auto font-mono2 font-bold text-sm tracking-wider">{p.code}{p.discount_pct ? ` · -${Number(p.discount_pct)} %` : ""}</span>}
                </div>

                {p.code && (
                  <div className={`mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm ${c.sub}`}>
                    <span>Lien : <strong className={c.text}>{p.referrals?.visits ?? 0}</strong> visite{(p.referrals?.visits ?? 0) > 1 ? "s" : ""} · <strong className={c.text}>{p.referrals?.signups ?? 0}</strong> inscrit{(p.referrals?.signups ?? 0) > 1 ? "s" : ""}</span>
                    <span>Gains (Starter / Pro / Ultimate) : <strong className={c.text}>{gridSummary(g, dzd)}</strong></span>
                    <span>Points : <strong className="text-amber-600">{tot.points ?? 0} pts</strong>{tot.bonuses > 0 ? <> · {tot.bonuses} bonus ({dzd(tot.bonus)})</> : null} · prochain bonus dans {tot.pointsToNext ?? 500} pts</span>
                    {p.pointLevel && (
                      <span>
                        Niveau de points : <strong className={c.text}>{p.pointLevel.level ? `Niveau ${p.pointLevel.level}` : "Départ"}</strong> ({p.pointLevel.points.Starter} / {p.pointLevel.points.Pro} / {p.pointLevel.points.Ultimate} pts) · ce mois-ci {p.pointLevel.monthBuyers} inscrit{p.pointLevel.monthBuyers > 1 ? "s" : ""} acheteur{p.pointLevel.monthBuyers > 1 ? "s" : ""}
                        {p.pointLevel.dropsAt ? ` · redescend sans achat avant le ${new Date(p.pointLevel.dropsAt).toLocaleDateString("fr-FR")}` : ""}
                      </span>
                    )}
                  </div>
                )}
                {(p.seats != null || p.access_until) && (
                  <p className={`mt-2 text-sm ${c.sub}`}>
                    {p.seats != null && <>Places : <strong className={c.text}>{p.seats}</strong></>}
                    {p.access_until && <> · Accès jusqu'au <strong className={c.text}>{new Date(`${p.access_until}T12:00:00`).toLocaleDateString("fr-FR")}</strong></>}
                  </p>
                )}

                {p.code && (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[["Ventes", String(tot.sales), c.text], ["Gagné", dzd(tot.earned ?? tot.commission), c.text], ["Payé", dzd(tot.paid), c.text], ["À payer", dzd(tot.due), tot.due > 0 ? "text-amber-600" : c.text]].map(([l, v, tone]) => (
                      <div key={l} className={`px-3 py-2 rounded-xl ${c.tint}`}>
                        <p className={`text-[11px] font-semibold ${c.faint}`}>{l}</p>
                        <p className={`font-display font-bold ${tone}`}>{v}</p>
                      </div>
                    ))}
                  </div>
                )}

                {months.length > 0 && (
                  <div className="mt-3">
                    <p className={`text-[11px] font-bold uppercase tracking-widest mb-1 ${c.faint}`}>Relevé mensuel</p>
                    <div className="divide-y divide-slate-500/10">
                      {months.map((m) => (
                        <div key={m.month} className="flex items-center gap-3 py-1.5 text-sm flex-wrap">
                          <span className={`flex-1 min-w-[8rem] capitalize ${c.text}`}>{monthLabel(m.month)}</span>
                          <span className={c.sub}>{m.sales} vente{m.sales > 1 ? "s" : ""}</span>
                          <span className={`w-28 text-right font-semibold ${c.text}`}>{dzd(m.earned ?? m.commission)}</span>
                          {m.bonus > 0 && <Pill tone="amber">dont bonus {dzd(m.bonus)}</Pill>}
                          {m.settled
                            ? <Pill tone="green">Payé le {new Date(m.paidAt).toLocaleDateString("fr-FR")}</Pill>
                            : m.paid > 0 ? <Pill tone="amber">Payé en partie · reste {dzd(m.due)}</Pill>
                            : m.commission > 0 ? <Pill tone="amber">À payer</Pill> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {p.code && tot.due > 0 && settle?.id !== p.id && (
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <Btn small icon={Check} variant={tot.due >= PAYOUT_MINIMUM ? undefined : "ghost"} onClick={() => setSettle({ id: p.id, amount: String(tot.due), method: "baridimob", note: "" })}>
                      {tot.due >= PAYOUT_MINIMUM ? "Payer le solde" : "Payer quand même"} · {dzd(tot.due)}
                    </Btn>
                    {tot.due < PAYOUT_MINIMUM && <span className={`text-xs ${c.faint}`}>Sous le minimum de {dzd(PAYOUT_MINIMUM)} : reporté au prochain 28.</span>}
                  </div>
                )}
                {settle?.id === p.id && (
                  <div className="mt-3 flex items-end gap-2 flex-wrap">
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Montant versé (DA)</span><input type="number" min={0} value={settle.amount} onChange={(e) => setSettle({ ...settle, amount: e.target.value })} className={`${inp} w-32`} /></label>
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Moyen</span>{methodSelect(settle.method, (v) => setSettle({ ...settle, method: v }))}</label>
                    <label className="text-xs flex-1 min-w-[140px]"><span className={`block mb-1 font-semibold ${c.sub}`}>Note</span><input value={settle.note} onChange={(e) => setSettle({ ...settle, note: e.target.value })} placeholder="ex. référence du virement" className={`${inp} w-full`} /></label>
                    <label className={`flex items-center gap-1.5 text-xs ${c.sub}`}><input type="checkbox" checked={settle.notify !== false} onChange={(e) => setSettle({ ...settle, notify: e.target.checked })} className="accent-blue-600" /> Email « Versement effectué »</label>
                    <Btn small icon={Save} disabled={!(Number(settle.amount) > 0)} onClick={saveSettle}>Confirmer le versement</Btn>
                    <Btn small variant="ghost" onClick={() => setSettle(null)}>Annuler</Btn>
                  </div>
                )}

                {open === p.id && (
                  <div className="mt-3">
                    <p className={`text-[11px] font-bold uppercase tracking-widest mb-1 ${c.faint}`}>Dernières ventes</p>
                    {(p.sales || []).length === 0 ? <p className={`text-sm ${c.faint}`}>Aucune vente.</p> : (
                      <div className="divide-y divide-slate-500/10">
                        {p.sales.map((s, i) => (
                          <div key={i} className="flex items-center gap-3 py-1.5 text-sm flex-wrap">
                            <span className={`w-28 shrink-0 ${c.sub}`}>{new Date(s.occurred_at).toLocaleDateString("fr-FR")}</span>
                            <span className={`flex-1 min-w-0 truncate font-semibold ${c.text}`}>{s.buyer_label || "—"}</span>
                            <span className={c.sub}>{s.plan_key || s.plan || "—"}</span>
                            <span className="w-14 text-right text-xs font-semibold text-amber-600">+{s.points ?? 0} pts</span>
                            <span className="w-24 text-right font-semibold text-emerald-600">+{dzd(s.commission)}</span>
                            {String(s.external_id || "").startsWith("manual:")
                              ? <button onClick={() => removeSale(s.id)} className={`p-1 rounded-lg ${c.hoverSoft} text-rose-600`} aria-label="Supprimer cette vente ajoutée à la main" title="Ajoutée à la main — supprimer"><Trash2 size={13} /></button>
                              : <span className="w-[21px]" />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {sale?.id === p.id && (
                  <div className={`mt-3 p-3 rounded-xl border ${c.border} space-y-2`}>
                    <p className={`text-xs font-semibold ${c.sub}`}>Vente oubliée (par exemple un inscrit qui a acheté avant d'être rattaché) : créditée au barème actuel du partenaire.</p>
                    <div className="flex items-end gap-2 flex-wrap">
                      <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Forfait</span>
                        <select value={sale.plan} onChange={(e) => setSale({ ...sale, plan: e.target.value })} className={inp}>
                          {["Starter", "Pro", "Ultimate"].map((k) => <option key={k} value={k}>{k} · +{dzd(g.base[k])} ou +{dzd(g.above[k])} selon le palier</option>)}
                        </select>
                      </label>
                      <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Payé par</span>
                        <select value={sale.source} onChange={(e) => setSale({ ...sale, source: e.target.value })} className={inp}>
                          <option value="dzd">Dinars (BaridiMob / CCP)</option>
                          <option value="stripe">Carte</option>
                        </select>
                      </label>
                      <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Date</span><input type="date" value={sale.date} onChange={(e) => setSale({ ...sale, date: e.target.value })} className={inp} /></label>
                      <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Montant payé</span><input type="number" min={0} value={sale.amount} onChange={(e) => setSale({ ...sale, amount: e.target.value })} placeholder="facultatif" className={`${inp} w-28`} /></label>
                    </div>
                    <div className="flex items-end gap-2 flex-wrap">
                      <label className="text-xs flex-1 min-w-[180px]"><span className={`block mb-1 font-semibold ${c.sub}`}>Email de l'acheteur</span><input value={sale.buyerEmail} onChange={(e) => setSale({ ...sale, buyerEmail: e.target.value })} placeholder="facultatif — le rattache au partenaire" className={`${inp} w-full`} /></label>
                      <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Prénom affiché</span><input value={sale.buyerName} onChange={(e) => setSale({ ...sale, buyerName: e.target.value })} placeholder="ex. Imen B." className={`${inp} w-36`} /></label>
                      <label className="text-xs flex-1 min-w-[140px]"><span className={`block mb-1 font-semibold ${c.sub}`}>Note</span><input value={sale.note} onChange={(e) => setSale({ ...sale, note: e.target.value })} placeholder="ex. demande n° …" className={`${inp} w-full`} /></label>
                      <Btn small icon={Save} onClick={saveSale}>Ajouter la vente</Btn>
                      <Btn small variant="ghost" onClick={() => setSale(null)}>Annuler</Btn>
                    </div>
                  </div>
                )}

                {rates?.id === p.id && (
                  <div className={`mt-3 p-3 rounded-xl border ${c.border} space-y-2`}>
                    <GridEditor value={rates} onChange={(v) => setRates({ ...v, id: p.id })} />
                    <div className="flex gap-2">
                      <Btn small icon={Save} disabled={!gridValid(Object.fromEntries(Object.entries(rates).filter(([k]) => k !== "id")))} onClick={() => patch(p.id, { commissions: gridPayload(rates) }, "Gains modifiés (pour les prochaines ventes).")}>Enregistrer</Btn>
                      <Btn small variant="ghost" onClick={() => setRates(null)}>Annuler</Btn>
                    </div>
                  </div>
                )}

                {pay?.id === p.id && (
                  <div className="mt-3 flex items-end gap-2 flex-wrap">
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Montant (DA)</span><input type="number" min={0} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className={`${inp} w-28`} /></label>
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Moyen</span>{methodSelect(pay.method, (v) => setPay({ ...pay, method: v }))}</label>
                    <label className="text-xs flex-1 min-w-[140px]"><span className={`block mb-1 font-semibold ${c.sub}`}>Note</span><input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} placeholder="ex. avance, ajustement" className={`${inp} w-full`} /></label>
                    <label className={`flex items-center gap-1.5 text-xs ${c.sub}`}><input type="checkbox" checked={pay.notify !== false} onChange={(e) => setPay({ ...pay, notify: e.target.checked })} className="accent-blue-600" /> Prévenir le partenaire</label>
                    <Btn small icon={Save} disabled={!(Number(pay.amount) > 0)} onClick={savePayout}>Enregistrer</Btn>
                    <Btn small variant="ghost" onClick={() => setPay(null)}>Annuler</Btn>
                  </div>
                )}

                {giveCode?.id === p.id && (
                  <div className={`mt-3 p-3 rounded-xl border ${c.border} flex flex-wrap items-end gap-2`}>
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Nouveau type</span>
                      <select value={giveCode.kind} onChange={(e) => setGiveCode({ ...giveCode, kind: e.target.value })} className={inp}>
                        <option value="creator">Créateur de contenu</option>
                        <option value="teacher">Professeur de français</option>
                      </select>
                    </label>
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Code (lien ?ref=)</span>
                      <input value={giveCode.code} onChange={(e) => setGiveCode({ ...giveCode, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15) })} placeholder="ex. YASMINE10" className={`${inp} w-36 font-mono2`} />
                    </label>
                    <label className="text-xs"><span className={`block mb-1 font-semibold ${c.sub}`}>Réduction élèves (%)</span>
                      <input type="number" min={1} max={100} value={giveCode.discountPct} onChange={(e) => setGiveCode({ ...giveCode, discountPct: e.target.value })} placeholder="aucune" className={`${inp} w-24`} />
                    </label>
                    <Btn small icon={Save} disabled={!/^[A-Z0-9]{4,15}$/.test(giveCode.code)} onClick={saveCode}>Activer le code</Btn>
                    <Btn small variant="ghost" onClick={() => setGiveCode(null)}>Annuler</Btn>
                    <p className={`w-full text-xs ${c.faint}`}>Le partenaire garde son compte ; il obtient son lien de parrainage, ses gains (grille par défaut, modifiable ensuite) et ses points. Avec une réduction, le code est aussi créé dans Stripe.</p>
                  </div>
                )}

                <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                  {!p.code && giveCode?.id !== p.id && <button onClick={() => setGiveCode({ id: p.id, kind: p.kind === "teacher" ? "teacher" : "creator", code: "", discountPct: "" })} className={chip}><Plus size={12} /> Donner un code (créateur / professeur)</button>}
                  {p.code && <button onClick={() => setOpen(open === p.id ? null : p.id)} className={chip}><Eye size={12} /> {open === p.id ? "Masquer les ventes" : "Voir les ventes"}</button>}
                  {p.code && (
                    <button onClick={() => {
                      const url = `${window.location.origin}/?ref=${encodeURIComponent(p.code)}`;
                      navigator.clipboard?.writeText(url).then(() => notify("Lien de parrainage copié."), () => notify(url));
                    }} className={chip}><Link2 size={12} /> Copier le lien</button>
                  )}
                  {p.code && rates?.id !== p.id && <button onClick={() => setRates({ id: p.id, ...gridFrom(p.grid) })} className={chip}>Modifier les gains</button>}
                  {p.code && sale?.id !== p.id && <button onClick={() => setSale({ id: p.id, plan: "Pro", source: "dzd", buyerEmail: "", buyerName: "", amount: "", date: new Date().toISOString().slice(0, 10), note: "" })} className={chip}><Plus size={12} /> Ajouter une vente</button>}
                  {p.code && pay?.id !== p.id && <button onClick={() => setPay({ id: p.id, amount: "", method: "", note: "" })} className={chip}><Wallet size={12} /> Autre versement</button>}
                  <button onClick={() => patch(p.id, { status: p.status === "active" ? "paused" : "active" }, p.status === "active" ? "Partenaire mis en pause." : "Partenaire réactivé.")}
                    className={chip}>{p.status === "active" ? "Mettre en pause" : "Réactiver"}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
    </div>
  );
}

/* --------------------------------- audit log ------------------------------ */

const AUDIT_LABELS = {
  "set-plan": ["Forfait modifié", "gold"],
  "set-role": ["Rôle modifié", "red"],
  "extend-access": ["Accès prolongé", "gold"],
  "reset-sessions": ["Appareils réinitialisés", "slate"],
  "disconnect-user": ["Utilisateur déconnecté", "amber"],
  "delete-user": ["Compte supprimé", "amber"],
  "create-promo": ["Code promo créé", "green"],
  "toggle-promo": ["Code promo modifié", "slate"],
  "delete-promo": ["Code promo supprimé", "amber"],
  "approve-request": ["Demande approuvée", "green"],
  "welcome-send": ["Courriels de bienvenue", "green"],
  "offer-send": ["Offre -50 % envoyée", "green"],
  "send-email": ["Courriel envoyé", "green"],
};

function AuditTab() {
  const { c } = useApp();
  const [entries, setEntries] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => { listAuditLog().then((r) => { setEntries(r.entries); setUnavailable(!r.ok); }); }, []);

  if (unavailable) {
    return <UnavailableCard>Le journal nécessite la table <span className="font-mono2">admin_audit_log</span> — appliquez la migration <span className="font-mono2">20260715_admin.sql</span>.</UnavailableCard>;
  }
  const detailText = (e) => {
    if (!e.detail) return "";
    if (e.action === "set-plan") {
      if (e.detail.plan !== "Premium") return "Basic";
      const d = e.detail;
      const dur = d.days ? `${d.days} j` : d.months ? `${d.months} mois` : "illimité";
      return d.label ? `${d.label} (${dur})` : `Premium ${dur}`;
    }
    if (e.action === "extend-access") {
      const d = e.detail;
      const sign = d.days > 0 ? `+${d.days}` : `${d.days}`;
      // No premium_until after the change means it was shortened past today,
      // which revokes rather than extends — worth naming in the log.
      if (!d.premium_until) return `${sign} j → accès retiré`;
      // The tier is only in the detail for grants made after the label rule
      // landed; older entries have no `label` and just show the date.
      const tier = d.label ? `${currentPlanLabel(d.label)} ` : "";
      return `${sign} j → ${tier}jusqu'au ${dateOnly(d.premium_until)}`;
    }
    if (e.action === "set-role") return e.detail.role === "admin" ? "promu admin" : e.detail.role === "moderator" ? "nommé validateur" : "rôle retiré";
    if (e.action === "approve-request") {
      const d = e.detail;
      return `${d.plan}${d.days ? ` (${d.days} j)` : ""}${d.by === "moderator" ? " · par le validateur" : ""}`;
    }
    return "";
  };
  return (
    <Card className="p-6 overflow-x-auto">
      <h3 className={`font-display font-bold mb-1.5 ${c.text}`}>Journal des actions administrateur</h3>
      <p className={`text-sm mb-5 ${c.sub}`}>Trace en lecture seule, écrite par le serveur : qui a modifié quel compte, quand. Les 100 dernières entrées.</p>
      {entries === null ? (
        <SkeletonRows n={5} className="h-9" />
      ) : entries.length === 0 ? (
        <EmptyState icon={ScrollText} title="Aucune action enregistrée pour l'instant" sub="Chaque modification de forfait, de rôle ou de code promo laissera une trace ici." />
      ) : (
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className={`text-left text-xs uppercase tracking-wider ${c.faint}`}>
              <th className="pb-3 pr-4 font-semibold">Date</th>
              <th className="pb-3 pr-4 font-semibold">Administrateur</th>
              <th className="pb-3 pr-4 font-semibold">Action</th>
              <th className="pb-3 pr-4 font-semibold">Compte visé</th>
              <th className="pb-3 font-semibold">Détail</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const [label, tone] = AUDIT_LABELS[e.action] || [e.action, "slate"];
              return (
                <tr key={e.id} className={`border-t ${c.border}`}>
                  <td className={`py-3 pr-4 text-xs ${c.sub}`}>{when(e.created_at)}</td>
                  <td className={`py-3 pr-4 ${c.text}`}>{e.actor_email || "—"}</td>
                  <td className="py-3 pr-4"><Pill tone={tone}>{label}</Pill></td>
                  <td className={`py-3 pr-4 ${c.sub}`}>{e.target || "—"}</td>
                  <td className={`py-3 text-xs ${c.faint}`}>{detailText(e)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/* ------------------------------- testimonials ------------------------------ */

const TM_FILTERS = [["pending", "En attente"], ["approved", "Publiés"], ["rejected", "Refusés"], ["all", "Tous"]];
const TM_TONES = { pending: "amber", approved: "green", rejected: "red" };
const TM_LABELS = { pending: "En attente", approved: "Publié", rejected: "Refusé" };

// Moderation queue for member-written success stories. Nothing here reaches the
// landing page until it is approved: members can only ever insert `pending`
// rows (enforced by RLS), and this tab is the only path to `approved`.
function TestimonialsTab({ onCount }) {
  const { c, notify } = useApp();
  const [items, setItems] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [filter, setFilter] = useState("pending");
  // Whether the section appears on the landing page at all — separate from
  // moderation below, which decides what may be shown once it does.
  const [shown, setShown] = useState(null);
  // Real names behind the reviews whose authors asked not to be named. Kept out
  // of the testimonials table itself so the public copy never carries them, and
  // readable here only because RLS gates the identities table on is_admin().
  const [identities, setIdentities] = useState({});

  useEffect(() => { getHomeTestimonials().then((r) => setShown(r.enabled)); }, []);

  const toggleShown = async () => {
    const next = !shown;
    setShown(next); // optimistic: the switch answers immediately, reverts on failure
    const r = await setHomeTestimonials(next);
    if (!r.ok) { setShown(!next); return notify(r.error || "Action refusée."); }
    notify(next ? "Section affichée sur l'accueil." : "Section masquée de l'accueil.");
  };

  const load = () => {
    listTestimonialIdentities().then(setIdentities);
    return listAllTestimonials().then((r) => {
      setItems(r.items);
      setUnavailable(!r.ok);
      onCount?.(r.items.filter((x) => x.status === "pending").length); // keep the sidebar badge in sync
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const patch = async (id, status, msg) => {
    const r = await setTestimonialStatus(id, status);
    notify(r.ok ? msg : (r.error || "Action refusée."));
    load();
  };
  const feature = async (tm) => {
    const r = await setTestimonialFeatured(tm.id, !tm.featured);
    notify(r.ok ? (tm.featured ? "Retiré des avis mis en avant." : "Mis en avant sur l'accueil.") : "Action refusée.");
    load();
  };
  const remove = async (id) => {
    const r = await deleteTestimonial(id);
    notify(r.ok ? "Avis supprimé." : "Suppression refusée.");
    load();
  };

  if (unavailable) {
    return <UnavailableCard>Les avis nécessitent la table <span className="font-mono2">testimonials</span> — appliquez la migration <span className="font-mono2">20260729_testimonials.sql</span>.</UnavailableCard>;
  }
  const list = (items || []).filter((x) => filter === "all" || x.status === filter);
  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <h3 className={`font-display font-bold ${c.text}`}>Avis (accueil)</h3>
          <button onClick={toggleShown} disabled={shown === null} role="switch" aria-checked={!!shown} aria-label="Afficher les avis sur l'accueil"
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${shown ? "bg-blue-600" : c.track} ${shown === null ? "opacity-50" : ""}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${shown ? "translate-x-5" : ""}`} />
          </button>
        </div>
        <p className={`text-sm ${c.sub}`}>
          La section « Histoires de réussite » de la page d'accueil publique, affichée en diaporama. Désactivez-la pour
          la retirer entièrement — titre et invitation à donner son avis compris. Cela ne change rien aux avis
          eux-mêmes : ceux qui sont publiés le restent et réapparaissent tels quels à la réactivation.
        </p>
      </Card>
      <div className="flex gap-2 flex-wrap">
        {TM_FILTERS.map(([id, l]) => (
          <button key={id} onClick={() => setFilter(id)} className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${filter === id ? "bg-blue-600 text-white" : `border ${c.border} ${c.sub} ${c.hoverSoft}`}`}>
            {l}{id !== "all" && items ? ` · ${items.filter((x) => x.status === id).length}` : ""}
          </button>
        ))}
      </div>
      <Card className="p-6">
        {items === null ? (
          <SkeletonRows n={3} className="h-28" />
        ) : list.length === 0 ? (
          <EmptyState icon={Quote}
            title={filter === "pending" ? "Aucun avis à valider." : "Aucun avis dans cette catégorie."}
            sub={filter === "pending" ? "Les récits envoyés par les membres depuis leur profil arrivent ici." : null} />
        ) : (
          <div className="space-y-2">
            {list.map((tm) => (
              <div key={tm.id} className={`p-4 rounded-2xl border ${tm.status === "pending" ? "border-amber-500/40 bg-amber-500/5" : c.border}`}>
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  <Pill tone={TM_TONES[tm.status]}>{TM_LABELS[tm.status]}</Pill>
                  {tm.featured && <Pill tone="gold">Mis en avant</Pill>}
                  {/* An anonymous review still shows you who wrote it — you are
                      moderating a person, not a label — but says plainly that
                      the name is yours to read and not to publish. */}
                  {tm.anonymous ? (
                    <>
                      <Pill tone="blue"><EyeOff size={12} /> Nom masqué à sa demande</Pill>
                      <span className={`text-sm font-semibold ${c.text}`}>{identities[tm.id] || "nom non enregistré"}</span>
                      <span className={`text-xs ${c.faint}`}>publié sous « {tm.name} »</span>
                    </>
                  ) : (
                    <span className={`text-sm font-semibold ${c.text}`}>{tm.name}</span>
                  )}
                  <span className={`text-xs ${c.faint}`}>{tm.origin || "—"} · {tm.level || "niveau non précisé"} · {when(tm.createdAt)}</span>
                </div>
                <p className={`text-sm mt-1 whitespace-pre-wrap ${c.sub}`}>« {tm.body} »</p>
                <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                  {tm.status !== "approved" && <button onClick={() => patch(tm.id, "approved", "Avis publié sur l'accueil.")} className={`p-2 rounded-xl ${c.hoverSoft} text-emerald-500`} aria-label="Publier" title="Publier sur l'accueil"><Check size={16} /></button>}
                  {tm.status !== "rejected" && <button onClick={() => patch(tm.id, "rejected", "Avis refusé.")} className={`p-2 rounded-xl ${c.hoverSoft} text-rose-600`} aria-label="Refuser" title="Refuser"><XCircle size={15} /></button>}
                  {tm.status !== "pending" && <button onClick={() => patch(tm.id, "pending", "Avis remis en file.")} className={`p-2 rounded-xl ${c.hoverSoft} ${c.sub}`} aria-label="Remettre en file" title="Remettre en file"><RotateCcw size={15} /></button>}
                  {tm.status === "approved" && <button onClick={() => feature(tm)} className={`p-2 rounded-xl ${c.hoverSoft} ${tm.featured ? "text-[#b8860b]" : c.sub}`} aria-label="Mettre en avant" title={tm.featured ? "Retirer la mise en avant" : "Mettre en avant"}><Trophy size={15} /></button>}
                  <button onClick={() => remove(tm.id)} className={`p-2 rounded-xl ${c.hoverSoft} text-rose-600`} aria-label="Supprimer" title="Supprimer"><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- page ---------------------------------- */

export function Admin() {
  const { c } = useApp();
  const [tab, setTab] = useState("overview");
  const [newMessages, setNewMessages] = useState(0);
  const [newRequests, setNewRequests] = useState(0);
  const [newTestimonials, setNewTestimonials] = useState(0);
  const [newPartners, setNewPartners] = useState(0);

  // Sidebar badges: loaded once here (client-direct through the admin RLS
  // policies, so they work even without the serverless routes), then kept in
  // sync by each inbox tab whenever it (re)loads.
  useEffect(() => {
    listContactMessages().then((r) => setNewMessages((r.messages || []).filter((m) => m.status === "new").length));
    listSubscriptionRequests().then((r) => setNewRequests((r.requests || []).filter((x) => x.status === "new").length));
    listAllTestimonials().then((r) => setNewTestimonials(r.items.filter((x) => x.status === "pending").length));
    listPartnerApplications().then((r) => setNewPartners(r.items.filter((x) => x.status === "new").length));
  }, []);

  // The console's sections, grouped by purpose in the sidebar. `d` is the
  // one-line description shown in each section's header.
  // Order set by the owner (2026-10-26): Aperçu alone at the top, with no
  // heading (it is where the console opens), then Contenu, Pilotage,
  // Communauté, Sécurité.
  const groups = [
    { l: "", items: [
      { id: "overview", l: "Aperçu", icon: LayoutDashboard, d: "Les chiffres clés de la plateforme, en direct." },
    ] },
    { l: "Contenu", items: [
      { id: "home", l: "Accueil", icon: Megaphone, d: "Bandeau, annonce, statistiques et avis de l'accueil." },
      { id: "questions", l: "Sujets du mois", icon: FileText, d: "Les sujets du mois d'expression écrite et orale." },
      { id: "pricing", l: "Tarifs", icon: Coins, d: "Prix des passes, codes promo et liens cadeaux." },
    ] },
    { l: "Pilotage", items: [
      { id: "revenue", l: "Revenus", icon: Wallet, d: "Ventes et recettes, par période." },
      { id: "traffic", l: "Trafic", icon: Globe, d: "Visites du site et provenance du trafic." },
      { id: "usage", l: "Utilisation", icon: Gauge, d: "Consommation de l'IA, limites et incidents." },
    ] },
    { l: "Communauté", items: [
      { id: "users", l: "Utilisateurs", icon: Users, d: "Comptes, forfaits et accès." },
      { id: "requests", l: "Demandes", icon: Inbox, d: "Paiements en dinars à valider." },
      { id: "messages", l: "Messages", icon: MessageCircle, d: "Messages reçus par le formulaire de contact." },
      { id: "partners", l: "Partenaires", icon: Handshake, d: "Demandes des écoles, créateurs et autres partenaires." },
      { id: "emails", l: "Emails", icon: Mail, d: "Modèles des emails envoyés aux membres." },
    ] },
    { l: "Sécurité", items: [
      { id: "audit", l: "Journal", icon: ScrollText, d: "Historique des actions sensibles." },
    ] },
  ];
  const all = groups.flatMap((g) => g.items);
  const current = all.find((x) => x.id === tab) || all[0];
  // Accueil carries the testimonial queue, which lives in one of its sub-tabs.
  const badgeFor = (id) => (id === "messages" ? newMessages : id === "requests" ? newRequests : id === "home" ? newTestimonials : id === "partners" ? newPartners : 0);
  const Badge = ({ n, on }) => (n > 0 ? (
    <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-none flex items-center justify-center ${on ? "bg-blue-600 text-white" : "bg-rose-600 text-white"}`}>
      {n > 9 ? "9+" : n}
    </span>
  ) : null);

    return (
    <PageShell back wide eyebrow="Administration" title="Console de la plateforme" sub="Comptes, contenu, ventes et activité, en direct depuis la base de données.">
      {/* Console layout: a grouped section sidebar on desktop (sticky), a
          horizontally scrollable chip row on mobile; inbox sections carry a
          live counter. On a phone the single column is pinned to the screen
          width (minmax(0,1fr)): left to size itself, it grew to the widest
          thing inside — the chip row, a table — and the whole page scrolled
          sideways. */}
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
        <nav aria-label="Sections d'administration" className="min-w-0 lg:sticky lg:top-24">
          {/* Mobile: one scrolling row of chips. */}
          <div role="tablist" className="lg:hidden flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-2">
            {all.map((x) => {
              const on = tab === x.id;
              return (
                <button key={x.id} role="tab" aria-selected={on} onClick={() => setTab(x.id)}
                  className={`flex items-center gap-2 shrink-0 px-3.5 py-2 rounded-full text-sm font-semibold border ${on ? "bg-slate-900 text-white border-slate-900" : `${c.border} ${c.card} ${c.sub}`}`}>
                  <x.icon size={15} /> {x.l} <Badge n={badgeFor(x.id)} on={false} />
                </button>
              );
            })}
          </div>
          {/* Desktop: the sections grouped under small headings. */}
          <Card className="hidden lg:block p-3">
            {groups.map((g, gi) => (
              <div key={g.l || gi} className={gi ? `mt-3 pt-3 border-t ${c.border}` : ""}>
                {g.l && <p className={`px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest ${c.faint}`}>{g.l}</p>}
                <div role="tablist" className="space-y-0.5">
                  {g.items.map((x) => {
                    const on = tab === x.id;
                    return (
                      <button key={x.id} role="tab" aria-selected={on} onClick={() => setTab(x.id)}
                        className={`relative w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${on ? "bg-blue-600/10 text-blue-600" : `${c.sub} ${c.hoverSoft}`}`}>
                        {on && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-blue-600" aria-hidden="true" />}
                        <x.icon size={16} className="shrink-0" />
                        <span className="flex-1 text-left whitespace-nowrap">{x.l}</span>
                        <Badge n={badgeFor(x.id)} on={on} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </Card>
        </nav>
        <div role="tabpanel" className="min-w-0">
          {/* Section header: what this section is for. */}
          <div className={`flex items-center gap-3 mb-5 pb-5 border-b ${c.border}`}>
            <span className="w-11 h-11 rounded-2xl bg-blue-600 text-white grid place-items-center shrink-0"><current.icon size={20} /></span>
            <div className="min-w-0">
              <h2 className={`font-display font-extrabold text-xl leading-tight ${c.text}`}>{current.l}</h2>
              <p className={`text-sm ${c.faint}`}>{current.d}</p>
            </div>
          </div>
      {tab === "overview" && <OverviewTab go={setTab} />}
      {tab === "home" && <AccueilTab pendingTestimonials={newTestimonials} onTestimonialCount={setNewTestimonials} />}
      {tab === "users" && <UsersTab />}
      {tab === "pricing" && <TarifsSection />}
      {tab === "questions" && <SujetsManager />}
      {tab === "messages" && <MessagesTab onCount={setNewMessages} />}
      {tab === "partners" && <PartnersTab onCount={setNewPartners} />}
      {tab === "emails" && <EmailTemplatesTab />}
      {tab === "requests" && <SubscriptionRequestsTab onCount={setNewRequests} />}
      {tab === "revenue" && <RevenueTab />}
      {tab === "traffic" && <TrafficTab />}
      {tab === "usage" && <UsageTab />}
      {tab === "audit" && <AuditTab />}
        </div>
      </div>
    </PageShell>
  );
}
