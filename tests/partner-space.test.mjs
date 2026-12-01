// Partner space (api/_lib/partners.js): the fixed commission per plan, who a
// purchase is credited to (and who it never is), the monthly statement, and
// the emails.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planKey, commissionForPlan, buyerLabel, salesSummary, creditPurchase,
  receivedEmail, acceptedEmail, declinedEmail, DEFAULT_COMMISSIONS,
} from "../api/_lib/partners.js";

test("plan names, old and new, map to the three passes", () => {
  assert.equal(planKey("Starter"), "Starter");
  assert.equal(planKey("Visa"), "Starter");
  assert.equal(planKey("Première classe"), "Pro");
  assert.equal(planKey("VIP"), "Ultimate");
  assert.equal(planKey("Passeport"), null);
  assert.equal(planKey(null), null);
});

test("the commission is the partner's fixed amount for the plan, else the default", () => {
  assert.deepEqual(DEFAULT_COMMISSIONS, { Starter: 500, Pro: 1000, Ultimate: 2500 });
  assert.equal(commissionForPlan({}, "Pro"), 1000);
  assert.equal(commissionForPlan({ commissions: { Starter: 300, Pro: 900, Ultimate: 2000 } }, "VIP"), 2000);
  assert.equal(commissionForPlan({ commissions: { Pro: 0 } }, "Pro"), 0);
  assert.equal(commissionForPlan({}, "Passeport"), 0);
});

test("the partner sees a buyer as first name and initial only", () => {
  assert.equal(buyerLabel({ user_metadata: { display_name: "imen benali" } }), "Imen B.");
  assert.equal(buyerLabel({ user_metadata: { name: "Sousi" } }), "Sousi");
  assert.equal(buyerLabel({ user_metadata: { full_name: "Doudi Ait Ahmed" } }), "Doudi A.");
  assert.equal(buyerLabel({ user_metadata: {} }), null);
});

test("the monthly statement adds up per plan and per month, and knows what was paid", () => {
  const sales = [
    { occurred_at: "2026-11-03T10:00:00Z", plan_key: "Starter", commission: 300 },
    { occurred_at: "2026-11-12T10:00:00Z", plan_key: "Pro", commission: 800 },
    { occurred_at: "2026-11-20T10:00:00Z", plan_key: "Ultimate", commission: 1800 },
    { occurred_at: "2026-10-15T10:00:00Z", plan: "Première classe", commission: 800 },
  ];
  const payouts = [{ amount: 800, currency: "DZD", period: "2026-11", paid_at: "2026-11-01T09:00:00Z" }];
  const { totals, byPlan, months } = salesSummary(sales, payouts, new Date("2026-11-30T12:00:00Z"));
  assert.equal(totals.commission, 3700);
  assert.equal(totals.paid, 800);
  assert.equal(totals.due, 2900);
  assert.equal(totals.payable, false, "2 900 DA is under the 5 000 DA minimum: carried over");
  assert.equal(totals.nextPayout, "2026-12-28", "the 30th is past the 28th: next month's");
  assert.deepEqual(byPlan.map((x) => `${x.plan} ${x.sales} ${x.commission}`), ["Starter 1 300", "Pro 2 1600", "Ultimate 1 1800"]);
  assert.deepEqual(months.map((m) => `${m.month} ${m.commission} ${m.settled ? "payé" : `dû ${m.due}`}`), ["2026-11 2900 dû 2900", "2026-10 800 payé"]);
});

test("payouts settle the oldest months first, a carried-over month included", () => {
  const sales = [
    { occurred_at: "2026-09-10T10:00:00Z", plan_key: "Pro", commission: 1000 }, // under the minimum: carried over
    { occurred_at: "2026-10-10T10:00:00Z", plan_key: "Ultimate", commission: 2500 },
    { occurred_at: "2026-10-20T10:00:00Z", plan_key: "Ultimate", commission: 2500 },
    { occurred_at: "2026-11-05T10:00:00Z", plan_key: "Pro", commission: 1000 },
  ];
  const payouts = [{ amount: 6500, paid_at: "2026-11-28T10:00:00Z", period: "2026-11" }]; // paid on the 28th: Sept + Oct (6 000) and 500 of Nov
  const { totals, months } = salesSummary(sales, payouts, new Date("2026-11-29T12:00:00Z"));
  assert.deepEqual(months.map((m) => `${m.month} ${m.settled ? "payé" : m.paid > 0 ? `partiel ${m.paid}` : "dû"}`), ["2026-11 partiel 500", "2026-10 payé", "2026-09 payé"]);
  assert.equal(months.find((m) => m.month === "2026-09").paidAt, "2026-11-28T10:00:00Z");
  assert.equal(totals.due, 500);
});

