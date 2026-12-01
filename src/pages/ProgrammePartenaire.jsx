import { ArrowRight, Send, CalendarCheck, KeyRound, Users, Wallet } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { PageShell, Card, Btn } from "@/components/common";
import { PARTNER_STEPS, PARTNER_TERMS_SECTIONS, PARTNER_TERMS_UPDATED, PARTNER_TERMS_VERSION } from "@/constants/partnerTerms";

// « Programme partenaire » — how it works, then the conditions a partner
// accepts when applying (/programme-partenaire). One source with the form's
// « J'ai lu et j'accepte » (src/constants/partnerTerms.js), so the accepted text
// is the published one. Linked from /partenaires and from the form itself.

const STEP_ICONS = [Send, CalendarCheck, KeyRound, Users, Wallet];

export function ProgrammePartenaire() {
  const { c, t, nav, lang } = useApp();
  return (
    <PageShell back eyebrow={t("Partenaires")} title={t("Programme partenaire : comment ça marche")}
      sub={t("Tout ce qu'il faut savoir avant de devenir partenaire de TCF Passerelle, et les conditions que vous acceptez en postulant.")}>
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
