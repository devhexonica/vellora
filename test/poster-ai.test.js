const test = require("node:test");
const assert = require("node:assert/strict");
const posterAi = require("../poster-ai");
const marketing = require("../marketing");

test("the planner has 10 ideas for every day, with the school's details filled in", () => {
  const ideas = posterAi.ideasFor("2027-01-01", "main");
  assert.equal(ideas.length, 10);
  assert.deepEqual(ideas.map((idea) => idea.option), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(ideas[0].headline, "New year. New school. New confidence.");
  const caption = posterAi.fillSchool(ideas[0].caption);
  assert.doesNotMatch(caption, /\[[A-Z]/);
  assert.match(caption, /Pune/);
  assert.match(caption, /Junior KG/);
});

test("dates outside the planner's year use the same day and month", () => {
  const christmas = posterAi.ideasFor("2026-12-25", "main");
  assert.equal(christmas.length, 10);
  assert.equal(christmas[0].date, "2027-12-25");
  assert.equal(posterAi.ideasFor("2028-02-29", "main")[0].date, "2027-02-28");
});

test("a second occasion on the same day is its own slot", () => {
  assert.equal(posterAi.ideasFor("2027-08-15", "extra").length, 10);
  assert.match(posterAi.ideasFor("2027-08-15", "extra")[0].occasion, /Eid/);
  assert.equal(posterAi.ideasFor("2027-01-02", "extra").length, 0);
});

test("the design request carries the day's idea and asks for Devanagari on Marathi days", () => {
  const english = posterAi.designRequest(posterAi.ideaFor("2027-01-01", "main", 1));
  assert.match(english, /New year\. New school\. New confidence\./);
  assert.match(english, /9762953034/);
  assert.doesNotMatch(english, /Devanagari/);
  const marathi = posterAi.designRequest(posterAi.ideaFor("2027-02-27", "main", 1));
  assert.match(marathi, /Marathi in Devanagari/);
});

test("the SVG from Claude is cut out of the reply and made safe", () => {
  const reply = [
    "Here you go:",
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">',
    '<image href="file:///etc/passwd" width="10" height="10"/>',
    '<use xlink:href="http://evil.example/x.svg#a"/><use href="#ok"/>',
    '<rect fill="url(https://evil.example/p)" stroke="url(#grad)"/>',
    "</svg>",
    "Thanks",
  ].join("\n");
  const svg = posterAi.cleanSvg(reply);
  assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
  assert.doesNotMatch(svg, /<image|evil\.example|passwd|Thanks/);
  assert.match(svg, /href="#ok"/);
  assert.match(svg, /url\(#grad\)/);
  assert.throws(() => posterAi.cleanSvg("no drawing here"), /without a poster/);
  assert.throws(() => posterAi.cleanSvg('<svg><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]></svg>'), /could not be used/);
});

test("the design is drawn as a 1080 x 1080 Instagram JPEG with the logo tile top right", async () => {
  const jpeg = await posterAi.render('<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#123456"/></svg>');
  const sharp = require("sharp");
  const meta = await sharp(jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1080);
  assert.equal(meta.height, 1080);
  const pixel = async (left, top) => [...(await sharp(jpeg).extract({ left, top, width: 1, height: 1 }).raw().toBuffer())];
  const tileEdge = await pixel(1080 - 40 - 118, 46);
  assert.ok(tileEdge.every((value) => value > 240), `white tile top right: ${tileEdge}`);
  const topLeft = await pixel(60, 60);
  assert.ok(topLeft[2] < 120, `top left keeps the design: ${topLeft}`);
});

test("the admissions year runs from August", () => {
  assert.equal(posterAi.admissionYear("2026-12-22"), "2027–28");
  assert.equal(posterAi.admissionYear("2027-03-01"), "2027–28");
  assert.equal(posterAi.admissionYear("2027-07-31"), "2027–28");
  assert.equal(posterAi.admissionYear("2027-08-01"), "2028–29");
  assert.equal(posterAi.admissionYear("2099-09-01"), "2100–01");
});

test("the request asks for ADMISSION OPEN, the year, the greeting and a quote", () => {
  const request = posterAi.designRequest(posterAi.ideaFor("2027-12-22", "main", 1), { date: "2026-12-22", fullLogo: true });
  assert.match(request, /First line: "ADMISSION OPEN"/);
  assert.match(request, /Below it: "2027–28"/);
  assert.match(request, /Main heading \(the greeting\): "Numbers can tell stories"/);
  assert.match(request, /quote/);
  assert.match(request, /Footer: "Call \/ WhatsApp 9762953034"/);
  const noLogo = posterAi.designRequest(posterAi.ideaFor("2027-12-22", "main", 1), { date: "2026-12-22", fullLogo: false });
  assert.match(noLogo, /Footer: "Vellora English Medium Preschool, Pune · 9762953034"/);
  assert.match(posterAi.SYSTEM_PROMPT, /width="1080" height="1080"/);
  assert.match(posterAi.SYSTEM_PROMPT, /no board, banner, ribbon, patch, box/);
});

// A pool that keeps marketing_ai_posters rows in memory.
function posterPool() {
  const rows = [];
  let clock = 0;
  const now = () => new Date(Date.UTC(2027, 0, 1, 0, 0, 0, clock++));
  return {
    rows,
    async query(sql, params = []) {
      if (sql.startsWith("INSERT INTO marketing_ai_posters")) {
        const [id, date, slot, option, premium, headline, occasion, caption, userId] = params;
        const existing = rows.find((row) => row.poster_date === date && row.slot === slot && row.option_no === option);
        if (existing) Object.assign(existing, { status: "working", premium, error: null, picked_at: now(), updated_at: new Date() });
        else rows.push({ id, poster_date: date, slot, option_no: option, premium, status: "working", headline, occasion, caption, requested_by: userId, picked_at: now(), updated_at: new Date() });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith("SELECT * FROM marketing_ai_posters WHERE poster_date = ? AND slot = ? AND option_no = ?")) {
        return [rows.filter((row) => row.poster_date === params[0] && row.slot === params[1] && row.option_no === params[2])];
      }
      if (sql.startsWith("SELECT * FROM marketing_ai_posters WHERE poster_date = ? AND slot = ? ORDER BY picked_at DESC")) {
        return [rows.filter((row) => row.poster_date === params[0] && row.slot === params[1]).sort((a, b) => b.picked_at - a.picked_at).slice(0, 1)];
      }
      if (sql.startsWith("SELECT * FROM marketing_ai_posters WHERE poster_date = ?")) {
        return [rows.filter((row) => row.poster_date === params[0])];
      }
      if (sql.startsWith("UPDATE marketing_ai_posters SET status = 'ready'")) {
        Object.assign(rows.find((row) => row.id === params[3]), { status: "ready", model: params[0] });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith("UPDATE marketing_ai_posters SET status = 'failed'")) {
        Object.assign(rows.find((row) => row.id === params[1]), { status: "failed", error: params[0] });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes("JOIN (SELECT poster_date")) return [[]];
      if (sql.startsWith("INSERT IGNORE INTO scheduled_runs")) return [{ affectedRows: 1 }];
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

test("Refresh designs the day's next idea, then wraps round to the first", async (t) => {
  const asked = [];
  posterAi._setDesign(async (idea) => {
    asked.push(idea.option);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#fde047"/></svg>', usage: {}, model: "test" };
  });
  const dir = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "vellora-ai-"));
  process.env.UPLOADS_DIR = dir;
  t.after(() => {
    posterAi._setDesign(null);
    delete process.env.UPLOADS_DIR;
    require("node:fs").rmSync(dir, { recursive: true, force: true });
  });
  const pool = posterPool();
  const user = { id: "u1", role: "principal" };
  let result = await posterAi.refresh(pool, user, { date: "2027-01-01" });
  assert.equal(result.poster.option, 1);
  assert.equal(result.poster.status, "working");
  await settle();
  result = await posterAi.day(pool, "2027-01-01");
  assert.equal(result.slots[0].current.status, "ready");
  assert.match(result.slots[0].current.imageUrl, /^\/api\/marketing\/ai\/[0-9a-f-]{36}\/image\?v=\d+$/);
  for (let i = 2; i <= 10; i += 1) {
    result = await posterAi.refresh(pool, user, { date: "2027-01-01" });
    assert.equal(result.poster.option, i);
    await settle();
  }
  result = await posterAi.refresh(pool, user, { date: "2027-01-01" });
  assert.equal(result.poster.option, 1);
  await settle();
  assert.deepEqual(asked, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
  const day = await posterAi.day(pool, "2027-01-01");
  assert.equal(day.slots[0].designs.length, 10);
  const file = await posterAi.image({ query: async () => [[pool.rows[0]]] }, pool.rows[0].id);
  assert.match(file.fileName, /^vellora-poster-2027-01-01-1\.jpg$/);
});

test("daily posters use the low-cost model; Premium redesigns the idea on show with the best one", async (t) => {
  const daily = posterAi.buildRequest(posterAi.ideaFor("2027-01-01", "main", 1));
  assert.equal(daily.model, "claude-haiku-5-5");
  assert.equal(daily.fallbacks, undefined);
  assert.equal(daily.betas, undefined);
  const premium = posterAi.buildRequest(posterAi.ideaFor("2027-01-01", "main", 1), true);
  assert.equal(premium.model, "claude-opus-5-5");
  assert.equal(premium.fallbacks, "default");
  assert.deepEqual(premium.betas, ["server-side-fallback-2026-07-01"]);

  const asked = [];
  posterAi._setDesign(async (idea, options) => {
    asked.push([idea.option, Boolean(options?.premium)]);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#fde047"/></svg>', usage: {}, model: "test" };
  });
  const dir = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "vellora-ai-"));
  process.env.UPLOADS_DIR = dir;
  t.after(() => {
    posterAi._setDesign(null);
    delete process.env.UPLOADS_DIR;
    require("node:fs").rmSync(dir, { recursive: true, force: true });
  });
  const pool = posterPool();
  const user = { id: "u1", role: "principal" };
  await posterAi.refresh(pool, user, { date: "2027-01-05" });
  await settle();
  await posterAi.refresh(pool, user, { date: "2027-01-05" });
  await settle();
  let result = await posterAi.refresh(pool, user, { date: "2027-01-05", premium: true });
  assert.equal(result.poster.option, 2);
  assert.equal(result.poster.premium, true);
  await settle();
  result = await posterAi.day(pool, "2027-01-05");
  assert.equal(result.slots[0].current.premium, true);
  assert.equal(result.slots[0].current.status, "ready");
  assert.deepEqual(asked, [[1, false], [2, false], [2, true]]);
});

test("a failed design says why, without the technical details", async (t) => {
  posterAi._setDesign(async () => {
    const error = new Error("401 invalid x-api-key");
    error.status = 401;
    throw error;
  });
  t.after(() => posterAi._setDesign(null));
  const pool = posterPool();
  await posterAi.refresh(pool, { id: "u1", role: "principal" }, { date: "2027-03-01" });
  await settle();
  const day = await posterAi.day(pool, "2027-03-01");
  assert.equal(day.slots[0].current.status, "failed");
  assert.match(day.slots[0].current.error, /ANTHROPIC_API_KEY/);
  assert.doesNotMatch(day.slots[0].current.error, /x-api-key/);
});

test("without an API key, Refresh explains how to set it up", async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    await assert.rejects(posterAi.refresh(posterPool(), { id: "u1", role: "principal" }, {}), /not set up yet/);
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
});

test("staff use Marketing only when the principal allows it", async () => {
  const pool = (allowed) => ({ query: async () => [[{ marketing_access: allowed ? 1 : 0 }]] });
  assert.equal(await marketing.hasAccess(pool(false), { id: "p", role: "principal" }), true);
  assert.equal(await marketing.hasAccess(pool(true), { id: "t", role: "teacher" }), true);
  assert.equal(await marketing.hasAccess(pool(false), { id: "t", role: "teacher" }), false);
  assert.equal(await marketing.hasAccess(pool(true), { id: "x", role: "parent" }), false);
});

test("template posters are drawn on the server", async () => {
  const { renderCampaign } = require("../poster-render");
  const { forApp } = require("../marketing-templates");
  const admissions = forApp().find((template) => template.key === "admissions");
  const jpeg = await renderCampaign({ id: "c", ...admissions.text.en, language: "en", theme: "sky", showQr: true, qr: marketing.qrFor("https://x/go/ABCD23") }, null);
  const meta = await require("sharp")(jpeg).metadata();
  assert.equal(meta.width, 1080);
  assert.equal(meta.height, 1350);
});