test("the next payout is the 28th of this month, or of the next once it has passed", async () => {
  const { nextPayoutDate } = await import("../api/_lib/partners.js");
  assert.equal(nextPayoutDate(new Date("2026-12-05T10:00:00Z")), "2026-12-28");
  assert.equal(nextPayoutDate(new Date("2026-12-28T10:00:00Z")), "2026-12-28");
  assert.equal(nextPayoutDate(new Date("2026-12-29T10:00:00Z")), "2027-01-28");
});

// An in-memory stand-in for the Supabase client: just the calls creditPurchase makes.
function fakeAdmin({ partners = [], referrals = [], users = {} }) {
  const db = { partners, partner_referrals: referrals, partner_sales: [] };
  return {
    db,
    auth: { admin: { getUserById: async (id) => ({ data: { user: users[id] || null } }) } },
    from(table) {
      const filters = {};
      const ranges = [];
      const rows = () => db[table].filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v) && ranges.every((test) => test(r)));
      const q = {
        select() { return q; },
        eq(k, v) { filters[k] = v; return q; },
        gte(k, v) { ranges.push((r) => String(r[k] ?? "") >= v); return q; },
        lt(k, v) { ranges.push((r) => String(r[k] ?? "") < v); return q; },
        // awaited directly: a { count, head } query
        then(resolve) { resolve({ count: rows().length, data: rows() }); },
        async maybeSingle() { return { data: rows()[0] || null }; },
        insert(row) {
          const clash =
            (table === "partner_sales" && db.partner_sales.some((s) => s.external_id === row.external_id)) ||
            (table === "partner_referrals" && row.kind === "signup" && db.partner_referrals.some((r) => r.kind === "signup" && r.user_id === row.user_id));
          if (!clash) db[table].push(table === "partner_sales" ? { occurred_at: new Date().toISOString(), ...row } : row);
          const result = { data: clash ? null : row, error: clash ? { code: "23505" } : null };
          return Object.assign(Promise.resolve(result), { select: () => ({ single: async () => result }) });
        },
      };
      return q;
    },
  };
}

const ABIR = { id: "p-abir", user_id: "u-abir", status: "active", code: "ABIR", commissions: { Starter: 300, Pro: 800, Ultimate: 1800 } };
const FRIENDS = {
  "u-imen": { user_metadata: { display_name: "Imen Benali" } },
  "u-sousi": { user_metadata: { display_name: "Sousi Kaci" } },
  "u-doudi": { user_metadata: { display_name: "Doudi Ait" } },
};

test("Abir earns her fixed amount on each friend's purchase, card or dinars, forever", async () => {
  const admin = fakeAdmin({
    partners: [ABIR],
    referrals: ["u-imen", "u-sousi", "u-doudi"].map((u) => ({ partner_id: "p-abir", kind: "signup", user_id: u })),
    users: FRIENDS,
  });
  await creditPurchase(admin, { buyerUserId: "u-imen", source: "stripe", externalId: "stripe:1", amount: 9.99, currency: "usd", plan: "Starter" });
  await creditPurchase(admin, { buyerUserId: "u-sousi", source: "dzd", externalId: "dzd:2", amount: 4000, currency: "DZD", plan: "Pro" });
  await creditPurchase(admin, { buyerUserId: "u-doudi", source: "dzd", externalId: "dzd:3", amount: 9900, currency: "DZD", plan: "Ultimate" });
  await creditPurchase(admin, { buyerUserId: "u-imen", source: "dzd", externalId: "dzd:4", amount: 4000, currency: "DZD", plan: "Pro" }); // a renewal, months later
  assert.deepEqual(admin.db.partner_sales.map((s) => `${s.buyer_label} ${s.plan_key} ${s.commission} ${s.commission_currency}`),
    ["Imen B. Starter 300 DZD", "Sousi K. Pro 800 DZD", "Doudi A. Ultimate 1800 DZD", "Imen B. Pro 800 DZD"]);
  assert.equal(await creditPurchase(admin, { buyerUserId: "u-imen", source: "dzd", externalId: "dzd:4", amount: 4000, currency: "DZD", plan: "Pro" }), null, "a double approval adds nothing");
  assert.equal(admin.db.partner_sales.length, 4);
});

