import { useEffect, useState } from "react";
import { Star, Copy, Check, Ticket, Wallet, TrendingUp, Users, CalendarDays, Handshake, ArrowRight, PauseCircle, School, Link2, UserPlus, Send, RotateCcw, XCircle } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { PageShell, Card, Btn, Pill } from "@/components/common";
import { getPartnerSpace, invitePartnerUser } from "@/services/partnerService";
import { pathForRoute } from "@/constants/seo";

// « Espace partenaire » — what an activated partner sees once signed in with the
// address they applied with (api/_lib/public/partner.js, GET): their code and
// how to share it, the sales it brought, the commission earned and paid, and,
// for a school, the seats of the agreement. Buyers are never named: a sale is a
// date, a pass and an amount. Classes and student progress come next.

// The start of the point ladder (POINT_LEVELS[0] in api/_lib/partners.js),
// used only until the server's pointLevel arrives.
const PLAN_POINTS = { Starter: 8, Pro: 15, Ultimate: 40 };
const LEVEL_NAMES = ["Départ", "Niveau 1", "Niveau 2", "Niveau 3"];
const KIND_TITLES = { school: "École / centre de langues", teacher: "Professeur de français", creator: "Créateur de contenu", other: "Partenaire" };
const SOURCE_LABELS = { stripe: "Carte", dzd: "Virement" };
const METHOD_LABELS = { bank: "Virement bancaire", baridimob: "BaridiMob / CCP", cash: "Espèces", other: "Autre" };

