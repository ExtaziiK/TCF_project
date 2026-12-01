// Programme partenaire — « Comment ça marche » and the conditions a partner
// accepts when applying (src/pages/Partenaires.jsx, « J'ai lu et j'accepte »).
//
// Same rules as the CGU (src/constants/terms.js): the French text below is the
// agreement; en.js carries an English courtesy translation and the page says
// the French version prevails. The page /programme-partenaire renders this one
// source, so the text accepted is provably the text published.
//
// PARTNER_TERMS_VERSION is stored with every application (partner_applications.
// terms_version). Change the wording → bump the version AND the copy in
// api/_lib/public/partner.js (PARTNER_TERMS_VERSION), which refuses any other.
// tests/partner-application.test.mjs checks the two match.
//
// The numbers here are the code's: payout on the 28th, 5 000 DA minimum
// (api/_lib/partners.js PAYOUT_DAY / PAYOUT_MINIMUM), referral remembered 60
// days (src/utils/referral.js), new accounts = created in the last 7 days.
// The standard amounts ARE published on the page (owner, 2026-12-01, to
// advertise the programme): PARTNER_EARNINGS below. A partner's own amounts can
// still differ — set at activation, confirmed in writing, shown in their space —
// which is why the binding article 4 keeps « fixé individuellement ».

export const PARTNER_TERMS_VERSION = "2026-11-30.5"; // .2: points; .3: monthly commission levels; .4: point levels (all article 4); .5: « filleul » → « inscrit »
export const PARTNER_TERMS_UPDATED = "30 novembre 2026";

// The standard earnings, as published on /programme-partenaire and /partenaires.
// Same numbers as api/_lib/partners.js (DEFAULT_COMMISSIONS, DEFAULT_ABOVE,
// DEFAULT_THRESHOLD, POINT_LEVELS, POINTS_PER_BONUS, BONUS_AMOUNT, PAYOUT_*,
// INACTIVITY_MONTHS); tests/partner-application.test.mjs checks they match.
export const PARTNER_PLANS = ["Starter", "Pro", "Ultimate"];
export const PARTNER_EARNINGS = {
  base: { Starter: 500, Pro: 1000, Ultimate: 2500 },
  above: { Starter: 600, Pro: 1200, Ultimate: 2800 },
  threshold: 10,
  pointLevels: [
    { level: 0, min: 0, points: { Starter: 8, Pro: 15, Ultimate: 40 } },
    { level: 1, min: 10, points: { Starter: 15, Pro: 20, Ultimate: 45 } },
    { level: 2, min: 20, points: { Starter: 20, Pro: 25, Ultimate: 50 } },
    { level: 3, min: 30, points: { Starter: 25, Pro: 30, Ultimate: 55 } },
  ],
  pointsPerBonus: 500,
  bonus: 5000,
  payoutDay: 28,
  payoutMinimum: 5000,
  inactivityMonths: 3,
};

// One month for a new partner: `sales` passes of `plan`, each bought by a
// different inscrit. Same rules as the server (commissionForPlan with the
// sale's rank in the month, pointsForNewSale): the 11th sale and up earn the
// higher amount, and a points level applies from the sale that reaches it.
export function simulatePartnerMonth(plan, sales, E = PARTNER_EARNINGS) {
  let money = 0;
  let points = 0;
  let level = 0;
  for (let i = 1; i <= sales; i++) {
    money += (i > E.threshold ? E.above : E.base)[plan];
    level = E.pointLevels.reduce((l, x) => (i >= x.min ? Math.max(l, x.level) : l), level);
    points += E.pointLevels[level].points[plan];
  }
  const bonuses = Math.floor(points / E.pointsPerBonus);
  return { money, points, level, bonuses, bonus: bonuses * E.bonus, total: money + bonuses * E.bonus };
}

