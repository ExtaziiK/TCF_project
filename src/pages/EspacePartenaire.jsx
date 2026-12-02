import { useEffect, useMemo, useState } from "react";
import {
  Star, Copy, Check, Ticket, Wallet, TrendingUp, Users, CalendarDays, Handshake, ArrowRight, PauseCircle, School, Link2,
  UserPlus, Send, RotateCcw, XCircle, LayoutDashboard, Share2, MessageCircle, Mail, QrCode, Download, Lightbulb,
  Target, Gift, Eye, ListChecks, Sparkles, Facebook, Instagram, ChevronRight, X,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { PageShell, Card, Btn, Pill } from "@/components/common";
import { getPartnerSpace, invitePartnerUser } from "@/services/partnerService";
import { pathForRoute } from "@/constants/seo";

// « Espace partenaire » — what an activated partner sees once signed in with the
// address they applied with (api/_lib/public/partner.js, GET). Buyers are never
// named beyond « Imen B. »: a sale is a date, a pass and an amount.
//
// Redesigned 2026-12-01 around what partner/affiliate marketing says moves
// partners to act:
// - one hero with the money that is coming (« À recevoir ») and when, and the
//   two actions that earn it (share on WhatsApp, copy the link);
// - tabs instead of one long page: Accueil (what to do next), Partager (the
//   kit), Gains (the statement), Inviter (email invitations);
// - a first-steps checklist that starts half-done (endowed progress) and
//   ends at the first sale;
// - this month's goals as progress bars (goal gradient): the next commission
//   level, the next points level, the next bonus;
// - a funnel (visits → inscrits → ventes) with one tip for its weakest step;
// - a share kit: one-tap WhatsApp / Telegram / Facebook / email, ready-made
//   messages in French and Arabic, and a QR code to print for a classroom.

// The start of the point ladder (POINT_LEVELS[0] in api/_lib/partners.js),
// used only until the server's pointLevel arrives.
const PLAN_POINTS = { Starter: 8, Pro: 15, Ultimate: 40 };
const PLANS = ["Starter", "Pro", "Ultimate"];
const LEVEL_NAMES = ["Départ", "Niveau 1", "Niveau 2", "Niveau 3"];
const KIND_TITLES = { school: "École / centre de langues", teacher: "Professeur de français", creator: "Créateur de contenu", other: "Partenaire" };
const SOURCE_LABELS = { stripe: "Carte", dzd: "Virement" };
const METHOD_LABELS = { bank: "Virement bancaire", baridimob: "BaridiMob / CCP", cash: "Espèces", other: "Autre" };

// Per-viewer conveniences only (which tab, which first steps were done here).
const TAB_KEY = "passerelle.partnerTab";
const STEPS_KEY = "passerelle.partnerSteps";
const readStore = (k, fallback) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
const writeStore = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// Ready-made messages. They are content the partner sends to French- or
// Arabic-speaking candidates, so they stay in those languages whatever the UI.
function messages(link, pct) {
  const offerFr = pct ? ` Avec ce lien, tu as ${pct} % de réduction sur ton forfait.` : "";
  const offerAr = pct ? ` وبهذا الرابط تستفيد من تخفيض ${pct}% على اشتراكك.` : "";
  return [
    {
      id: "wa-fr", title: "WhatsApp (français)", icon: MessageCircle,
      text: `Bonjour 👋 Si tu prépares le TCF Canada, je te recommande TCF Passerelle : des quiz de compréhension orale et écrite, la correction de l'expression écrite et orale, et des TCF blancs en conditions réelles. Les 3 premiers quiz de chaque épreuve sont gratuits.${offerFr}\n👉 ${link}`,
    },
    {
      id: "wa-ar", title: "WhatsApp (العربية)", icon: MessageCircle, rtl: true,
      text: `السلام عليكم 👋 إذا كنت تحضّر لامتحان TCF Canada، أنصحك بمنصة TCF Passerelle: اختبارات في الفهم الشفهي والكتابي، تصحيح التعبير الكتابي والشفهي، وامتحانات تجريبية في ظروف الامتحان الحقيقي. أول 3 اختبارات في كل قسم مجانية.${offerAr}\n👉 ${link}`,
    },
    {
      id: "post", title: "Publication réseaux sociaux", icon: Share2,
      text: `🇨🇦 TCF Canada : la plateforme que je recommande 👇\n✅ 43 quiz de compréhension orale et 43 de compréhension écrite\n✅ Expression écrite et orale corrigées en détail\n✅ TCF blancs en conditions réelles\nLes 3 premiers quiz de chaque épreuve sont gratuits.${offerFr}\n👉 ${link}`,
    },
    {
      id: "email", title: "Email", icon: Mail, subject: "Pour préparer le TCF Canada",
      text: `Bonjour,\n\nPour préparer le TCF Canada, je vous recommande TCF Passerelle. Vous y trouverez des quiz de compréhension orale et écrite, la correction de l'expression écrite et orale, et des TCF blancs en conditions réelles.\n\nLes 3 premiers quiz de chaque épreuve sont gratuits : créez votre compte ici ${link}${pct ? `\n\nAvec ce lien, vous bénéficiez de ${pct} % de réduction sur votre forfait.` : ""}\n\nBonne préparation !`,
    },
  ];
}

// What works best, in the order a partner meets it.
const TIPS = [
  ["Recommandez ce que vous connaissez", "Faites un quiz vous-même avant d'en parler : une recommandation vécue convainc bien plus qu'une publicité."],
  ["Montrez plutôt qu'expliquez", "Une courte vidéo d'écran (un quiz, un score, une correction) en story ou dans un groupe WhatsApp donne envie de l'essayer."],
  ["Partagez au bon moment", "Avant une session d'examen, au début d'un cours ou juste après une séance de compréhension orale : c'est là que vos élèves cherchent de quoi s'entraîner."],
  ["Mettez votre lien là où on le cherche", "Bio Instagram ou TikTok, description YouTube, description du groupe WhatsApp, message épinglé : un lien toujours visible travaille pour vous."],
  ["Répétez, sans insister", "Une seule annonce ne suffit presque jamais. Un rappel par semaine, avec un angle différent (quiz gratuit, TCF blanc, correction), fonctionne mieux."],
  ["Imprimez votre QR code", "Affiché en classe ou glissé dans un support de cours, il permet à vos élèves de s'inscrire en 10 secondes depuis leur téléphone."],
  ["Mettez en avant la gratuité", "« Les 3 premiers quiz sont gratuits » lève la première hésitation : on s'inscrit d'abord, on achète quand on voit les progrès."],
];

const daysUntil = (iso) => Math.max(0, Math.ceil((new Date(iso) - new Date()) / 86400000));

export function EspacePartenaire() {
  const { c, t, lang, nav, user, notify } = useApp();
  const [space, setSpace] = useState(null); // null while loading
  const [copied, setCopied] = useState(null);
  const [tab, setTabState] = useState(() => readStore(TAB_KEY, "home"));
  const [steps, setSteps] = useState(() => readStore(STEPS_KEY, {}));
  const [igOpen, setIgOpen] = useState(false);

  useEffect(() => {
    let on = true;
    getPartnerSpace().then((r) => { if (on) setSpace(r); });
    return () => { on = false; };
  }, []);

  const reload = () => getPartnerSpace().then((r) => { if (r.ok) setSpace(r); });
  const setTab = (x) => { setTabState(x); writeStore(TAB_KEY, x); };
  const markStep = (k) => setSteps((s) => { if (s[k]) return s; const n = { ...s, [k]: true }; writeStore(STEPS_KEY, n); return n; });
  const locale = lang === "en" ? "en-CA" : "fr-FR";
  const money = (n, cur) => {
    try { return new Intl.NumberFormat(locale, { style: "currency", currency: cur, maximumFractionDigits: cur === "DZD" ? 0 : 2 }).format(n); } catch { return `${n} ${cur}`; }
  };
  // A bare day ("2026-12-28", the payout date) is that calendar day wherever
  // the partner is; read as UTC it showed the 27th west of Greenwich.
  const date = (iso) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  const month = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const copy = async (text, key) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1800); } catch { notify(text); }
    markStep("copied");
  };
  // Instagram takes nothing from a website (no share link, no pre-filled text):
  // a small guide says where the link goes (story sticker, caption, bio), with
  // a copy button for each, then opens Instagram.
  const shareInstagram = () => setIgOpen(true);

  if (space === null) {
    return (
      <PageShell eyebrow={t("Espace partenaire")} title="…">
        <div className={`h-44 rounded-3xl animate-pulse ${c.track}`} />
        <div className="mt-5 grid sm:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className={`h-28 rounded-3xl animate-pulse ${c.track}`} />)}</div>
      </PageShell>
    );
  }

  // Not (yet) a partner: say how this page gets opened, without guessing why.
  if (!space.ok || !space.partner) {
    return (
      <PageShell eyebrow={t("Espace partenaire")} title={t("Cet espace est réservé aux partenaires")}>
        <Card className="p-7 max-w-2xl">
          <p className={`text-sm leading-relaxed ${c.sub}`}>
            {space.ok
              ? <>{t("Si votre demande de partenariat a été acceptée, connectez-vous avec l'adresse email utilisée pour la demande, et vérifiez-la si ce n'est pas déjà fait. Votre compte actuel :")} <span className={`font-semibold ${c.text}`}>{user?.email}</span>.</>
              : t(space.error || "Votre espace n'a pas pu être chargé. Réessayez dans un instant.")}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Btn icon={ArrowRight} onClick={() => nav("partenaires")}>{t("Devenir partenaire")}</Btn>
            <Btn variant="ghost" onClick={() => nav("contact")}>{t("Nous contacter")}</Btn>
          </div>
        </Card>
      </PageShell>
    );
  }

  const { partner: p, summary, sales, payouts, referrals, invites } = space;
  const sub = `${t(KIND_TITLES[p.kind] || "Partenaire")} · ${t("partenaire depuis le")} ${date(p.since)}`;

  // A school without a referral code: only its agreement, and what comes next.
  if (!p.code) {
    return (
      <PageShell eyebrow={t("Espace partenaire")} title={p.name} sub={sub}>
        {p.status === "paused" && <PausedBanner />}
        <div className="grid lg:grid-cols-3 gap-5 items-start">
          {p.kind === "school" && (
            <Card className="p-6 min-w-0">
              <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><School size={14} /> {t("Votre accord")}</p>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-3"><dt className={c.sub}>{t("Places élèves")}</dt><dd className={`font-semibold ${c.text}`}>{p.seats ?? "—"}</dd></div>
                <div className="flex justify-between gap-3"><dt className={c.sub}>{t("Accès jusqu'au")}</dt><dd className={`font-semibold ${c.text}`}>{p.accessUntil ? date(p.accessUntil) : "—"}</dd></div>
              </dl>
            </Card>
          )}
          <div className={`${p.kind === "school" ? "lg:col-span-2" : "lg:col-span-3"} min-w-0 space-y-5`}>
            {p.status === "active" && <InviteCard invites={invites || []} date={date} onChange={reload} />}
            {p.kind === "school" ? <ClassesSoon /> : (
              <Card className="p-6 flex items-start gap-3">
                <Handshake size={20} className="text-blue-600 shrink-0 mt-0.5" />
                <p className={`text-sm ${c.sub}`}>{t("Votre partenariat est actif. Pour toute question sur notre collaboration, répondez à notre dernier email ou écrivez-nous.")}</p>
              </Card>
            )}
          </div>
        </div>
      </PageShell>
    );
  }

  // Point level: 0 = start, 1–3 = earned by inscrits who bought in one month.
  const lvl = p.pointLevel || { level: 0, points: PLAN_POINTS, monthBuyers: 0, nextLevel: { level: 1, min: 10, missing: 10 } };
  const ladder = p.pointLevels || [];
  // The referral link ties whoever signs up through it to this partner for
  // good (src/utils/referral.js); the code itself only matters to a buyer when
  // the partner gives a discount.
  const refUrl = `${window.location.origin}/?ref=${encodeURIComponent(p.code)}`;
  const totals = summary.totals || { sales: 0, commission: 0, paid: 0, due: 0 };
  // Earnings grid: each month, sales 1..threshold earn « base », the next ones « above ».
  const grid = p.grid || { base: {}, above: {}, threshold: 10 };
  const thisMonth = new Date().toISOString().slice(0, 7);
  const salesThisMonth = (summary.months || []).find((m) => m.month === thisMonth)?.sales || 0;
  // « 12 000 DA », as partners write it (Intl would say « DZD »).
  const dzd = (n) => `${Number(n || 0).toLocaleString(locale, { maximumFractionDigits: 0 })} DA`;
  const per = totals.pointsPerBonus || 500;
  const inCycle = (totals.points ?? 0) % per;
  const visits = referrals?.visits ?? 0;
  const signups = referrals?.signups ?? 0;
  const minimum = totals.minimum || 5000;
  const msgs = messages(refUrl, p.discountPct);
  const shareProps = { refUrl, msgs, onShare: () => markStep("shared"), onInstagram: shareInstagram, copy, copied };

  const TABS = [
    { id: "home", label: "Accueil", Icon: LayoutDashboard },
    { id: "share", label: "Partager", Icon: Share2 },
    { id: "earnings", label: "Mes gains", Icon: Wallet },
    ...(p.status === "active" ? [{ id: "invite", label: "Inviter", Icon: UserPlus }] : []),
  ];
  const current = TABS.some((x) => x.id === tab) ? tab : "home";

  return (
    <PageShell eyebrow={t("Espace partenaire")} title={p.name} sub={sub}>
      {p.status === "paused" && <PausedBanner />}

      {/* Hero: the money that is coming, when, and the two actions that earn more. */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 text-white p-6 md:p-8 shadow-lg">
        <div aria-hidden="true" className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-white/10" />
        <div aria-hidden="true" className="absolute right-24 -bottom-20 w-48 h-48 rounded-full bg-white/5" />
        <div className="relative grid lg:grid-cols-[1.2fr_1fr] gap-6 items-center">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-blue-100">{t("À recevoir")}</p>
            <p className="mt-1 font-display font-extrabold text-4xl md:text-5xl tracking-tight">{dzd(totals.due)}</p>
            <p className="mt-2 text-sm text-blue-100">
              {totals.nextPayout ? (
                totals.due >= minimum
                  ? <>{t("Versé le")} <strong className="text-white">{date(totals.nextPayout)}</strong> · {t("dans")} {daysUntil(totals.nextPayout)} {t(daysUntil(totals.nextPayout) > 1 ? "jours" : "jour")}</>
                  : <>{t("Versé le 28 du mois dès que votre solde atteint")} {dzd(minimum)}.{totals.due > 0 && <> {t("Encore")} <strong className="text-white">{dzd(minimum - totals.due)}</strong>.</>}</>
              ) : t("Versé le 28 de chaque mois, dès 5 000 DA.")}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href={`https://wa.me/?text=${encodeURIComponent(msgs[0].text)}`} target="_blank" rel="noopener noreferrer" onClick={() => markStep("shared")}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#25D366] text-white text-sm font-bold shadow hover:brightness-105 transition">
                <MessageCircle size={16} /> {t("Partager sur WhatsApp")}
              </a>
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(refUrl)}`} target="_blank" rel="noopener noreferrer" onClick={() => markStep("shared")}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#1877F2] text-white text-sm font-bold shadow hover:brightness-110 transition">
                <Facebook size={16} /> Facebook
              </a>
              <button type="button" onClick={shareInstagram}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white text-sm font-bold shadow hover:brightness-110 transition">
                <Instagram size={16} /> Instagram
              </button>
            </div>
            {/* « Copier mon lien » on its own line, centred under the share buttons (owner, 2026-12-02). */}
            <div className="mt-2 flex justify-center">
              <button type="button" onClick={() => copy(refUrl, "hero")}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-sm font-bold transition">
                {copied === "hero" ? <Check size={16} /> : <Copy size={16} />} {t(copied === "hero" ? "Lien copié !" : "Copier mon lien")}
              </button>
            </div>
          </div>
          {/* On a phone, three rows (label left, figure right): side by side they were cut off. */}
          <div className="grid sm:grid-cols-3 gap-2 sm:gap-2.5">
            {[
              [t("Gagné au total"), dzd(totals.earned ?? totals.commission)],
              [t("Déjà reçu"), dzd(totals.paid)],
              [t("Vos points"), `${totals.points ?? 0} pts`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-white/10 backdrop-blur px-3 py-2 sm:py-3 min-w-0 flex sm:block items-center justify-between gap-3">
                <p className="text-xs sm:text-[11px] font-semibold text-blue-100">{label}</p>
                <p className="sm:mt-1 font-display font-extrabold text-base sm:text-lg whitespace-nowrap">{value}</p>
              </div>
            ))}
            <div className="sm:col-span-3 rounded-2xl bg-white/10 px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100">
                <span className="flex items-center gap-1"><Gift size={12} /> {t("Prochain bonus")} {dzd(totals.bonusAmount || 5000)}</span>
                <span>{inCycle} / {per} pts</span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-white/20 overflow-hidden">
                <div className="h-full rounded-full bg-amber-300 transition-all duration-700" style={{ width: `${Math.max(3, (inCycle / per) * 100)}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs: a full-width bar of equal buttons, so all four fit on a phone. */}
      <div role="tablist" aria-label={t("Espace partenaire")}
        className={`mt-6 mb-5 grid gap-1 p-1 rounded-2xl sm:rounded-full border ${c.border} ${c.card} sm:inline-grid`}
        style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
        {TABS.map(({ id, label, Icon }) => {
          const on = current === id;
          return (
            <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setTab(id)}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-2 rounded-xl sm:rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${on ? "bg-blue-600 text-white" : `${c.sub} ${c.hoverSoft}`}`}>
              <Icon size={16} aria-hidden="true" /> {t(label)}
            </button>
          );
        })}
      </div>

      {current === "home" && (
        <HomeTab {...{ p, totals, sales, visits, signups, salesThisMonth, grid, lvl, ladder, inCycle, per, steps, dzd, date, setTab }} />
      )}
      {current === "share" && <ShareTab p={p} {...shareProps} />}
      {current === "earnings" && (
        <EarningsTab {...{ p, totals, summary, sales, payouts, grid, lvl, ladder, salesThisMonth, inCycle, per, dzd, money, date, month, minimum }} />
      )}
      {current === "invite" && (
        <div className="space-y-5 max-w-3xl">
          <InviteCard invites={invites || []} date={date} onChange={reload} />
          {(p.kind === "school" || p.kind === "teacher") && <ClassesSoon />}
        </div>
      )}
      {igOpen && <InstagramSheet refUrl={refUrl} text={msgs[2].text} onShare={() => markStep("shared")} onClose={() => setIgOpen(false)} />}
    </PageShell>
  );
}

// ─── Instagram ──────────────────────────────────────────────────────────────
function InstagramSheet({ refUrl, text, onShare, onClose }) {
  const { c, t } = useApp();
  const [done, setDone] = useState(null);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const copyIt = async (value, key) => {
    try { await navigator.clipboard.writeText(value); setDone(key); setTimeout(() => setDone(null), 1800); } catch { /* the text stays visible below */ }
    onShare();
  };
  // On a phone the system share sheet lists Instagram (private messages).
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const native = async () => { try { await navigator.share({ text, url: refUrl }); onShare(); } catch { /* dismissed */ } };
  const ways = [
    ["Dans une story", "Copiez votre lien, créez une story, touchez l'icône des stickers puis « Lien » et collez-le.", "Copier le lien", refUrl, "link"],
    ["Dans une publication ou un reel", "Copiez le texte ci-dessous et collez-le en légende. Ajoutez votre lien dans votre bio : les liens ne sont pas cliquables dans les légendes.", "Copier le texte", text, "text"],
    ["Dans votre bio", "Modifier le profil → Liens → Ajouter un lien externe, puis collez votre lien. Il reste visible en permanence.", "Copier le lien", refUrl, "bio"],
  ];
  const btn = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${c.border} ${c.hoverSoft} text-xs font-semibold ${c.text}`;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-10 sm:pt-16 overflow-y-auto" role="dialog" aria-modal="true" aria-label={t("Partager sur Instagram")}>
      <div className="absolute inset-0 bg-slate-950/60" onClick={onClose} />
      <Card className="relative w-full max-w-lg p-6 md:p-7 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 mb-1">
          <h3 className={`font-display font-bold text-lg flex items-center gap-2 ${c.text}`}>
            <span className="grid place-items-center w-8 h-8 rounded-xl bg-gradient-to-br from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white"><Instagram size={16} /></span>
            {t("Partager sur Instagram")}
          </h3>
          <button type="button" onClick={onClose} aria-label={t("Fermer")} className={`p-2 rounded-full ${c.hoverSoft} ${c.faint}`}><X size={17} /></button>
        </div>
        <p className={`text-sm ${c.sub}`}>{t("Instagram ne permet pas aux sites de publier à votre place : copiez ce qu'il faut, puis collez-le dans l'appli.")}</p>
        <ol className="mt-5 space-y-4">
          {ways.map(([title, desc, label, value, key], i) => (
            <li key={key} className="flex gap-3">
              <span className="shrink-0 grid place-items-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold">{i + 1}</span>
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${c.text}`}>{t(title)}</p>
                <p className={`mt-0.5 text-xs leading-relaxed ${c.sub}`}>{t(desc)}</p>
                <button type="button" onClick={() => copyIt(value, key)} className={`mt-2 ${btn}`}>
                  {done === key ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {t(done === key ? "Copié !" : label)}
                </button>
              </div>
            </li>
          ))}
        </ol>
        <p className={`mt-5 p-3 rounded-xl border ${c.border} text-xs whitespace-pre-wrap leading-relaxed ${c.sub}`}>{text}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer" onClick={onShare}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white text-sm font-bold hover:brightness-110">
            <Instagram size={16} /> {t("Ouvrir Instagram")}
          </a>
          {canNative && (
            <button type="button" onClick={native} className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border ${c.border} ${c.hoverSoft} text-sm font-semibold ${c.text}`}>
              <Send size={15} /> {t("Envoyer en message privé")}
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}

function PausedBanner() {
  const { c, t } = useApp();
  return (
    <Card className="p-4 mb-5 flex items-center gap-3 !border-amber-500/40 !bg-amber-500/5">
      <PauseCircle size={18} className="text-amber-600 shrink-0" />
      <p className={`text-sm ${c.text}`}>{t("Votre partenariat est en pause. Contactez-nous pour le réactiver.")}</p>
    </Card>
  );
}

function SectionTitle({ icon: Icon, children, tone = "text-blue-600", right }) {
  const { c } = useApp();
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Icon size={14} className={tone} /> {children}</p>
      {right}
    </div>
  );
}

function Bar({ value, max, tone = "from-blue-500 to-blue-700" }) {
  const { c } = useApp();
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={`h-2.5 rounded-full overflow-hidden ${c.track}`} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className={`h-full rounded-full bg-gradient-to-r ${tone} transition-all duration-700`} style={{ width: `${Math.max(pct ? 3 : 0, pct)}%` }} />
    </div>
  );
}

// ─── Accueil ────────────────────────────────────────────────────────────────
function HomeTab({ p, totals, sales, visits, signups, salesThisMonth, grid, lvl, ladder, inCycle, per, steps, dzd, date, setTab }) {
  const { c, t } = useApp();

  // First steps, from « espace activé » (already done) to the first sale.
  const checklist = [
    ["Votre espace est activé", true],
    ["Copiez votre lien de parrainage", steps.copied || steps.shared || visits > 0],
    ["Partagez-le sur WhatsApp ou vos réseaux", steps.shared || visits > 0],
    ["Première visite via votre lien", visits > 0],
    ["Premier inscrit", signups > 0],
    ["Première vente", totals.sales > 0],
  ];
  const done = checklist.filter(([, ok]) => ok).length;
  const nextIdx = checklist.findIndex(([, ok]) => !ok);

  // One tip for the weakest step of the funnel.
  const coach = visits === 0
    ? ["Commencez par partager votre lien", "Un simple message WhatsApp à vos élèves ou à vos contacts suffit pour démarrer. Des messages prêts à l'emploi vous attendent dans « Partager ».", "share"]
    : signups === 0
      ? ["Des personnes ont ouvert votre lien sans créer de compte", "Rappelez-leur que l'inscription est gratuite et que les 3 premiers quiz de chaque épreuve le sont aussi : c'est le meilleur argument pour passer à l'action.", "share"]
      : totals.sales === 0
        ? ["Vos inscrits découvrent la plateforme", "Relancez-les quelques semaines avant leur date d'examen : c'est souvent là qu'ils choisissent un forfait. Une vidéo d'un TCF blanc ou d'une correction aide beaucoup.", "share"]
        : salesThisMonth < grid.threshold
          ? ["Visez le palier 2 ce mois-ci", "Quelques ventes de plus ce mois-ci et chaque forfait suivant vous rapporte davantage, jusqu'à la fin du mois. Vos objectifs ci-dessous vous disent combien.", "share"]
          : ["Vous êtes au palier 2 : profitez-en", "Chaque vente de ce mois vous rapporte le montant majoré. C'est le bon moment pour une relance ou une nouvelle publication.", "share"];
  const nextLevel = lvl.nextLevel ? ladder.find((x) => x.level === lvl.nextLevel.level) : null;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

  // First steps (endowed progress: the first one is already done), until the first sale.
  const firstSteps = nextIdx === -1 ? null : (
      <Card className="p-5 md:p-6">
        <SectionTitle icon={ListChecks}>{t("Premiers pas")}</SectionTitle>
        <div className="flex items-center gap-3">
          <div className="flex-1"><Bar value={done} max={checklist.length} /></div>
          <span className={`text-xs font-semibold ${c.sub}`}>{done} / {checklist.length}</span>
        </div>
        <ol className="mt-4 space-y-2.5">
          {checklist.map(([label, ok], i) => (
            <li key={label} className={`flex items-center gap-2.5 text-sm ${ok ? c.faint : i === nextIdx ? `font-semibold ${c.text}` : c.sub}`}>
              <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 text-[11px] font-bold ${ok ? "bg-emerald-600 text-white" : i === nextIdx ? "bg-blue-600 text-white" : `border ${c.border}`}`}>
                {ok ? <Check size={13} /> : i + 1}
              </span>
              <span className={ok ? "line-through decoration-1" : ""}>{t(label)}</span>
            </li>
          ))}
        </ol>
      </Card>
  );

  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <div className="lg:col-span-2 min-w-0 space-y-5">
        {/* On a phone, the first steps come first. */}
        {firstSteps && <div className="lg:hidden">{firstSteps}</div>}

        {/* Next step: the coach. */}
        <Card className="p-5 md:p-6 !border-amber-500/30 bg-gradient-to-br from-amber-500/5 to-transparent">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-600 grid place-items-center shrink-0"><Lightbulb size={18} /></span>
            <div className="min-w-0">
              <p className={`text-xs font-bold uppercase tracking-widest ${c.faint}`}>{t("Votre prochaine étape")}</p>
              <p className={`mt-1 font-display font-bold text-lg ${c.text}`}>{t(coach[0])}</p>
              <p className={`mt-1 text-sm leading-relaxed ${c.sub}`}>{t(coach[1])}</p>
              <button type="button" onClick={() => setTab(coach[2])} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:underline">
                {t("Ouvrir le kit de partage")} <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </Card>

        {/* This month's goals (goal gradient). */}
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Target}>{t("Vos objectifs du mois")}</SectionTitle>
          <div className="space-y-5">
            <div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={`font-semibold ${c.text}`}>{t("Palier 2 des gains")}</span>
                <span className={`font-mono2 text-xs ${c.faint}`}>{Math.min(salesThisMonth, grid.threshold)} / {grid.threshold} {t("ventes")}</span>
              </div>
              <div className="mt-2"><Bar value={salesThisMonth} max={grid.threshold} tone="from-emerald-400 to-emerald-600" /></div>
              <p className={`mt-1.5 text-xs ${c.sub}`}>
                {salesThisMonth < grid.threshold
                  ? <>{t("Encore")} <strong className={c.text}>{grid.threshold - salesThisMonth}</strong> {t(grid.threshold - salesThisMonth > 1 ? "ventes" : "vente")} : {t("un Pro vous rapportera alors")} <strong className="text-emerald-600">{dzd(grid.above.Pro ?? 0)}</strong> {t("au lieu de")} {dzd(grid.base.Pro ?? 0)}.</>
                  : <strong className="text-emerald-600">{t("Palier 2 atteint : chaque vente du mois vous rapporte le montant majoré.")}</strong>}
              </p>
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={`font-semibold ${c.text}`}>{nextLevel ? <>{t("Points :")} {t(LEVEL_NAMES[nextLevel.level])}</> : t("Niveau de points maximum")}</span>
                <span className={`font-mono2 text-xs ${c.faint}`}>{lvl.monthBuyers} {nextLevel ? `/ ${nextLevel.min}` : ""} {t("inscrits acheteurs")}</span>
              </div>
              <div className="mt-2"><Bar value={lvl.monthBuyers} max={nextLevel ? nextLevel.min : 1} tone="from-amber-400 to-amber-600" /></div>
              <p className={`mt-1.5 text-xs ${c.sub}`}>
                {nextLevel
                  ? <>{t("Encore")} <strong className={c.text}>{lvl.nextLevel.missing}</strong> {t("inscrits acheteurs ce mois-ci : un Pro vous rapportera alors")} <strong className="text-amber-600">{nextLevel.points.Pro} pts</strong> {t("au lieu de")} {lvl.points?.Pro ?? PLAN_POINTS.Pro}.</>
                  : <strong className="text-amber-600">{t("Niveau 3 atteint : le maximum de points sur chaque vente.")}</strong>}
              </p>
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={`font-semibold ${c.text}`}>{t("Prochain bonus")} {dzd(totals.bonusAmount || 5000)}</span>
                <span className={`font-mono2 text-xs ${c.faint}`}>{inCycle} / {per} pts</span>
              </div>
              <div className="mt-2"><Bar value={inCycle} max={per} tone="from-amber-300 to-orange-500" /></div>
              <p className={`mt-1.5 text-xs ${c.sub}`}>{t("Encore")} <strong className={c.text}>{per - inCycle} pts</strong>{lvl.points?.Ultimate ? <>, {t("soit environ")} {Math.ceil((per - inCycle) / lvl.points.Ultimate)} Ultimate {t("ou")} {Math.ceil((per - inCycle) / (lvl.points.Pro || 15))} Pro</> : null}.</p>
            </div>
          </div>
        </Card>

        {/* Funnel. */}
        <Card className="p-5 md:p-6">
          <SectionTitle icon={TrendingUp}>{t("Votre lien en chiffres")}</SectionTitle>
          <div className="grid grid-cols-3 gap-2 items-stretch">
            {[
              [Eye, t("Visites"), visits, null],
              [Users, t("Inscrits"), signups, visits ? `${pct(signups, visits)} % ${t("des visites")}` : null],
              // Renewals can make sales outnumber inscrits; a rate over 100 % would only confuse.
              [TrendingUp, t("Ventes"), totals.sales, signups && totals.sales <= signups ? `${pct(totals.sales, signups)} % ${t("des inscrits")}` : null],
            ].map(([Icon, label, value, rate], i) => (
              <div key={label} className="relative">
                <div className={`h-full rounded-2xl border ${c.border} p-3 md:p-4`}>
                  <p className={`text-xs font-semibold flex items-center gap-1.5 ${c.faint}`}><Icon size={13} className="shrink-0" /> <span className="truncate">{label}</span></p>
                  <p className={`mt-1.5 font-display font-extrabold text-2xl ${c.text}`}>{value}</p>
                  {rate && <p className="text-[11px] font-semibold text-blue-600">{rate}</p>}
                </div>
                {i < 2 && <ChevronRight size={16} className={`hidden sm:block absolute top-1/2 -right-3 -translate-y-1/2 z-10 ${c.faint}`} aria-hidden="true" />}
              </div>
            ))}
          </div>
          <p className={`mt-3 text-xs ${c.faint}`}>{t("Visites : ouvertures de votre lien. Inscrits : comptes créés par votre lien ou vos invitations. Ventes : forfaits achetés par vos inscrits.")}</p>
        </Card>

        {/* Latest sales. */}
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Sparkles} right={sales?.length > 0 && (
            <button type="button" onClick={() => setTab("earnings")} className="text-xs font-semibold text-blue-600 hover:underline">{t("Tout voir")}</button>
          )}>{t("Dernières ventes")}</SectionTitle>
          {sales?.length ? (
            <div className="divide-y divide-slate-500/10">
              {sales.slice(0, 5).map((s, i) => (
                <div key={i} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-8 h-8 rounded-full bg-emerald-600/10 text-emerald-600 grid place-items-center shrink-0 text-xs font-bold">{(s.buyer_label || "?").slice(0, 1).toUpperCase()}</span>
                  <span className="flex-1 min-w-0">
                    <span className={`block truncate font-semibold ${c.text}`}>{s.buyer_label || t("Un inscrit")}</span>
                    <span className={`block text-xs ${c.faint}`}>{s.plan_key || s.plan || t("Abonnement")} · {date(s.occurred_at)}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold text-emerald-600">+{dzd(s.commission)}</span>
                    <span className="block text-[11px] font-semibold text-amber-600">+{s.points ?? 0} pts</span>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className={`text-sm ${c.sub}`}>{t("Aucune vente pour l'instant. Chaque forfait acheté par vos inscrits apparaîtra ici, avec ce qu'il vous rapporte.")}</p>
          )}
        </Card>
      </div>

      <div className="min-w-0 space-y-5">
        {/* First steps, beside the main column on a computer. */}
        {firstSteps && <div className="hidden lg:block">{firstSteps}</div>}

        {/* Earnings per pass, at their current level. */}
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Wallet}>{t("Ce que rapporte une vente")}</SectionTitle>
          <div className="space-y-2">
            {PLANS.map((k) => (
              <div key={k} className={`flex items-center justify-between gap-2 rounded-xl border ${c.border} px-3 py-2`}>
                <span className={`text-sm font-semibold ${c.text}`}>{k}</span>
                <span className="text-right">
                  <span className={`block font-display font-bold ${c.text}`}>{dzd((salesThisMonth >= grid.threshold ? grid.above[k] : grid.base[k]) ?? 0)}</span>
                  <span className="block text-[11px] font-semibold text-amber-600">+{lvl.points?.[k] ?? PLAN_POINTS[k]} pts</span>
                </span>
              </div>
            ))}
          </div>
          <p className={`mt-3 text-xs ${c.faint}`}>
            {salesThisMonth >= grid.threshold ? t("Montants du palier 2, jusqu'à la fin du mois.") : <>{t("Dès la")} {grid.threshold + 1}{t("e vente du mois :")} {PLANS.map((k) => dzd(grid.above[k] ?? 0)).join(" / ")}.</>}
          </p>
          {p.discountPct ? <p className={`mt-2 text-xs ${c.sub}`}><Ticket size={12} className="inline -mt-0.5 mr-1 text-blue-600" />{t("Vos élèves ont")} <strong className={c.text}>{p.discountPct} %</strong> {t("de réduction avec votre lien.")}</p> : null}
        </Card>

        {/* A tip of the day (same for everyone on a given day). */}
        <TipCard />
      </div>
    </div>
  );
}

function TipCard() {
  const { c, t } = useApp();
  const day = Math.floor(Date.now() / 86400000);
  const [i, setI] = useState(day % TIPS.length);
  const [h, d] = TIPS[i];
  return (
    <Card className="p-5 md:p-6">
      <SectionTitle icon={Lightbulb} tone="text-amber-500" right={
        <button type="button" onClick={() => setI((i + 1) % TIPS.length)} className="text-xs font-semibold text-blue-600 hover:underline">{t("Conseil suivant")}</button>
      }>{t("Le conseil du jour")}</SectionTitle>
      <p className={`font-semibold ${c.text}`}>{t(h)}</p>
      <p className={`mt-1 text-sm leading-relaxed ${c.sub}`}>{t(d)}</p>
    </Card>
  );
}

// ─── Partager ───────────────────────────────────────────────────────────────
function ShareTab({ p, refUrl, msgs, onShare, onInstagram, copy, copied }) {
  const { c, t } = useApp();
  const enc = encodeURIComponent;
  const short = msgs[0].text;
  const channels = [
    ["WhatsApp", `https://wa.me/?text=${enc(short)}`, "bg-[#25D366]", MessageCircle],
    ["Telegram", `https://t.me/share/url?url=${enc(refUrl)}&text=${enc(short.replace(`\n👉 ${refUrl}`, ""))}`, "bg-[#229ED9]", Send],
    ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${enc(refUrl)}`, "bg-[#1877F2]", Facebook],
    ["Instagram", null, "bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF]", Instagram],
    ["Email", `mailto:?subject=${enc(msgs[3].subject)}&body=${enc(msgs[3].text)}`, "bg-slate-600", Mail],
  ];
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const native = async () => {
    try { await navigator.share({ title: "TCF Passerelle", text: short.replace(`\n👉 ${refUrl}`, ""), url: refUrl }); onShare(); } catch { /* dismissed */ }
  };

  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <div className="lg:col-span-2 min-w-0 space-y-5">
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Link2}>{t("Votre lien de parrainage")}</SectionTitle>
          <div className="flex items-center gap-2">
            <span className="flex-1 min-w-0 truncate text-sm font-mono2 font-semibold px-3 py-2.5 rounded-xl border-2 border-blue-600/40 text-blue-600">{refUrl}</span>
            <Btn small icon={copied === "ref" ? Check : Copy} onClick={() => copy(refUrl, "ref")}>{t(copied === "ref" ? "Copié !" : "Copier")}</Btn>
          </div>
          <p className={`mt-2 text-xs ${c.faint}`}>{t("Chaque personne qui crée son compte par ce lien vous est rattachée pour toujours, et chacun de ses achats vous rapporte. Le lien est mémorisé 60 jours sur son appareil.")}</p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2">
            {channels.map(([name, href, bg, Icon]) => {
              const cls = `inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl ${bg} text-white text-sm font-semibold hover:brightness-110 transition`;
              return href
                ? <a key={name} href={href} target="_blank" rel="noopener noreferrer" onClick={onShare} className={cls}><Icon size={16} /> {name}</a>
                : <button key={name} type="button" onClick={onInstagram} className={cls}><Icon size={16} /> {name}</button>;
            })}
          </div>
          <p className={`mt-2 text-xs ${c.faint}`}>{t("Instagram : un petit guide vous montre où coller votre lien (story, publication, bio).")}</p>
          {canNative && (
            <button type="button" onClick={native} className={`mt-2 w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border ${c.border} ${c.hoverSoft} text-sm font-semibold ${c.text}`}>
              <Share2 size={16} /> {t("Autres applications (TikTok, SMS…)")}
            </button>
          )}
          {p.discountPct ? (
            <div className={`mt-4 pt-4 border-t ${c.border}`}>
              <p className={`text-xs font-semibold mb-1.5 flex items-center gap-1.5 ${c.sub}`}><Ticket size={13} /> {t("Votre code")}</p>
              <div className="flex items-center gap-2">
                <span className="flex-1 min-w-0 text-center px-3 py-2 rounded-xl border-2 border-dashed border-blue-600 bg-blue-600/5 font-mono2 font-extrabold text-lg tracking-[0.2em] text-blue-600 truncate">{p.code}</span>
                <button type="button" onClick={() => copy(p.code, "code")} aria-label={t("Copier le code")} className={`p-2.5 rounded-xl border ${c.border} ${c.hoverSoft} ${c.sub}`}>{copied === "code" ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}</button>
              </div>
              <p className={`mt-1.5 text-xs ${c.faint}`}>{t("Vos élèves obtiennent")} <strong className={c.text}>{p.discountPct} %</strong> {t("de réduction : il s'applique tout seul avec votre lien.")}</p>
            </div>
          ) : null}
        </Card>

        <Card className="p-5 md:p-6">
          <SectionTitle icon={MessageCircle}>{t("Messages prêts à envoyer")}</SectionTitle>
          <p className={`-mt-1 mb-4 text-sm ${c.sub}`}>{t("Votre lien est déjà dedans. Copiez, adaptez si vous le souhaitez, et envoyez.")}</p>
          <div className="grid md:grid-cols-2 gap-3">
            {msgs.map((m) => (
              <div key={m.id} className={`rounded-2xl border ${c.border} p-4 flex flex-col min-w-0`}>
                <p className={`text-sm font-semibold flex items-center gap-2 ${c.text}`}><m.icon size={15} className="text-blue-600" /> {t(m.title)}</p>
                <p dir={m.rtl ? "rtl" : "ltr"} className={`mt-2 text-sm leading-relaxed whitespace-pre-line break-words flex-1 ${c.sub} ${m.rtl ? "text-right" : ""}`}>{m.text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn small variant="ghost" icon={copied === m.id ? Check : Copy} onClick={() => { copy(m.subject ? `${m.subject}\n\n${m.text}` : m.text, m.id); onShare(); }}>{t(copied === m.id ? "Copié !" : "Copier")}</Btn>
                  {m.id !== "email" && (
                    <a href={`https://wa.me/?text=${encodeURIComponent(m.text)}`} target="_blank" rel="noopener noreferrer" onClick={onShare}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#25D366] text-white text-xs font-semibold hover:brightness-110">
                      <MessageCircle size={13} /> WhatsApp
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="min-w-0 space-y-5">
        <QrCard url={refUrl} code={p.code} />
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Lightbulb} tone="text-amber-500">{t("Ce qui marche le mieux")}</SectionTitle>
          <ul className="space-y-3">
            {TIPS.map(([h, d]) => (
              <li key={h} className="flex gap-2.5">
                <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <span className={`block text-sm font-semibold ${c.text}`}>{t(h)}</span>
                  <span className={`block text-xs leading-relaxed ${c.sub}`}>{t(d)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

// The referral link as a QR code (qrcode-generator, loaded on demand), shown as
// SVG and downloadable as a print-ready PNG with the code under it.
function QrCard({ url, code }) {
  const { c, t } = useApp();
  const [qr, setQr] = useState(null);
  useEffect(() => {
    let on = true;
    import("qrcode-generator").then((m) => {
      const make = m.default || m;
      const q = make(0, "M");
      q.addData(url);
      q.make();
      if (on) setQr(q);
    }).catch(() => {});
    return () => { on = false; };
  }, [url]);

  const cells = useMemo(() => {
    if (!qr) return null;
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) d += `M${col} ${r}h1v1h-1z`;
    return { n, d };
  }, [qr]);

  const download = () => {
    if (!qr) return;
    const n = qr.getModuleCount();
    const scale = 24, pad = 4 * scale, size = n * scale + pad * 2, foot = 140;
    const cv = document.createElement("canvas");
    cv.width = size; cv.height = size + foot;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = "#0f172a";
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(pad + col * scale, pad + r * scale, scale, scale);
    g.textAlign = "center";
    g.font = "bold 44px sans-serif";
    g.fillText("Préparez le TCF Canada", size / 2, size + 20);
    g.font = "32px sans-serif";
    g.fillStyle = "#2563eb";
    g.fillText(`tcfpasserelle.com · ${code}`, size / 2, size + 80);
    const a = document.createElement("a");
    a.href = cv.toDataURL("image/png");
    a.download = `qr-tcf-passerelle-${code}.png`;
    a.click();
  };

  return (
    <Card className="p-5 md:p-6">
      <SectionTitle icon={QrCode}>{t("Votre QR code")}</SectionTitle>
      <div className="mx-auto w-48 h-48 rounded-2xl bg-white p-3 grid place-items-center border border-slate-200">
        {cells ? (
          <svg viewBox={`0 0 ${cells.n} ${cells.n}`} className="w-full h-full" shapeRendering="crispEdges" role="img" aria-label={t("QR code de votre lien de parrainage")}>
            <path d={cells.d} fill="#0f172a" />
          </svg>
        ) : <div className="w-full h-full rounded-xl animate-pulse bg-slate-100" />}
      </div>
      <p className={`mt-3 text-xs text-center ${c.faint}`}>{t("À imprimer pour votre salle de classe, vos flyers ou vos stories : on le scanne, on s'inscrit.")}</p>
      <div className="mt-3 flex justify-center">
        <Btn small icon={Download} disabled={!qr} onClick={download}>{t("Télécharger (PNG)")}</Btn>
      </div>
    </Card>
  );
}

// ─── Mes gains ──────────────────────────────────────────────────────────────
function EarningsTab({ totals, summary, sales, payouts, grid, lvl, ladder, salesThisMonth, inCycle, per, dzd, money, date, month, minimum }) {
  const { c, t } = useApp();
  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <div className="min-w-0 space-y-5">
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Wallet}>{t("Vos gains par forfait")}</SectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className={`text-[11px] ${c.faint}`}>
                <th className="text-left font-semibold pb-1.5" />
                <th className="text-right font-semibold pb-1.5">{t("1re à")} {grid.threshold}{t("e vente du mois")}</th>
                <th className="text-right font-semibold pb-1.5">{t("À partir de la")} {grid.threshold + 1}{t("e")}</th>
              </tr>
            </thead>
            <tbody>
              {PLANS.map((k) => (
                <tr key={k}>
                  <td className={`py-1 ${c.sub}`}>{k}</td>
                  <td className={`py-1 text-right font-display font-bold ${c.text}`}>{dzd(grid.base[k] ?? 0)}</td>
                  <td className="py-1 text-right font-display font-bold text-emerald-600">{dzd(grid.above[k] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`mt-3 text-sm ${c.sub}`}>
            {t("Ce mois-ci :")} <strong className={c.text}>{salesThisMonth} {t(salesThisMonth > 1 ? "ventes" : "vente")}</strong>
            {salesThisMonth < grid.threshold
              ? <> — {t("encore")} {grid.threshold - salesThisMonth} {t("avant le palier 2.")}</>
              : <> — <strong className="text-emerald-600">{t("palier 2 atteint !")}</strong></>}
          </p>
          <p className={`mt-2 text-xs ${c.faint}`}>{t("Chaque achat compte, y compris le renouvellement d'un inscrit. Le compte des ventes repart à zéro le 1er de chaque mois.")}</p>
        </Card>

        {/* Points: every pass earns some; every 500 reached is a 5 000 DA bonus. */}
        <Card className="p-5 md:p-6">
          <SectionTitle icon={Star} tone="text-amber-500" right={<Pill tone={lvl.level ? "amber" : "slate"}>{t(LEVEL_NAMES[lvl.level] || "Départ")}</Pill>}>{t("Vos points")}</SectionTitle>
          <p className={`font-display font-extrabold text-3xl ${c.text}`}>{totals.points ?? 0} <span className={`text-sm font-semibold ${c.faint}`}>pts</span></p>
          <div className="mt-3"><Bar value={inCycle} max={per} tone="from-amber-400 to-amber-600" /></div>
          <p className={`mt-2 text-sm ${c.sub}`}>{inCycle} / {per} pts — {t("encore")} <strong className={c.text}>{per - inCycle} pts</strong> {t("pour votre prochain bonus de")} <strong className="text-amber-600">{dzd(totals.bonusAmount || 5000)}</strong>.</p>
          {totals.bonuses > 0 && <p className={`mt-1 text-xs ${c.faint}`}>{t("Bonus déjà obtenus :")} <strong className={c.text}>{totals.bonuses}</strong> ({dzd(totals.bonus)}).</p>}
          {ladder.length > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              {ladder.map((x) => (
                <div key={x.level} className={`px-3 py-2 rounded-xl border text-xs ${x.level === lvl.level ? "border-amber-500 bg-amber-500/10" : c.border}`}>
                  <p className={`font-semibold ${x.level === lvl.level ? "text-amber-600" : c.text}`}>{t(LEVEL_NAMES[x.level])}</p>
                  <p className={c.faint}>{x.min ? <>{x.min}+ {t("inscrits acheteurs / mois")}</> : t("au départ")}</p>
                  <p className={`mt-0.5 font-mono2 ${c.sub}`}>{x.points.Starter} / {x.points.Pro} / {x.points.Ultimate}</p>
                </div>
              ))}
            </div>
          )}
          {lvl.dropsAt && (
            <p className={`mt-3 text-xs ${c.faint}`}>{t("Votre niveau est conservé tant qu'un inscrit achète au moins une fois tous les 3 mois : prochain achat avant le")} {date(lvl.dropsAt)}.</p>
          )}
        </Card>

        <p className={`text-sm flex items-start gap-2 ${c.sub}`}>
          <CalendarDays size={15} className="text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {totals.nextPayout && <>{t("Prochain versement :")} <strong className={c.text}>{date(totals.nextPayout)}</strong>. </>}
            {totals.due > 0 && totals.due < minimum && <>{t("Votre solde sera versé dès qu'il atteindra")} {dzd(minimum)}. </>}
            <a href={pathForRoute("partner-program")} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{t("Conditions du programme")}</a>
          </span>
        </p>
      </div>

      <div className="lg:col-span-2 min-w-0 space-y-5">
        {totals.sales === 0 && (
          <Card className="p-7 text-center">
            <TrendingUp size={28} className="text-blue-600 mx-auto" />
            <p className={`mt-3 font-display font-bold ${c.text}`}>{t("Aucune vente pour l'instant")}</p>
            <p className={`mt-1 text-sm ${c.sub}`}>{t("Partagez votre lien : chaque forfait acheté par vos inscrits apparaîtra ici, avec ce qu'il vous rapporte.")}</p>
          </Card>
        )}

        {summary.months?.length > 0 && (
          <Card className="p-5 md:p-6">
            <SectionTitle icon={CalendarDays}>{t("Relevé mensuel")}</SectionTitle>
            <div className="divide-y divide-slate-500/10">
              {summary.months.map((m) => (
                <div key={m.month} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                  <span className={`flex-1 min-w-[8rem] capitalize ${c.text}`}>{month(m.month)}</span>
                  <span className={c.sub}>{m.sales} {t(m.sales > 1 ? "ventes" : "vente")}</span>
                  <span className={`w-28 text-right font-semibold ${c.text}`}>{dzd(m.earned ?? m.commission)}</span>
                  {m.bonus > 0 && <Pill tone="amber">{t("dont bonus")} {dzd(m.bonus)}</Pill>}
                  {m.settled
                    ? <Pill tone="green">{t("Payé le")} {date(m.paidAt)}</Pill>
                    : m.paid > 0 ? <Pill tone="amber">{t("Payé en partie")}</Pill>
                    : m.commission > 0 ? <Pill tone="amber">{t("À recevoir")}</Pill> : null}
                </div>
              ))}
            </div>
          </Card>
        )}

        {totals.sales > 0 && (
          <Card className="p-5 md:p-6">
            <SectionTitle icon={TrendingUp}>{t("Par forfait")}</SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {(summary.byPlan || []).map((b) => (
                <div key={b.plan} className={`rounded-xl border ${c.border} p-3 min-w-0`}>
                  <p className={`text-sm font-semibold ${c.text}`}>{b.plan}</p>
                  <p className={`text-xs ${c.sub}`}>{b.sales} {t(b.sales > 1 ? "ventes" : "vente")}</p>
                  <p className={`mt-1 font-display font-bold truncate ${b.commission ? "text-emerald-600" : c.faint}`}>{dzd(b.commission)}</p>
                </div>
              ))}
            </div>
          </Card>
        )}

        {sales?.length > 0 && (
          <Card className="p-5 md:p-6">
            <SectionTitle icon={Sparkles}>{t("Vos ventes")}</SectionTitle>
            <div className="divide-y divide-slate-500/10">
              {sales.slice(0, 50).map((s, i) => (
                <div key={i} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                  <span className={`w-28 shrink-0 ${c.sub}`}>{date(s.occurred_at)}</span>
                  <span className={`flex-1 min-w-0 truncate font-semibold ${c.text}`}>{s.buyer_label || t("Un inscrit")}</span>
                  <span className={c.sub}>{s.plan_key || s.plan || t("Abonnement")}</span>
                  <Pill tone="slate">{t(SOURCE_LABELS[s.source] || s.source)}</Pill>
                  <span className="w-14 text-right text-xs font-semibold text-amber-600">+{s.points ?? 0} pts</span>
                  <span className="w-24 text-right font-semibold text-emerald-600">+{dzd(s.commission)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {payouts?.length > 0 && (
          <Card className="p-5 md:p-6">
            <SectionTitle icon={Check}>{t("Versements reçus")}</SectionTitle>
            <div className="divide-y divide-slate-500/10">
              {payouts.map((x, i) => (
                <div key={i} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                  <span className={`w-28 shrink-0 ${c.sub}`}>{date(x.paid_at)}</span>
                  <span className={`flex-1 min-w-0 truncate ${c.sub}`}>{x.period ? <span className="capitalize">{month(x.period)}</span> : null}{x.period && x.method ? " · " : ""}{t(METHOD_LABELS[x.method] || "")}{x.note ? ` · ${x.note}` : ""}</span>
                  <span className={`font-semibold ${c.text}`}>{!x.currency || x.currency === "DZD" ? dzd(x.amount) : money(x.amount, x.currency)}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function ClassesSoon() {
  const { c, t } = useApp();
  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 grid place-items-center shrink-0"><Users size={18} /></span>
        <div>
          <p className={`font-display font-bold ${c.text}`}>{t("Vos classes")} <span className="ml-1 align-middle"><Pill tone="amber">{t("Bientôt")}</Pill></span></p>
          <p className={`mt-1 text-sm ${c.sub}`}>{t("Créez une classe, partagez son lien d'inscription, et suivez la progression de chaque élève : quiz, scores en compréhension, TCF blancs et niveau NCLC estimé.")}</p>
        </div>
      </div>
    </Card>
  );
}

// « Inviter des élèves »: the partner types one or more addresses; each gets an
// account and an email to choose a password (api/_lib/public/partner.js,
// "invite"). Sent one by one so each address gets its own answer.
function InviteCard({ invites, date, onChange }) {
  const { c, t, notify } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]); // [{ email, ok, message }]
  const [resending, setResending] = useState(null);

  const send = async () => {
    const emails = [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    if (!emails.length) return notify(t("Saisissez au moins une adresse email."));
    setBusy(true);
    const out = [];
    for (const email of emails) {
      const r = await invitePartnerUser(email);
      out.push({ email, ok: r.ok, message: r.ok ? t(r.resent ? "Invitation renvoyée" : "Invitation envoyée") : t(r.error || "Échec de l'envoi") });
      setResults([...out]);
    }
    setBusy(false);
    // Keep only the addresses that failed, so they can be fixed and sent again.
    if (out.some((x) => x.ok)) { setText(out.filter((x) => !x.ok).map((x) => x.email).join("\n")); onChange(); }
  };
  const resend = async (email) => {
    setResending(email);
    const r = await invitePartnerUser(email);
    setResending(null);
    notify(r.ok ? t("Invitation renvoyée.") : t(r.error || "Échec de l'envoi"));
    if (r.ok) onChange();
  };
  const activated = invites.filter((x) => x.activated).length;

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 grid place-items-center shrink-0"><UserPlus size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className={`font-display font-bold ${c.text}`}>{t("Inviter des élèves")}</p>
          <p className={`mt-1 text-sm ${c.sub}`}>{t("Saisissez leur adresse email : chacun reçoit un email pour choisir son mot de passe et activer son compte. Ils deviennent vos inscrits dès l'envoi.")}</p>
        </div>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={t("eleve1@exemple.com, eleve2@exemple.com…")}
        className={`mt-4 w-full px-4 py-3 rounded-2xl border text-sm outline-none focus:border-blue-600 ${c.inputCls}`} />
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        <Btn small icon={Send} disabled={busy || !text.trim()} onClick={send}>{t(busy ? "Envoi…" : "Envoyer les invitations")}</Btn>
        <span className={`text-xs ${c.faint}`}>{t("Jusqu'à 20 adresses à la fois, 30 par jour.")}</span>
      </div>
      {results.length > 0 && (
        <ul className="mt-3 space-y-1">
          {results.map((r) => (
            <li key={r.email} className={`text-sm flex items-start gap-2 ${r.ok ? "text-emerald-600" : "text-rose-600"}`}>
              {r.ok ? <Check size={15} className="shrink-0 mt-0.5" /> : <XCircle size={15} className="shrink-0 mt-0.5" />}
              <span className="min-w-0"><span className="font-semibold">{r.email}</span> — {r.message}</span>
            </li>
          ))}
        </ul>
      )}
      {invites.length > 0 && (
        <div className="mt-5">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className={`text-xs font-bold uppercase tracking-widest ${c.faint}`}>{t("Vos invitations")}</p>
            <span className={`text-xs ${c.sub}`}>{activated} / {invites.length} {t("activées")}</span>
          </div>
          <div className="divide-y divide-slate-500/10">
            {invites.map((x) => (
              <div key={x.email} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                <span className={`flex-1 min-w-0 truncate ${c.text}`}>{x.email}</span>
                <span className={`text-xs ${c.faint}`}>{date(x.invitedAt)}</span>
                {x.activated ? <Pill tone="green">{t("Activé")}</Pill> : x.gone ? <Pill tone="slate">{t("Compte supprimé")}</Pill> : <Pill tone="amber">{t("En attente")}</Pill>}
                {!x.activated && !x.gone && (
                  <button type="button" onClick={() => resend(x.email)} disabled={resending === x.email}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 disabled:opacity-50">
                    <RotateCcw size={12} /> {t(resending === x.email ? "Envoi…" : "Renvoyer")}
                  </button>
                )}
              </div>
            ))}
          </div>
          {invites.length - activated > 0 && (
            <p className={`mt-3 text-xs ${c.faint}`}>{t("Astuce : une invitation en attente depuis quelques jours ? Renvoyez-la et prévenez la personne par WhatsApp, l'email arrive parfois dans les indésirables.")}</p>
          )}
        </div>
      )}
    </Card>
  );
}
