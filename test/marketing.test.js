const test = require("node:test");
const assert = require("node:assert/strict");
const marketing = require("../marketing");
const admissions = require("../admissions");

const principal = { id: "u-principal", role: "principal" };
const CAMPAIGN_ID = "11111111-2222-4333-8444-555555555555";

function fakePool(answer) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return [answer(sql, params) || []];
    },
  };
}

test("a campaign's link and QR code point to /go/<code>", () => {
  assert.equal(marketing.linkFor("https://www.vellorapreschool.com/", "AB23CD"), "https://www.vellorapreschool.com/go/AB23CD");
  const qr = marketing.qrFor("https://www.vellorapreschool.com/go/AB23CD");
  assert.equal(qr.rows.length, qr.size);
  assert.ok(qr.rows.every((row) => row.length === qr.size && /^[01]+$/.test(row)));
  // The three finder squares: the top-left corner starts with seven dark modules.
  assert.equal(qr.rows[0].slice(0, 7), "1111111");
});

test("codes are upper-cased and look-alike characters are refused", () => {
  assert.equal(marketing.normalizeCode(" ab23cd "), "AB23CD");
  assert.equal(marketing.normalizeCode("AB0CDE"), null);
  assert.equal(marketing.normalizeCode("ABC"), null);
  assert.equal(marketing.normalizeCode("<script>"), null);
});

test("only the office can use marketing", async () => {
  const pool = fakePool(() => []);
  await assert.rejects(marketing.overview(pool, { id: "t", role: "teacher" }, "https://x"), /staff allowed by the principal/);
  await assert.rejects(marketing.save(pool, { id: "p", role: "parent" }, { name: "A", headline: "B" }, "https://x"), /staff allowed by the principal/);
});

test("saving checks the name, headline, points and photo", async () => {
  const pool = fakePool(() => []);
  await assert.rejects(marketing.save(pool, principal, { headline: "Hi" }, "https://x"), /name/);
  await assert.rejects(marketing.save(pool, principal, { name: "Diwali" }, "https://x"), /headline/);
  await assert.rejects(marketing.save(pool, principal, { name: "A", headline: "B", points: ["1", "2", "3", "4", "5"] }, "https://x"), /at most 4/);
  await assert.rejects(marketing.save(pool, principal, { name: "A", headline: "B", photo: "../../etc/passwd" }, "https://x"), /no longer in the library/);
});

test("a new campaign gets a code and comes back with its link and numbers", async () => {
  let stored;
  const pool = fakePool((sql, params) => {
    if (sql.startsWith("INSERT INTO marketing_campaigns")) {
      const [id, code, name, template, language, theme, headline, tagline, points, cta, caption, photo, showQr] = params;
      stored = { id, code, name, template, language, theme, headline, tagline, points, cta, caption, photo, show_qr: showQr, archived: 0, visits: 0, enquiries: 2, admitted: 1 };
      return { affectedRows: 1 };
    }
    if (sql.includes("FROM marketing_campaigns c WHERE c.id = ?")) return [stored];
    return [];
  });
  const { campaign } = await marketing.save(pool, principal, {
    name: "  Admissions  2027 ",
    headline: "Admissions open",
    language: "mr",
    theme: "nope",
    points: ["Play-based learning", "", "  Safe campus  "],
    photo: "site:hero",
  }, "https://www.vellorapreschool.com");
  assert.match(campaign.code, /^[A-Z2-9]{6}$/);
  assert.equal(campaign.name, "Admissions 2027");
  assert.equal(campaign.language, "mr");
  assert.equal(campaign.theme, "sky");
  assert.deepEqual(campaign.points, ["Play-based learning", "Safe campus"]);
  assert.equal(campaign.photoUrl, "/assets/vellora-hero-learning.jpeg");
  assert.equal(campaign.link, `https://www.vellorapreschool.com/go/${campaign.code}`);
  assert.deepEqual(campaign.stats, { visits: 0, enquiries: 2, admitted: 1 });
});

test("a link visit is counted once per half hour, and never for link previews", async () => {
  const pool = fakePool((sql) => (sql.startsWith("SELECT id FROM marketing_campaigns WHERE code") ? [{ id: CAMPAIGN_ID }] : { affectedRows: 1 }));
  const counted = () => pool.calls.filter((call) => call.sql.startsWith("UPDATE marketing_campaigns SET visits")).length;
  const browser = "Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile";
  const start = 1_800_000_000_000;
  assert.equal(await marketing.visit(pool, "zz23kq", { address: "1.2.3.4", userAgent: browser }, start), "ZZ23KQ");
  await marketing.visit(pool, "ZZ23KQ", { address: "1.2.3.4", userAgent: browser }, start + 60_000);
  assert.equal(counted(), 1);
  await marketing.visit(pool, "ZZ23KQ", { address: "1.2.3.4", userAgent: browser }, start + 31 * 60_000);
  assert.equal(counted(), 2);
  await marketing.visit(pool, "ZZ23KQ", { address: "5.6.7.8", userAgent: "WhatsApp/2.23.20.0 A" }, start);
  await marketing.visit(pool, "ZZ23KQ", { address: "5.6.7.9", userAgent: "facebookexternalhit/1.1" }, start);
  assert.equal(counted(), 2);
  assert.equal(await marketing.visit(pool, "bad!", { address: "1.2.3.4", userAgent: browser }), null);
});

test("a website enquiry from a campaign link is marked with the campaign", async () => {
  const pool = fakePool((sql) => {
    if (sql.startsWith("SELECT id FROM marketing_campaigns WHERE code")) return [{ id: CAMPAIGN_ID }];
    if (sql.startsWith("SELECT id FROM users")) return [];
    return { affectedRows: 1 };
  });
  await admissions.submitPublic(pool, { parentName: "Ravi", phone: "9811111111", campaign: "zz23kq" });
  const insert = pool.calls.find((call) => call.sql.startsWith("INSERT INTO admission_enquiries"));
  assert.equal(insert.params[9], "website");
  assert.equal(insert.params[10], CAMPAIGN_ID);
});

test("the office can note the campaign of a walk-in, but only a real one", async () => {
  const pool = fakePool(() => []);
  await assert.rejects(admissions.create(pool, principal, { childName: "Asha", parentName: "Ravi", mobile: "9811111111", campaignId: "x" }), /valid campaign/);
  await assert.rejects(admissions.create(pool, principal, { childName: "Asha", parentName: "Ravi", mobile: "9811111111", campaignId: CAMPAIGN_ID }), /no longer exists/);
});
