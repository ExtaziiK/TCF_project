import { useState } from "react";
import { ArrowRight, Send, CalendarCheck, KeyRound, Users, Wallet, Coins, Star, Gift, Calculator, TrendingUp } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { PageShell, Card, Btn, Segmented } from "@/components/common";
import {
  PARTNER_STEPS, PARTNER_TERMS_SECTIONS, PARTNER_TERMS_UPDATED, PARTNER_TERMS_VERSION,
  PARTNER_PLANS, PARTNER_EARNINGS as E, simulatePartnerMonth,
} from "@/constants/partnerTerms";

// « Programme partenaire » — how it works, what a partner earns (the standard
// amounts, published since 2026-12-01 to advertise the programme), then the
// conditions a partner accepts when applying (/programme-partenaire). One
// source with the form's « J'ai lu et j'accepte » (src/constants/partnerTerms.js),
// so the accepted text is the published one. Linked from /partenaires and the form.

const STEP_ICONS = [Send, CalendarCheck, KeyRound, Users, Wallet];
const LEVEL_NAMES = ["Départ", "Niveau 1", "Niveau 2", "Niveau 3"];
const da = (n) => `${Number(n).toLocaleString("fr-FR")} DA`;

export function ProgrammePartenaire() {
  const { c, t, nav, lang } = useApp();
  const [plan, setPlan] = useState("Pro");
  const [sales, setSales] = useState(12);
  const sim = simulatePartnerMonth(plan, sales);
  const th = E.threshold;

  return (
    <PageShell back eyebrow={t("Partenaires")} title={t("Programme partenaire : comment ça marche")}
      sub={t("Recommandez TCF Passerelle à vos élèves ou à votre audience, et gagnez jusqu'à 2 800 DA sur chaque forfait acheté, à vie. Tout ce qu'il faut savoir, avec les conditions que vous acceptez en postulant.")}>

      {/* The three promises, at a glance. */}
      <div className="grid sm:grid-cols-3 gap-3 mb-10">
        {[
          [Coins, "Jusqu'à 2 800 DA", "par forfait acheté par vos inscrits, à vie"],
          [Star, "Des points à chaque vente", `${da(E.bonus)} de bonus tous les ${E.pointsPerBonus} points`],
          [Wallet, "Payé le 28 de chaque mois", "par virement bancaire ou BaridiMob / CCP"],
        ].map(([Icon, h, d]) => (
          <Card key={h} className="p-5 flex gap-3 items-start">
            <span className="grid place-items-center w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 shrink-0"><Icon size={19} aria-hidden="true" /></span>
            <span>
              <span className={`block font-display font-extrabold ${c.text}`}>{t(h)}</span>
              <span className={`block text-sm ${c.sub}`}>{t(d)}</span>
            </span>
          </Card>
        ))}
      </div>

      <section aria-labelledby="how">
        <h2 id="how" className={`font-display font-extrabold text-xl mb-4 ${c.text}`}>{t("En 5 étapes")}</h2>
        <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {PARTNER_STEPS.map((s, i) => {
            const Icon = STEP_ICONS[i] || Send;
            return (
              <li key={s.t}>
                <Card className="p-5 h-full">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-full bg-blue-600 text-white text-sm font-bold grid place-items-center shrink-0">{i + 1}</span>
                    <Icon size={18} className="text-blue-600" aria-hidden="true" />
                  </div>
                  <p className={`mt-3 font-display font-bold ${c.text}`}>{t(s.t)}</p>
                  <p className={`mt-1 text-sm leading-relaxed ${c.sub}`}>{t(s.d)}</p>
                </Card>
              </li>
            );
          })}
        </ol>
      </section>

      <section id="gains" aria-labelledby="earn" className="mt-12 scroll-mt-24">
        <h2 id="earn" className={`font-display font-extrabold text-xl ${c.text}`}>{t("Combien vous gagnez")}</h2>
        <p className={`mt-1 text-sm ${c.sub}`}>{t("Pour chaque forfait acheté par un inscrit, vous gagnez des dinars et des points. Plus vous vendez dans le mois, plus chaque vente rapporte.")}</p>

        <div className="mt-5 grid lg:grid-cols-2 gap-4 items-start">
          {/* 1. Dinars per pass, two monthly levels. */}
          <Card className="p-5 md:p-6 min-w-0">
            <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Coins size={14} className="text-blue-600" /> {t("Vos gains en dinars")}</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className={`text-left ${c.faint}`}>
                    <th className="py-2 pr-3 font-semibold">{t("Forfait")}</th>
                    <th className="py-2 pr-3 font-semibold">{t("Ventes 1 à 10 du mois")}</th>
                    <th className="py-2 font-semibold">{t("À partir de la 11e vente")}</th>
                  </tr>
                </thead>
                <tbody>
                  {PARTNER_PLANS.map((k) => (
                    <tr key={k} className={`border-t ${c.border}`}>
                      <td className={`py-2.5 pr-3 font-semibold ${c.text}`}>{k}</td>
                      <td className={`py-2.5 pr-3 font-mono2 ${c.text}`}>{da(E.base[k])}</td>
                      <td className="py-2.5 font-mono2 font-bold text-emerald-600">{da(E.above[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={`mt-3 text-xs leading-relaxed ${c.faint}`}>{t("Le compte des ventes repart à zéro le 1er de chaque mois. Chaque achat compte : un inscrit qui renouvelle son forfait vous rapporte à nouveau.")}</p>
          </Card>

          {/* 2. Points, four levels, and the bonus. */}
          <Card className="p-5 md:p-6 min-w-0">
            <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Star size={14} className="text-amber-500" /> {t("Vos points et vos bonus")}</p>
            <p className={`mt-3 text-sm ${c.sub}`}>
              <Gift size={15} className="inline -mt-0.5 mr-1 text-amber-500" aria-hidden="true" />
              {t("Tous les")} <strong className={c.text}>{E.pointsPerBonus} {t("points")}</strong>, {t("vous recevez un bonus de")} <strong className={c.text}>{da(E.bonus)}</strong>.
            </p>
            <p className={`mt-3 text-xs ${c.faint}`}>{t("Points par forfait")} : Starter / Pro / Ultimate</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {E.pointLevels.map((x) => (
                <div key={x.level} className={`px-3 py-2.5 rounded-xl border text-xs ${x.level ? "border-amber-500/40 bg-amber-500/5" : c.border}`}>
                  <p className={`font-semibold ${x.level ? "text-amber-600" : c.text}`}>{t(LEVEL_NAMES[x.level])}</p>
                  <p className={c.faint}>{x.min ? <>{x.min} {t("inscrits acheteurs dans le mois")}</> : t("au départ")}</p>
                  <p className={`mt-1 font-mono2 font-semibold ${c.text}`}>{x.points.Starter} / {x.points.Pro} / {x.points.Ultimate} pts</p>
                </div>
              ))}
            </div>
            <p className={`mt-3 text-xs leading-relaxed ${c.faint}`}>{t("Le nouveau niveau s'applique dès la vente qui l'atteint et il est conservé les mois suivants. Sans aucun achat de vos inscrits pendant 3 mois, vous redescendez d'un niveau.")}</p>
          </Card>
        </div>

        {/* 3. The calculator: one month for a new partner. */}
        <Card className="mt-4 p-5 md:p-6">
          <p className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${c.faint}`}><Calculator size={14} className="text-blue-600" /> {t("Calculez vos gains du mois")}</p>
          <div className="mt-4 grid md:grid-cols-2 gap-6 items-center">
            <div className="space-y-4 min-w-0">
              <div>
                <p className={`text-xs font-semibold mb-1.5 ${c.sub}`}>{t("Forfait acheté")}</p>
                <Segmented label={t("Forfait acheté")} value={plan} onChange={setPlan} items={PARTNER_PLANS.map((k) => ({ id: k, label: k }))} />
              </div>
              <label className="block">
                <span className={`flex justify-between text-xs font-semibold mb-1.5 ${c.sub}`}>
                  <span>{t("Inscrits qui achètent ce mois-ci")}</span>
                  <span className={`font-mono2 text-sm ${c.text}`}>{sales}</span>
                </span>
                <input type="range" min="1" max="40" value={sales} onChange={(e) => setSales(Number(e.target.value))} className="w-full accent-blue-600" />
              </label>
              <p className={`text-xs ${c.faint}`}>
                {sales <= th
                  ? <>{sales} × {da(E.base[plan])}</>
                  : <>{th} × {da(E.base[plan])} + {sales - th} × {da(E.above[plan])}</>}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-blue-600 text-white p-4 col-span-2">
                <p className="text-xs font-semibold opacity-80">{t("Total du mois")}</p>
                <p className="font-display font-extrabold text-3xl">{da(sim.total)}</p>
                {sim.bonus > 0 && <p className="text-xs opacity-90">{t("dont")} {da(sim.bonus)} {t("de bonus")}</p>}
              </div>
              <div className={`rounded-2xl border p-3 ${c.border}`}>
                <p className={`text-xs ${c.faint}`}>{t("En dinars")}</p>
                <p className={`font-display font-bold text-lg ${c.text}`}>{da(sim.money)}</p>
              </div>
              <div className={`rounded-2xl border p-3 ${c.border}`}>
                <p className={`text-xs ${c.faint}`}>{t("Points gagnés")}</p>
                <p className={`font-display font-bold text-lg ${c.text}`}>{sim.points} pts</p>
                <p className="text-[11px] font-semibold text-amber-600 flex items-center gap-1"><TrendingUp size={12} /> {t(LEVEL_NAMES[sim.level])}</p>
              </div>
            </div>
          </div>
          <p className={`mt-4 text-xs leading-relaxed ${c.faint}`}>{t("Exemple pour un nouveau partenaire, chaque vente venant d'un inscrit différent. Il s'agit des montants standard : les vôtres vous sont confirmés par écrit à l'activation de votre espace et figurent dans votre espace partenaire. Les points non utilisés pour un bonus sont conservés pour le mois suivant.")}</p>
        </Card>

        <div className="mt-6">
          <Btn icon={ArrowRight} onClick={() => nav("partenaires")}>{t("Devenir partenaire")}</Btn>
        </div>
      </section>

      <section aria-labelledby="terms" className="mt-12">
        <h2 id="terms" className={`font-display font-extrabold text-xl ${c.text}`}>{t("Conditions du programme partenaire")}</h2>
        <p className={`mt-1 text-xs ${c.faint}`}>{t("Version")} {PARTNER_TERMS_VERSION} · {t("Dernière mise à jour :")} {t(PARTNER_TERMS_UPDATED)}</p>
        {lang === "en" && (
          <p className={`mt-3 text-sm ${c.sub}`}>{t("Seule la version française de ces conditions fait foi ; la traduction anglaise est fournie à titre de courtoisie.")}</p>
        )}
        <Card className="mt-5 p-6 md:p-8 space-y-7">
          {PARTNER_TERMS_SECTIONS.map((s) => (
            <section key={s.t}>
              <h3 className={`font-display font-bold text-lg ${c.text}`}>{t(s.t)}</h3>
              {s.p.map((para, i) => (
                <p key={i} className={`mt-2 text-sm leading-relaxed ${c.sub}`}>{t(para)}</p>
              ))}
            </section>
          ))}
        </Card>
        <div className="mt-6">
          <Btn icon={ArrowRight} onClick={() => nav("partenaires")}>{t("Devenir partenaire")}</Btn>
        </div>
      </section>
    </PageShell>
  );
}
