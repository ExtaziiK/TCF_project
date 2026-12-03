// « Devenir partenaire » (api/_lib/public/partner.js): what each kind of
// application must carry, and what is kept of it.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.VITE_SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test";
const { cleanApplication, applicationLines } = await import("../api/_lib/public/partner.js");

const { PARTNER_TERMS_VERSION } = await import("../api/_lib/public/partner.js");
const base = { name: "Samira B.", email: "samira@ecole.dz", country: "Algérie", termsAccepted: true, termsVersion: PARTNER_TERMS_VERSION };

test("a school needs its name and a WhatsApp number, and the number becomes international", () => {
  assert.match(cleanApplication({ ...base, kind: "school", phone: "0555 12 34 56" }).error, /établissement/);
  assert.match(cleanApplication({ ...base, kind: "school", organisation: "École Horizon" }).error, /WhatsApp/);
  const { row, waLink } = cleanApplication({
    ...base, kind: "school", organisation: "École Horizon", phone: "0555 12 34 56",
    studentsPerYear: "31 à 100", courseFormat: "both", tests: ["TCF Canada", "Inventé"], links: { instagram: "x" }, desiredCode: "HORIZON",
  });
  assert.equal(row.phone, "+213555123456");
  assert.equal(waLink, "https://wa.me/213555123456");
  assert.equal(row.students_per_year, "31 à 100");
  assert.equal(row.course_format, "both");
  assert.deepEqual(row.tests, ["TCF Canada"]);
  assert.equal(row.links, undefined, "creator fields are not kept on a school");
  assert.equal(row.desired_code, undefined, "schools get a group agreement, not a promo code");
});

test("ranges and formats outside the lists are dropped", () => {
  const { row } = cleanApplication({ ...base, kind: "school", organisation: "X", phone: "+213555123456", studentsPerYear: "60", courseFormat: "hybride" });
  assert.equal(row.students_per_year, null);
  assert.equal(row.course_format, null);
});

test("teachers and creators choose a 4–15 character code, upper-cased", () => {
  assert.match(cleanApplication({ ...base, kind: "teacher" }).error, /code/);
  assert.match(cleanApplication({ ...base, kind: "teacher", desiredCode: "ab" }).error, /4 à 15/);
  assert.match(cleanApplication({ ...base, kind: "teacher", desiredCode: "SAMIRA 10" }).error, /4 à 15/);
  const { row } = cleanApplication({ ...base, kind: "teacher", desiredCode: " samira10 ", payoutMethod: "baridimob", payoutDetails: "CCP 0012345 67" });
  assert.equal(row.desired_code, "SAMIRA10");
  assert.equal(row.payout_method, "baridimob");
  assert.equal(row.payout_details, "CCP 0012345 67");
  assert.equal(cleanApplication({ ...base, kind: "teacher", desiredCode: "SAMIRA10", payoutMethod: "paypal" }).row.payout_method, null);
});

test("a creator needs at least one link; the phone is optional", () => {
  assert.match(cleanApplication({ ...base, kind: "creator", desiredCode: "AMINE15" }).error, /lien/);
  const { row } = cleanApplication({ ...base, kind: "creator", desiredCode: "AMINE15", links: { youtube: " https://youtube.com/@x ", tiktok: "" } });
  assert.deepEqual(row.links, { youtube: "https://youtube.com/@x" });
  assert.equal(row.phone, null);
});

test("other proposals need a message; unknown kinds and bad emails are refused", () => {
  assert.match(cleanApplication({ ...base, kind: "other" }).error, /Décrivez/);
  assert.ok(cleanApplication({ ...base, kind: "other", message: "Un salon étudiant" }).row);
  assert.match(cleanApplication({ ...base, kind: "partner" }).error, /type/);
  assert.match(cleanApplication({ ...base, kind: "other", message: "x", email: "nope" }).error, /courriel/);
});

test("the email lines carry only what was filled in, never the payout details", () => {
  const { row } = cleanApplication({
    ...base, kind: "creator", desiredCode: "AMINE15", links: { instagram: "https://instagram.com/x" },
    audienceSize: "10 000 à 100 000", payoutMethod: "bank", payoutDetails: "RIB 0012 3456 7890",
  });
  const lines = applicationLines(row);
  assert.deepEqual(lines.map(([k]) => k), ["Type", "Pays", "Liens", "Audience", "Code souhaité", "Paiement", "Conditions acceptées"]);
  assert.ok(!lines.some(([, v]) => String(v).includes("0012 3456 7890")));
});

// Referral links (?ref=CODE): what the server accepts as a visit or a signup.
const { REFERRAL_CODE_RE, VISITOR_RE, isRecentAccount } = await import("../api/_lib/public/partner.js");

test("referral codes and visitor ids are checked before anything is stored", () => {
  assert.ok(REFERRAL_CODE_RE.test("SAMIRA10"));
  assert.ok(!REFERRAL_CODE_RE.test("samira10"), "the server upper-cases first; raw lowercase is not a stored code");
  assert.ok(!REFERRAL_CODE_RE.test("A B"));
  assert.ok(VISITOR_RE.test("3f2b9c1e-7a41-4d2e-9b0c-12ab34cd56ef"));
  assert.ok(!VISITOR_RE.test("short"));
  assert.ok(!VISITOR_RE.test("<script>alert(1)</script>"));
});