test("a partner's code at checkout ties a buyer who had no partner yet", async () => {
  const admin = fakeAdmin({ partners: [ABIR], users: FRIENDS });
  const sale = await creditPurchase(admin, { buyerUserId: "u-imen", codes: ["abir"], source: "stripe", externalId: "stripe:9", amount: 9.99, currency: "usd", plan: "Pro" });
  assert.equal(sale.commission, 800);
  assert.deepEqual(admin.db.partner_referrals.map((r) => `${r.user_id} ${r.source}`), ["u-imen code"]);
});

test("never credited: the partner's own purchase, a paused partner, a buyer who belongs to someone else, no partner at all", async () => {
  const OTHER = { id: "p-other", user_id: "u-other", status: "active", code: "OTHER", commissions: {} };
  const admin = fakeAdmin({
    partners: [ABIR, OTHER, { ...ABIR, id: "p-paused", code: "PAUSED", status: "paused" }],
    referrals: [{ partner_id: "p-other", kind: "signup", user_id: "u-sousi" }, { partner_id: "p-paused", kind: "signup", user_id: "u-doudi" }],
    users: FRIENDS,
  });
  assert.equal(await creditPurchase(admin, { buyerUserId: "u-abir", codes: ["ABIR"], source: "dzd", externalId: "dzd:a", amount: 4000, currency: "DZD", plan: "Pro" }), null, "own purchase");
  assert.equal(await creditPurchase(admin, { buyerUserId: "u-doudi", source: "dzd", externalId: "dzd:b", amount: 4000, currency: "DZD", plan: "Pro" }), null, "paused partner");
  const other = await creditPurchase(admin, { buyerUserId: "u-sousi", codes: ["ABIR"], source: "dzd", externalId: "dzd:c", amount: 4000, currency: "DZD", plan: "Pro" });
  assert.equal(other.partner_id, "p-other", "first partner wins, even if another partner's code is typed");
  assert.equal(await creditPurchase(admin, { buyerUserId: "u-imen", source: "dzd", externalId: "dzd:d", amount: 4000, currency: "DZD", plan: "Pro" }), null, "no partner");
});

test("emails: French by default, English when applied in English, code and space link included", () => {
  const fr = receivedEmail({ name: "Samira Benali", lang: "fr", desired_code: "SAMIRA10" });
  assert.match(fr.subject, /bien reçu/);
  assert.match(fr.html, /Bonjour Samira,/);
  assert.match(fr.html, /SAMIRA10/);
  const en = acceptedEmail({ app: { lang: "en" }, partner: { name: "Amine", email: "amine@x.com", code: "AMINE15", discount_pct: 15 }, message: "Welcome!" });
  assert.match(en.subject, /Welcome/);
  assert.match(en.html, /AMINE15/);
  assert.match(en.html, /15% off/);
  assert.match(en.html, /espace-partenaire/);
  assert.match(en.html, /amine@x\.com/);
  const no = declinedEmail({ app: { name: "Ali", lang: "fr" }, message: "Merci.\n\nNous ne pouvons pas donner suite." });
  assert.match(no.html, /Nous ne pouvons pas donner suite/);
});

test("the welcome email carries the partner's referral link", async () => {
  const { referralUrl } = await import("../api/_lib/partners.js");
  assert.equal(referralUrl("SAMIRA10"), "https://www.tcfpasserelle.com/?ref=SAMIRA10");
  const { html } = acceptedEmail({ app: { lang: "fr" }, partner: { name: "Samira", email: "s@x.dz", code: "SAMIRA10", discount_pct: 10 }, message: "Bienvenue." });
  assert.match(html, /\?ref=SAMIRA10/);
  assert.match(html, /500 DA/); // the earnings per plan (default grid)
  assert.match(html, /le 28 de chaque mois/);
  assert.match(html, /rattachée pour toujours/);
});