export function EspacePartenaire() {
  const { c, t, lang, nav, user, notify } = useApp();
  const [space, setSpace] = useState(null); // null while loading
  const [copied, setCopied] = useState(null);

  useEffect(() => {
    let on = true;
    getPartnerSpace().then((r) => { if (on) setSpace(r); });
    return () => { on = false; };
  }, []);

  const reload = () => getPartnerSpace().then((r) => { if (r.ok) setSpace(r); });
  const locale = lang === "en" ? "en-CA" : "fr-FR";
  const money = (n, cur) => {
    try { return new Intl.NumberFormat(locale, { style: "currency", currency: cur, maximumFractionDigits: cur === "DZD" ? 0 : 2 }).format(n); } catch { return `${n} ${cur}`; }
  };
  const date = (iso) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  const month = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const copy = async (text, key) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1800); } catch { notify(text); }
  };

  if (space === null) {
    return (
      <PageShell eyebrow={t("Espace partenaire")} title="…">
        <div className="grid sm:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className={`h-28 rounded-3xl animate-pulse ${c.track}`} />)}</div>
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
  // Point level: 0 = start, 1–3 = earned by inscrits who bought in one month.
  const lvl = p.pointLevel || { level: 0, points: PLAN_POINTS, monthBuyers: 0, nextLevel: { level: 1, min: 10, missing: 10 } };
  const ladder = p.pointLevels || [];
  // The referral link ties whoever signs up through it to this partner for
  // good (src/utils/referral.js); the code itself only matters to a buyer when
  // the partner gives a discount.
  const refUrl = p.code ? `${window.location.origin}/?ref=${encodeURIComponent(p.code)}` : null;
  const totals = summary.totals || { sales: 0, commission: 0, paid: 0, due: 0 };
  // Earnings grid: each month, sales 1..threshold earn « base », the next ones « above ».
  const grid = p.grid || { base: {}, above: {}, threshold: 10 };
  const thisMonth = new Date().toISOString().slice(0, 7);
  const salesThisMonth = (summary.months || []).find((m) => m.month === thisMonth)?.sales || 0;
  const dzd = (n) => money(n, "DZD");

  return (
    <PageShell eyebrow={t("Espace partenaire")} title={p.name} sub={`${t(KIND_TITLES[p.kind] || "Partenaire")} · ${t("partenaire depuis le")} ${date(p.since)}`}>
      {p.status === "paused" && (
        <Card className="p-4 mb-5 flex items-center gap-3 !border-amber-500/40 !bg-amber-500/5">
          <PauseCircle size={18} className="text-amber-600 shrink-0" />
          <p className={`text-sm ${c.text}`}>{t("Votre partenariat est en pause. Contactez-nous pour le réactiver.")}</p>
        </Card>
      )}

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        {p.code ? (
          <div className="lg:col-span-1 min-w-0 space-y-5">
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Link2 size={14} /> {t("Votre lien de parrainage")}</p>
              <div className="mt-3 flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-sm font-mono2 font-semibold px-3 py-2.5 rounded-xl border-2 border-blue-600/40 text-blue-600">{refUrl}</span>
                <button type="button" onClick={() => copy(refUrl, "ref")} aria-label={t("Copier le lien")} className={`p-2.5 rounded-xl border ${c.border} ${c.hoverSoft} ${c.sub}`}>{copied === "ref" ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}</button>
              </div>
              <p className={`mt-2 text-xs ${c.faint}`}>{t("Partagez-le avec vos élèves, vos amis ou votre audience : chaque personne qui crée son compte par ce lien vous est rattachée pour toujours, et chacun de ses achats vous rapporte.")}</p>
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
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Wallet size={14} /> {t("Vos gains par forfait")}</p>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className={`text-[11px] ${c.faint}`}>
                    <th className="text-left font-semibold pb-1.5" />
                    <th className="text-right font-semibold pb-1.5">{t("1re à")} {grid.threshold}{t("e vente du mois")}</th>
                    <th className="text-right font-semibold pb-1.5">{t("À partir de la")} {grid.threshold + 1}{t("e")}</th>
                  </tr>
                </thead>
                <tbody>
                  {["Starter", "Pro", "Ultimate"].map((k) => (
                    <tr key={k}>
                      <td className={`py-1 ${c.sub}`}>{k} <span className="text-[11px] font-semibold text-amber-600">+{lvl.points?.[k] ?? PLAN_POINTS[k]} pts</span></td>
                      <td className={`py-1 text-right font-display font-bold ${c.text}`}>{dzd(grid.base[k] ?? 0)}</td>
                      <td className="py-1 text-right font-display font-bold text-emerald-600">{dzd(grid.above[k] ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* Where they stand this month: the bracket resets on the 1st. */}
              <p className={`mt-3 text-sm ${c.sub}`}>
                {t("Ce mois-ci :")} <strong className={c.text}>{salesThisMonth} {t(salesThisMonth > 1 ? "ventes" : "vente")}</strong>
                {salesThisMonth < grid.threshold
                  ? <> — {t("encore")} {grid.threshold - salesThisMonth} {t("avant le palier 2.")}</>
                  : <> — <strong className="text-emerald-600">{t("palier 2 atteint !")}</strong></>}
              </p>
              <p className={`mt-3 text-xs ${c.faint}`}>{t("Sur chaque achat de vos inscrits, par carte ou en dinars, à vie. Versé le 28 de chaque mois, dès 5 000 DA.")}</p>
            </Card>
          </div>
        ) : p.kind === "school" ? (
          <Card className="p-6 lg:col-span-1 min-w-0">
            <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><School size={14} /> {t("Votre accord")}</p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className={c.sub}>{t("Places élèves")}</dt><dd className={`font-semibold ${c.text}`}>{p.seats ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className={c.sub}>{t("Accès jusqu'au")}</dt><dd className={`font-semibold ${c.text}`}>{p.accessUntil ? date(p.accessUntil) : "—"}</dd></div>
            </dl>
          </Card>
        ) : null}

        <div className={`${p.code || p.kind === "school" ? "lg:col-span-2" : "lg:col-span-3"} min-w-0 space-y-5`}>
          {p.code && (
            <>
              {/* Who opened the link, who became a « inscrit », who bought. */}
              <div className="grid grid-cols-3 gap-3">
                {[
                  [Link2, t("Visites via votre lien"), referrals?.visits ?? 0],
                  [Users, t("Inscrits"), referrals?.signups ?? 0],
                  [TrendingUp, t("Ventes"), totals.sales],
                ].map(([Icon, label, value]) => (
                  <Card key={label} className="p-4 min-w-0">
                    <p className={`text-xs font-semibold flex items-center gap-1.5 ${c.faint}`}><Icon size={13} className="shrink-0" /> <span className="truncate">{label}</span></p>
                    <p className={`mt-2 font-display font-extrabold text-2xl ${c.text}`}>{value}</p>
                  </Card>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [Wallet, t("Gagné au total"), dzd(totals.earned ?? totals.commission), c.text],
                  [Check, t("Déjà reçu"), dzd(totals.paid), c.text],
                  [CalendarDays, t("À recevoir"), dzd(totals.due), totals.due > 0 ? "text-emerald-600" : c.text],
                ].map(([Icon, label, value, tone]) => (
                  <Card key={label} className="p-4 min-w-0">
                    <p className={`text-xs font-semibold flex items-center gap-1.5 ${c.faint}`}><Icon size={13} className="shrink-0" /> <span className="truncate">{label}</span></p>
                    <p className={`mt-2 font-display font-extrabold text-xl truncate ${tone}`}>{value}</p>
                  </Card>
                ))}
              </div>
              {/* Points: every pass earns some; every 500 reached is a 5 000 DA bonus. */}
              <Card className="p-5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Star size={14} className="text-amber-500" /> {t("Vos points")} <Pill tone={lvl.level ? "amber" : "slate"}>{t(LEVEL_NAMES[lvl.level] || "Départ")}</Pill></p>
                  <p className={`font-display font-extrabold text-xl ${c.text}`}>{totals.points ?? 0} <span className={`text-sm font-semibold ${c.faint}`}>pts</span></p>
                </div>
                {(() => {
                  const per = totals.pointsPerBonus || 500;
                  const inCycle = (totals.points ?? 0) % per;
                  return (
                    <>
                      <div className={`mt-3 h-3 rounded-full overflow-hidden ${c.track}`} role="progressbar" aria-valuemin={0} aria-valuemax={per} aria-valuenow={inCycle}>
                        <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-600 transition-all duration-700" style={{ width: `${Math.max(2, (inCycle / per) * 100)}%` }} />
                      </div>
                      <p className={`mt-2 text-sm ${c.sub}`}>
                        {inCycle} / {per} pts — {t("encore")} <strong className={c.text}>{per - inCycle} pts</strong> {t("pour votre prochain bonus de")} <strong className="text-amber-600">{dzd(totals.bonusAmount || 5000)}</strong>.
                      </p>
                    </>
                  );
                })()}
                <p className={`mt-1 text-xs ${c.faint}`}>
                  {t("À votre niveau :")} Starter {lvl.points?.Starter} pts · Pro {lvl.points?.Pro} pts · Ultimate {lvl.points?.Ultimate} pts.
                  {totals.bonuses > 0 && <> {t("Bonus déjà obtenus :")} <strong className={c.text}>{totals.bonuses}</strong> ({dzd(totals.bonus)}).</>}
                </p>
                {ladder.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ladder.map((x) => (
                      <div key={x.level} className={`px-3 py-2 rounded-xl border text-xs ${x.level === lvl.level ? "border-amber-500 bg-amber-500/10" : c.border}`}>
                        <p className={`font-semibold ${x.level === lvl.level ? "text-amber-600" : c.text}`}>{t(LEVEL_NAMES[x.level])}</p>
                        <p className={c.faint}>{x.min ? <>{x.min}+ {t("inscrits acheteurs / mois")}</> : t("au départ")}</p>
                        <p className={`mt-0.5 font-mono2 ${c.sub}`}>{x.points.Starter} / {x.points.Pro} / {x.points.Ultimate}</p>
                      </div>
                    ))}
                  </div>
                )}
                <p className={`mt-3 text-sm ${c.sub}`}>
                  {t("Ce mois-ci :")} <strong className={c.text}>{lvl.monthBuyers} {t(lvl.monthBuyers > 1 ? "inscrits acheteurs" : "inscrit acheteur")}</strong>
                  {lvl.nextLevel ? <> — {t("encore")} {lvl.nextLevel.missing} {t("pour le")} {t(LEVEL_NAMES[lvl.nextLevel.level])}.</> : <> — {t("niveau maximum atteint !")}</>}
                </p>
                {lvl.dropsAt && (
                  <p className={`mt-1 text-xs ${c.faint}`}>{t("Votre niveau est conservé tant qu'un inscrit achète au moins une fois tous les 3 mois : prochain achat avant le")} {date(lvl.dropsAt)}.</p>
                )}
              </Card>

              {/* When the next payment comes, and the minimum that gates it
                  (partner terms, section 5). */}
              {totals.nextPayout && (
                <p className={`text-sm flex items-start gap-2 ${c.sub}`}>
                  <CalendarDays size={15} className="text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t("Prochain versement :")} <strong className={c.text}>{date(totals.nextPayout)}</strong>
                    {totals.due > 0 && totals.due < (totals.minimum || 5000) && <> — {t("votre solde sera versé dès qu'il atteindra")} {dzd(totals.minimum || 5000)}.</>}
                    {" "}<a href={pathForRoute("partner-program")} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{t("Conditions du programme")}</a>
                  </span>
                </p>
              )}
            </>
          )}

          {p.code && totals.sales === 0 && (
            <Card className="p-7 text-center">
              <TrendingUp size={28} className="text-blue-600 mx-auto" />
              <p className={`mt-3 font-display font-bold ${c.text}`}>{t("Aucune vente pour l'instant")}</p>
              <p className={`mt-1 text-sm ${c.sub}`}>{t("Partagez votre lien : chaque forfait acheté par vos inscrits apparaîtra ici, avec ce qu'il vous rapporte.")}</p>
            </Card>
          )}

          {p.code && totals.sales > 0 && (
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest mb-3 ${c.faint}`}>{t("Par forfait")}</p>
              <div className="divide-y divide-slate-500/10">
                {(summary.byPlan || []).map((b) => (
                  <div key={b.plan} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className={`font-semibold ${c.text}`}>{b.plan}</span>
                    <span className={c.sub}>{b.sales} {t(b.sales > 1 ? "ventes" : "vente")}</span>
                    <span className={`font-semibold ${b.commission ? "text-emerald-600" : c.faint}`}>{dzd(b.commission)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {p.code && summary.months?.length > 0 && (
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest mb-3 ${c.faint}`}>{t("Relevé mensuel")}</p>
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

          {sales?.length > 0 && (
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest mb-3 ${c.faint}`}>{t("Vos ventes")}</p>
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
            <Card className="p-6">
              <p className={`text-xs font-bold uppercase tracking-widest mb-3 ${c.faint}`}>{t("Versements reçus")}</p>
              <div className="divide-y divide-slate-500/10">
                {payouts.map((x, i) => (
                  <div key={i} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                    <span className={`w-28 shrink-0 ${c.sub}`}>{date(x.paid_at)}</span>
                    <span className={`flex-1 min-w-0 truncate ${c.sub}`}>{x.period ? <span className="capitalize">{month(x.period)}</span> : null}{x.period && x.method ? " · " : ""}{t(METHOD_LABELS[x.method] || "")}{x.note ? ` · ${x.note}` : ""}</span>
                    <span className={`font-semibold ${c.text}`}>{money(x.amount, x.currency)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {p.status === "active" && <InviteCard invites={invites || []} date={date} onChange={reload} />}

          {(p.kind === "school" || p.kind === "teacher") && (
            <Card className="p-6">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 grid place-items-center shrink-0"><Users size={18} /></span>
                <div>
                  <p className={`font-display font-bold ${c.text}`}>{t("Vos classes")} <span className="ml-1 align-middle"><Pill tone="amber">{t("Bientôt")}</Pill></span></p>
                  <p className={`mt-1 text-sm ${c.sub}`}>{t("Créez une classe, partagez son lien d'inscription, et suivez la progression de chaque élève : quiz, scores en compréhension, TCF blancs et niveau NCLC estimé.")}</p>
                </div>
              </div>
            </Card>
          )}

          {!p.code && p.kind === "other" && (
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

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 grid place-items-center shrink-0"><UserPlus size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className={`font-display font-bold ${c.text}`}>{t("Inviter des élèves")}</p>
          <p className={`mt-1 text-sm ${c.sub}`}>{t("Saisissez leur adresse email : chacun reçoit un email pour choisir son mot de passe et activer son compte.")}</p>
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
          <p className={`text-xs font-bold uppercase tracking-widest mb-2 ${c.faint}`}>{t("Vos invitations")}</p>
          <div className="divide-y divide-slate-500/10">
            {invites.map((x) => (
              <div key={x.email} className="flex items-center gap-3 py-2 text-sm flex-wrap">
                <span className={`flex-1 min-w-0 truncate ${c.text}`}>{x.email}</span>
                <span className={`text-xs ${c.faint}`}>{date(x.invitedAt)}</span>
                {x.activated ? <Pill tone="green">{t("Activé")}</Pill> : x.gone ? <Pill tone="slate">{t("Compte supprimé")}</Pill> : <Pill tone="amber">{t("En attente")}</Pill>}
                {!x.activated && !x.gone && (
                  <button type="button" onClick={() => resend(x.email)} disabled={resending === x.email}
                    className={`inline-flex items-center gap-1 text-xs font-semibold text-blue-600 disabled:opacity-50`}>
                    <RotateCcw size={12} /> {t(resending === x.email ? "Envoi…" : "Renvoyer")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