// « Comment ça marche », in five steps.
export const PARTNER_STEPS = [
  { t: "Vous postulez", d: "Remplissez le formulaire « Devenir partenaire » et choisissez le mot qui formera votre lien de parrainage. C'est gratuit et sans engagement." },
  { t: "Nous faisons connaissance", d: "Notre équipe vous recontacte sous 48 h, par email ou WhatsApp, pour un court rendez-vous." },
  { t: "Votre espace est activé", d: "Vous recevez votre lien de parrainage, l'accès à votre espace partenaire et vos montants par forfait, confirmés par écrit." },
  { t: "Vos inscrits s'abonnent", d: "Chaque personne qui crée son compte par votre lien, ou que vous invitez par email, devient votre inscrit. Chacun de ses achats vous rapporte des dinars et des points, à vie." },
  { t: "Vous êtes payé le 28", d: "Vos gains sont versés le 28 de chaque mois par virement bancaire ou BaridiMob / CCP, dès que votre solde atteint 5 000 DA. En dessous, ils sont reportés au mois suivant." },
];

export const PARTNER_TERMS_SECTIONS = [
  {
    t: "1. Le programme",
    p: [
      "Le programme partenaire de TCF Passerelle permet aux écoles et centres de langues, aux professeurs de français, aux créateurs de contenu et à d'autres organismes de recommander la plateforme et d'être récompensés pour les abonnements qu'ils apportent.",
      "L'inscription au programme est gratuite et sans engagement. Être partenaire ne fait pas de vous un salarié, un mandataire ou un représentant de TCF Passerelle : vous agissez en votre nom propre.",
    ],
  },
  {
    t: "2. Candidature et activation",
    p: [
      "Vous postulez au moyen du formulaire « Devenir partenaire ». Nous étudions chaque demande et pouvons l'accepter ou la refuser librement, sans avoir à motiver notre décision.",
      "Si votre demande est acceptée, nous activons votre espace partenaire et vous communiquons par email votre lien de parrainage et votre rémunération. Votre espace est accessible en vous connectant avec l'adresse email indiquée dans votre demande.",
    ],
  },
  {
    t: "3. Votre lien de parrainage et vos inscrits",
    p: [
      "Votre lien de parrainage (par exemple tcfpasserelle.com/?ref=VOTRECODE) est mémorisé pendant 60 jours sur l'appareil de la personne qui l'ouvre.",
      "Devient votre inscrit : toute personne qui crée son compte après avoir ouvert votre lien, toute personne que vous invitez depuis votre espace et qui active son compte, ainsi que toute personne déjà inscrite qui n'a jamais payé d'abonnement et qui ouvre votre lien.",
      "Un compte ne peut être rattaché qu'à un seul partenaire : le premier qui l'a amené. Ne deviennent pas vos inscrits les personnes qui ont déjà payé un abonnement avant d'ouvrir votre lien, ni votre propre compte : vos achats personnels ne vous rapportent rien.",
    ],
  },
  {
    t: "4. Votre rémunération",
    p: [
      "Vous êtes récompensé pour chaque forfait (Starter, Pro ou Ultimate) acheté par vos inscrits, par carte bancaire ou en dinars, et ce pour tous leurs achats, aussi longtemps que votre partenariat est actif.",
      "Le montant gagné pour chaque forfait est fixé individuellement lors de l'activation de votre espace, et vous est communiqué par écrit. Il apparaît à tout moment dans votre espace partenaire, avec le détail de chaque vente.",
      "Ce montant peut être organisé en paliers selon le nombre de ventes réalisées dans le mois : au-delà d'un certain nombre de ventes, chaque nouvelle vente du mois vous rapporte un montant plus élevé. Le compte repart à zéro le 1er de chaque mois, et chaque vente garde le montant du palier dans lequel elle a été réalisée. Vos paliers sont indiqués dans votre espace partenaire.",
      "En plus de ce montant, chaque forfait acheté par un inscrit vous rapporte des points : 8 points pour un Starter, 15 points pour un Pro, 40 points pour un Ultimate. Chaque fois que votre total atteint un nouveau palier de 500 points (500, 1 000, 1 500…), un bonus de 5 000 DA est ajouté à votre solde et versé avec vos gains. Vos points et votre progression apparaissent dans votre espace partenaire.",
      "Vos points augmentent avec votre activité. Lorsque, au cours d'un même mois, 10 inscrits différents achètent un forfait, vous passez au niveau 1 : 15 points pour un Starter, 20 pour un Pro, 45 pour un Ultimate. À 20 inscrits dans le mois, vous passez au niveau 2 (20 / 25 / 50) ; à 30, au niveau 3 (25 / 30 / 55). Le nouveau niveau s'applique dès la vente qui l'atteint et il est conservé les mois suivants. Sans aucun achat de vos inscrits pendant 3 mois, vous redescendez d'un niveau (le niveau 3 redescend au niveau 1), puis d'un niveau de plus tous les 3 mois sans achat.",
      "Nous pouvons faire évoluer votre rémunération pour l'avenir, après vous en avoir informé par email : les ventes déjà réalisées gardent le montant en vigueur au moment de l'achat. Un achat remboursé ou annulé ne donne lieu à aucune rémunération ; s'il avait déjà été compté, il est déduit de votre solde.",
    ],
  },
  {
    t: "5. Versements",
    p: [
      "Vos gains sont versés le 28 de chaque mois, dès que votre solde atteint 5 000 DA. En dessous de ce montant, votre solde est reporté au versement suivant, sans rien perdre.",
      "Les versements se font par virement bancaire ou par BaridiMob / CCP, selon votre préférence. Vous vous engagez à nous communiquer des coordonnées exactes : un versement effectué sur les coordonnées que vous avez fournies est réputé reçu.",
      "Chaque versement apparaît dans votre espace partenaire. Il vous appartient de déclarer ces revenus conformément à la réglementation qui s'applique à vous.",
    ],
  },
  {
    t: "6. Vos engagements",
    p: [
      "Vous présentez TCF Passerelle de façon honnête et exacte. Vous ne promettez jamais un score, un niveau, un visa ou une admission, et vous ne laissez pas entendre que TCF Passerelle est affilié à France Éducation international, à IRCC ou à un centre d'examen officiel : ce n'est pas le cas.",
      "Sur les réseaux sociaux, vous signalez clairement le partenariat (par exemple « partenariat » ou « #pub »).",
      "Vous n'envoyez pas de messages non sollicités en masse (spam), vous n'invitez que des personnes qui ont accepté de recevoir l'invitation, et vous n'utilisez pas le nom TCF Passerelle dans des publicités payantes sans notre accord écrit.",
      "Toute manœuvre visant à obtenir une rémunération indue (faux comptes, achats pour soi-même par personne interposée, inscrits fictifs) est interdite.",
    ],
  },
  {
    t: "7. Données personnelles",
    p: [
      "Dans votre espace, vous voyez de vos inscrits uniquement leur prénom et l'initiale de leur nom, ainsi que les forfaits achetés et ce qu'ils vous ont rapporté. Vous ne recevez ni leur adresse email, ni leurs résultats, ni leurs coordonnées de paiement.",
      "Les adresses que vous saisissez pour inviter des élèves servent uniquement à leur envoyer l'invitation. Nous traitons vos propres données (identité, coordonnées, coordonnées de versement) pour gérer votre partenariat, conformément à notre politique de confidentialité.",
    ],
  },
  {
    t: "8. Suspension et fin du partenariat",
    p: [
      "Vous pouvez mettre fin à votre partenariat à tout moment en nous écrivant. Nous pouvons également y mettre fin, ou le suspendre, notamment en cas de non-respect des présentes conditions.",
      "Pendant une suspension, et après la fin du partenariat, les nouveaux achats ne vous rapportent plus rien. Le solde déjà gagné vous est versé à la date de versement suivante, même s'il est inférieur à 5 000 DA — sauf s'il provient d'une manœuvre interdite par l'article 6, auquel cas il est annulé.",
    ],
  },
  {
    t: "9. Évolution des conditions",
    p: [
      "Ces conditions peuvent évoluer. Toute modification vous est annoncée par email avant de s'appliquer ; poursuivre le partenariat après cette date vaut acceptation. La version que vous avez acceptée en postulant est conservée avec votre demande.",
      "Seule la version française de ces conditions fait foi ; la traduction anglaise est fournie à titre de courtoisie. Pour toute question : contact@tcfpasserelle.com.",
    ],
  },
];