test("an invitation links to our own password page, never to Supabase's verify URL", async () => {
  const { activationUrl, inviteEmail } = await import("../api/_lib/partners.js");
  assert.equal(activationUrl("abc123"), "https://www.tcfpasserelle.com/nouveau-mot-de-passe?token_hash=abc123&type=invite");
  assert.equal(activationUrl("abc123", "recovery"), "https://www.tcfpasserelle.com/nouveau-mot-de-passe?token_hash=abc123&type=recovery");
  const link = activationUrl("abc123");
  const { subject, html } = inviteEmail({ partner: { name: "École Horizon", code: "HORIZON", discount_pct: 15 }, email: "eleve@x.dz", link });
  assert.equal(subject, "École Horizon vous invite sur TCF Passerelle");
  assert.ok(html.includes(link.replace(/&/g, "&")) || html.includes(link));
  assert.match(html, /Activer mon compte/);
  assert.match(html, /HORIZON/);
  assert.match(html, /15 % de réduction|15&nbsp;% de réduction/);
  assert.match(html, /eleve@x\.dz/);
  assert.match(html, /Mot de passe oublié/);
  const plain = inviteEmail({ partner: { name: "Prof Ali" }, email: "e@x.dz", link });
  assert.doesNotMatch(plain.html, /réduction/, "no code, no discount sentence");
});

test("the activation link opens the live site, or this project's own preview — nothing else", async () => {
  const { linkBase } = await import("../api/_lib/partners.js");
  assert.equal(linkBase("https://tcf-project-pxt9-mg1xq9i7b-extaziiks-projects.vercel.app"), "https://tcf-project-pxt9-mg1xq9i7b-extaziiks-projects.vercel.app");
  assert.equal(linkBase("https://www.tcfpasserelle.com"), "https://www.tcfpasserelle.com");
  assert.equal(linkBase("https://evil.example"), "https://www.tcfpasserelle.com");
  assert.equal(linkBase("https://tcf-project-pxt9-x-extaziiks-projects.vercel.app.evil.com"), "https://www.tcfpasserelle.com");
  assert.equal(linkBase(undefined), "https://www.tcfpasserelle.com");
});

test("points: 8 / 15 / 40 per pass, and a 5 000 DA bonus every 500 points, in the month that reached it", async () => {
  const { POINTS, pointsForPlan } = await import("../api/_lib/partners.js");
  assert.deepEqual(POINTS, { Starter: 8, Pro: 15, Ultimate: 40 });
  assert.equal(pointsForPlan("VIP"), 40, "legacy names count too");
  // 12 Ultimate in October (480 pts), the 13th in November crosses 500.
  const sales = [
    ...Array.from({ length: 12 }, (_, i) => ({ occurred_at: `2026-10-${String(i + 1).padStart(2, "0")}T10:00:00Z`, plan_key: "Ultimate", commission: 2500, points: 40 })),
    { occurred_at: "2026-11-02T10:00:00Z", plan_key: "Ultimate", commission: 2500, points: 40 },
    { occurred_at: "2026-11-03T10:00:00Z", plan_key: "Starter", commission: 500 }, // recorded before the points column: 8 from its plan
  ];
  const { totals, months } = salesSummary(sales, [], new Date("2026-11-10T10:00:00Z"));
  assert.equal(totals.points, 528);
  assert.equal(totals.bonuses, 1);
  assert.equal(totals.bonus, 5000);
  assert.equal(totals.earned, 13 * 2500 + 500 + 5000);
  assert.equal(totals.pointsToNext, 472);
  const nov = months.find((m) => m.month === "2026-11");
  const oct = months.find((m) => m.month === "2026-10");
  assert.equal(nov.bonus, 5000, "the bonus belongs to the month of the sale that crossed 500");
  assert.equal(oct.bonus, 0);
  assert.equal(nov.earned, 2500 + 500 + 5000);
});

test("each new sale stores its points, frozen like the commission", async () => {
  const admin = fakeAdmin({ partners: [ABIR], referrals: [{ partner_id: "p-abir", kind: "signup", user_id: "u-imen" }], users: FRIENDS });
  const sale = await creditPurchase(admin, { buyerUserId: "u-imen", source: "dzd", externalId: "dzd:p1", amount: 4000, currency: "DZD", plan: "Pro" });
  assert.equal(sale.points, 15);
});