test("only an account created in the last 7 days counts as a referral signup", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.ok(isRecentAccount("2026-11-29T12:00:00Z", now));
  assert.ok(isRecentAccount("2026-11-23T12:00:00Z", now));
  assert.ok(!isRecentAccount("2026-11-20T12:00:00Z", now));
  assert.ok(!isRecentAccount(null, now));
});

test("an existing account can be tied through a link only if it has never paid", async () => {
  const { hasNeverPaid } = await import("../api/_lib/public/partner.js");
  assert.ok(hasNeverPaid({}));
  assert.ok(hasNeverPaid({ role: "moderator" }));
  assert.ok(!hasNeverPaid({ plan: "Premium", plan_label: "Pro", premium_until: "2026-12-01" }));
  assert.ok(!hasNeverPaid({ plan: "Basic", plan_label: "Starter", premium_until: "2026-01-01" }), "an expired pass still means they were ours");
});

test("an application must accept the published partner terms, in their current version", async () => {
  const { readFileSync } = await import("node:fs");
  const published = /PARTNER_TERMS_VERSION = "([^"]+)"/.exec(readFileSync(new URL("../src/constants/partnerTerms.js", import.meta.url), "utf8"))[1];
  assert.equal(PARTNER_TERMS_VERSION, published, "api/_lib/public/partner.js and src/constants/partnerTerms.js must name the same version");
  const app = { ...base, kind: "other", message: "Un salon étudiant" };
  assert.match(cleanApplication({ ...app, termsAccepted: false }).error, /conditions/);
  assert.match(cleanApplication({ ...app, termsVersion: "2020-01-01" }).error, /rechargez la page/);
  const { row } = cleanApplication(app);
  assert.equal(row.terms_version, published);
  assert.ok(Date.parse(row.terms_accepted_at));
});

test("admin: a payout month and a partner code are checked by their real patterns", async () => {
  // The month check once lost its backslashes and refused every « Payer le solde ».
  const { PERIOD_RE, PARTNER_CODE_RE } = await import("../api/_lib/admin/partners.js");
  assert.ok(PERIOD_RE.test("2026-12"));
  assert.ok(!PERIOD_RE.test("dddd-dd"));
  assert.ok(!PERIOD_RE.test("2026-1"));
  assert.ok(PARTNER_CODE_RE.test("ABIR"));
  assert.ok(!PARTNER_CODE_RE.test("ab"));
  assert.ok(!PARTNER_CODE_RE.test("ABIR 10"));
});

test("published partner earnings match the server's, and the calculator matches its rules", async () => {
  const P = await import("../api/_lib/partners.js");
  const { PARTNER_EARNINGS: E, PARTNER_PLANS, simulatePartnerMonth } = await import("../src/constants/partnerTerms.js");
  assert.deepEqual(E.base, P.DEFAULT_COMMISSIONS);
  assert.deepEqual(E.above, P.DEFAULT_ABOVE);
  assert.equal(E.threshold, P.DEFAULT_THRESHOLD);
  assert.deepEqual(E.pointLevels, P.POINT_LEVELS);
  assert.equal(E.pointsPerBonus, P.POINTS_PER_BONUS);
  assert.equal(E.bonus, P.BONUS_AMOUNT);
  assert.equal(E.payoutDay, P.PAYOUT_DAY);
  assert.equal(E.payoutMinimum, P.PAYOUT_MINIMUM);
  assert.equal(E.inactivityMonths, P.INACTIVITY_MONTHS);
  for (const plan of PARTNER_PLANS) {
    for (const n of [1, 9, 10, 11, 19, 20, 25, 30, 40]) {
      const sales = [];
      let money = 0, points = 0;
      for (let i = 1; i <= n; i++) {
        const sale = { occurred_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), buyer_user_id: `u${i}`, plan_key: plan };
        money += P.commissionForPlan({}, plan, i);
        points += P.pointsForNewSale(sales, sale);
        sales.push(sale);
      }
      const sim = simulatePartnerMonth(plan, n);
      assert.equal(sim.money, money, `${plan} × ${n} money`);
      assert.equal(sim.points, points, `${plan} × ${n} points`);
    }
  }
  // Worked example: 12 Pro → 10 × 1 000 + 2 × 1 200; 9 × 15 + 3 × 20 points.
  assert.deepEqual(simulatePartnerMonth("Pro", 12), { money: 12400, points: 195, level: 1, bonuses: 0, bonus: 0, total: 12400 });
});

test("anti-fraud: a purchase that brought in no money earns no commission", async () => {
  const { creditPurchase } = await import("../api/_lib/partners.js");
  // No database call is even made (admin = null would throw if one were).
  for (const amount of [0, -5, null, undefined, "0"]) {
    assert.equal(await creditPurchase(null, { buyerUserId: "u1", externalId: "stripe:x", amount, plan: "Pro" }), null);
  }
});

test("anti-fraud: a partner code only claims new or never-paid accounts", async () => {
  const { claimable } = await import("../api/_lib/partners.js");
  const old = { created_at: "2020-01-01T00:00:00Z" };
  assert.ok(claimable({ created_at: new Date().toISOString() }, { plan_label: "Pro" }), "new account");
  assert.ok(claimable(old, {}), "old account that never paid");
  assert.ok(!claimable(old, { plan: "Basic", plan_label: "Starter", premium_until: "2025-01-01" }), "an old customer stays ours");
});