test("« Versement effectué » says how much, how, which months, what remains and the points", async () => {
  const { payoutEmail } = await import("../api/_lib/partners.js");
  const sales = [
    { occurred_at: "2026-10-10T10:00:00Z", plan_key: "Ultimate", commission: 2500, points: 40 },
    { occurred_at: "2026-11-10T10:00:00Z", plan_key: "Ultimate", commission: 2500, points: 40 },
    { occurred_at: "2026-11-20T10:00:00Z", plan_key: "Pro", commission: 1000, points: 15 },
  ];
  const payout = { amount: 5000, method: "baridimob", note: "REF123", paid_at: "2026-11-28T10:00:00Z" };
  const summary = salesSummary(sales, [payout], new Date("2026-11-28T12:00:00Z"));
  const { subject, html } = payoutEmail({ partner: { name: "Abir Kaci" }, payout, summary, lang: "fr" });
  // French number formatting groups thousands with a narrow no-break space.
  const plain = (x) => x.replace(/[  ]/g, " ");
  const text = plain(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#39;/g, "'")).replace(/\s+/g, " ");
  assert.equal(plain(subject), "Versement effectué : 5 000 DA");
  assert.match(text, /Bonjour Abir/);
  assert.match(text, /5 000 DA par BaridiMob \/ CCP \(référence : REF123\)/);
  assert.match(text, /octobre 2026, novembre 2026 \(en partie\)/);
  assert.match(text, /Solde restant à recevoir : 1 000 DA — versé le 28 dès qu'il atteindra 5 000 DA/);
  assert.match(text, /95 pts — encore 405 pts/);
  const en = payoutEmail({ partner: { name: "Abir" }, payout, summary, lang: "en" });
  assert.equal(plain(en.subject), "Payment sent: 5 000 DA");
});

test("brackets: each month, sales 1 to 10 earn the base grid, from the 11th the higher one", async () => {
  const { commissionGrid, DEFAULT_THRESHOLD, DEFAULT_ABOVE } = await import("../api/_lib/partners.js");
  assert.equal(DEFAULT_THRESHOLD, 10);
  assert.deepEqual(DEFAULT_ABOVE, { Starter: 600, Pro: 1200, Ultimate: 2800 });
  assert.equal(commissionForPlan({}, "Pro", 10), 1000);
  assert.equal(commissionForPlan({}, "Pro", 11), 1200);
  assert.equal(commissionForPlan({}, "Ultimate", 11), 2800);
  const own = { commissions: { Starter: 400, Pro: 900, Ultimate: 2000, threshold: 5, above: { Starter: 700, Pro: 1500, Ultimate: 3000 } } };
  assert.equal(commissionForPlan(own, "Pro", 5), 900);
  assert.equal(commissionForPlan(own, "Pro", 6), 1500);
  assert.deepEqual(commissionGrid({ commissions: { Starter: 300, Pro: 800, Ultimate: 1800 } }).above, DEFAULT_ABOVE, "an older partner gets the default second level");
});

test("Abir: 12 Pro sales in December earn 10 × 1 000 + 2 × 1 200, and January starts again at level 1", async () => {
  const abir = { id: "p-abir2", user_id: "u-abir", status: "active", code: "ABIR2", commissions: { Starter: 500, Pro: 1000, Ultimate: 2500, threshold: 10, above: { Starter: 600, Pro: 1200, Ultimate: 2800 } } };
  const buyers = Array.from({ length: 13 }, (_, i) => `u-${i}`);
  const admin = fakeAdmin({ partners: [abir], referrals: buyers.map((u) => ({ partner_id: "p-abir2", kind: "signup", user_id: u })), users: {} });
  for (let i = 0; i < 12; i++) {
    await creditPurchase(admin, { buyerUserId: buyers[i], source: "dzd", externalId: `dzd:dec-${i}`, amount: 4000, currency: "DZD", plan: "Pro", occurredAt: `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z` });
  }
  const december = admin.db.partner_sales.map((x) => x.commission);
  assert.deepEqual(december, [...Array(10).fill(1000), 1200, 1200]);
  assert.equal(december.reduce((a, b) => a + b, 0), 12400);
  await creditPurchase(admin, { buyerUserId: buyers[12], source: "dzd", externalId: "dzd:jan-0", amount: 4000, currency: "DZD", plan: "Pro", occurredAt: "2027-01-02T10:00:00Z" });
  assert.equal(admin.db.partner_sales.at(-1).commission, 1000, "a new month starts again at level 1");
});

// Point levels: different filleuls buying within one month lift the level.
const sale = (day, buyer, plan = "Pro") => ({ occurred_at: `${day}T10:00:00Z`, buyer_user_id: buyer, plan_key: plan });
const month = (ym, n, from = 0) => Array.from({ length: n }, (_, i) => sale(`${ym}-${String(i + 1).padStart(2, "0")}`, `u${from + i}`));

test("point levels: the 10th different buyer of the month reaches level 1, at once", async () => {
  const { pointLevelState } = await import("../api/_lib/partners.js");
  const st = pointLevelState(month("2026-12", 11), new Date("2026-12-20T00:00:00Z"));
  assert.deepEqual(st.levels.map((x) => x.level), [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
  assert.equal(st.level, 1);
  assert.deepEqual(st.points, { Starter: 15, Pro: 20, Ultimate: 45 });
  assert.equal(st.monthBuyers, 11);
  assert.deepEqual(st.nextLevel, { level: 2, min: 20, missing: 9 });
});

test("point levels: a buyer counts once a month; levels can be jumped; the level is kept next month", async () => {
  const { pointLevelState } = await import("../api/_lib/partners.js");
  const repeat = [...month("2026-12", 9), sale("2026-12-20", "u0"), sale("2026-12-21", "u1")];
  assert.equal(pointLevelState(repeat, new Date("2026-12-31T00:00:00Z")).level, 0, "9 different buyers: still the start");
  const big = month("2026-12", 25);
  assert.equal(pointLevelState(big, new Date("2026-12-31T00:00:00Z")).level, 2, "25 in one month: straight to level 2");
  const next = [...big, sale("2027-01-05", "u99")];
  const st = pointLevelState(next, new Date("2027-01-10T00:00:00Z"));
  assert.equal(st.level, 2, "kept in January with a single buyer");
  assert.equal(st.monthBuyers, 1, "the monthly count started again");
});

test("point levels: 3 months without a purchase drop a level (level 3 falls to level 1)", async () => {
  const { pointLevelState } = await import("../api/_lib/partners.js");
  const lvl3 = month("2026-10", 30); // last purchase 30 Oct
  assert.equal(pointLevelState(lvl3, new Date("2027-01-29T00:00:00Z")).level, 3, "just under 3 months: kept");
  assert.equal(pointLevelState(lvl3, new Date("2027-01-30T12:00:00Z")).level, 1, "3 months: level 3 → level 1");
  assert.equal(pointLevelState(lvl3, new Date("2027-04-30T12:00:00Z")).level, 0, "3 more months: level 1 → start");
  const lvl2 = month("2026-10", 20);
  assert.equal(pointLevelState(lvl2, new Date("2027-01-21T00:00:00Z")).level, 1, "level 2 → level 1");
  const back = [...lvl3, sale("2027-02-15", "u500")];
  assert.equal(pointLevelState(back, new Date("2027-02-20T00:00:00Z")).level, 1, "a new sale after the drop starts from level 1");
  assert.ok(pointLevelState(lvl3, new Date("2026-11-15T00:00:00Z")).dropsAt.startsWith("2027-01-30"));
});

test("a new sale is stored with the points of the level it reaches", async () => {
  const partner = { id: "p-lv", user_id: "u-owner", status: "active", code: "LV", commissions: {} };
  const buyers = Array.from({ length: 10 }, (_, i) => `b${i}`);
  const admin = fakeAdmin({ partners: [partner], referrals: buyers.map((u) => ({ partner_id: "p-lv", kind: "signup", user_id: u })) });
  for (let i = 0; i < 10; i++) {
    await creditPurchase(admin, { buyerUserId: buyers[i], source: "dzd", externalId: `dzd:lv${i}`, amount: 4000, currency: "DZD", plan: "Pro", occurredAt: `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z` });
  }
  assert.deepEqual(admin.db.partner_sales.map((x) => x.points), [...Array(9).fill(15), 20], "the 10th buyer's Pro already earns level-1 points");
});
