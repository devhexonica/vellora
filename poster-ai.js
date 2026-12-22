// The daily AI poster in Marketing. The poster planner (data/poster-planner
// .json.gz, made from the planner workbook) has 10 poster ideas for every day
// of the year. Each morning the server asks Claude to design the day's first
// idea as a finished poster (an SVG drawing, which we turn into a JPEG and put
// the school logo on). Refresh designs the day's next idea; every design made
// for a day stays, so the office can go back to an earlier one.
//
// Needs ANTHROPIC_API_KEY in .env. Daily posters and Refresh use
// POSTER_AI_MODEL (default Claude Haiku 5.5, about US$0.01 a poster);
// "Premium design" uses POSTER_AI_PREMIUM_MODEL (default Claude Opus 5.5,
// about US$0.30). POSTER_AI_EFFORT and POSTER_AI_PREMIUM_EFFORT are optional.
// Without a key the tab says the designer is not set up.
require("./poster-fonts");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const sharp = require("sharp");
const { ValidationError } = require("./students");

const TIME_ZONE = "Asia/Kolkata";
const JOB = "ai-poster";
const FROM_HOUR = 6;
const UNTIL_HOUR = 22;
const WIDTH = 1080;
const HEIGHT = 1350;
const STALE_MS = 15 * 60_000;
const SLOTS = ["main", "extra"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOGO_FILE = path.join(__dirname, "assets", "vellora-elephant-logo.png");
const PLANNER_FILE = path.join(__dirname, "data", "poster-planner.json.gz");

// Where the school's details in the planner still say "[CITY]" and so on.
const SCHOOL_DEFAULTS = {
  "School name": "Vellora English Medium Preschool",
  City: "Pune",
  "Phone / WhatsApp": "9762953034",
  "Classes offered": "Daycare, Playgroup, Nursery, Junior KG and Senior KG",
  "School colours": "navy blue and golden yellow",
};

class NotFoundError extends Error {}

// Daily posters and Refresh use the low-cost model; "Premium design" uses
// the best one for special days.
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const model = (premium = false) => (premium
  ? process.env.POSTER_AI_PREMIUM_MODEL || "claude-opus-5-5"
  : process.env.POSTER_AI_MODEL || "claude-haiku-5-5");
const effort = (premium = false) => {
  const value = premium ? process.env.POSTER_AI_PREMIUM_EFFORT : process.env.POSTER_AI_EFFORT;
  return EFFORTS.includes(value) ? value : "medium";
};
// Models that can hand a declined request to another model on the server.
const hasFallback = (name) => /^claude-(opus-5|fable-5|mythos-5|sonnet-5-5)/.test(name);
// designOverride: tests design posters without calling Claude.
let designOverride = null;
const configured = () => Boolean(designOverride || process.env.ANTHROPIC_API_KEY);
const uploadsRoot = () => path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, "uploads"));
const imagePath = (id) => path.join(uploadsRoot(), "marketing", "daily", `${id}.jpg`);

// { date: "2026-12-22", hour: 9 } in India time.
function indiaClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

// ---------------------------------------------------------------------------
// The planner.

let plannerCache = null;
function planner() {
  if (plannerCache) return plannerCache;
  let data = { settings: {}, items: [] };
  try {
    data = JSON.parse(zlib.gunzipSync(fs.readFileSync(PLANNER_FILE)).toString("utf8"));
  } catch (error) {
    console.error("Poster planner could not be read:", error.message);
  }
  const settings = { ...SCHOOL_DEFAULTS };
  for (const [key, value] of Object.entries(data.settings || {})) {
    if (value && !/^\[.*\]$/.test(String(value).trim())) settings[key] = String(value).trim();
  }
  const byDate = new Map();
  const byDay = new Map();
  for (const item of data.items || []) {
    const slot = item.extra ? "extra" : "main";
    const key = `${item.date}|${slot}`;
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(item);
    const dayKey = `${item.date.slice(5)}|${slot}`;
    if (!byDay.has(dayKey) || byDay.get(dayKey)[0].date === item.date) {
      if (!byDay.has(dayKey)) byDay.set(dayKey, []);
      byDay.get(dayKey).push(item);
    }
  }
  for (const list of [...byDate.values(), ...byDay.values()]) list.sort((a, b) => a.option - b.option);
  plannerCache = { settings, byDate, byDay };
  return plannerCache;
}

// The day's poster ideas for a slot: that date in the planner, or else the
// same day and month (the planner is for one year).
function ideasFor(date, slot) {
  const { byDate, byDay } = planner();
  const exact = byDate.get(`${date}|${slot}`);
  if (exact) return exact;
  const monthDay = date.slice(5) === "02-29" ? "02-28" : date.slice(5);
  return byDay.get(`${monthDay}|${slot}`) || [];
}

const fillSchool = (value) => {
  const { settings } = planner();
  return String(value || "")
    .replace(/\[CITY\]/g, settings.City)
    .replace(/\[CLASSES[^\]]*\]/g, settings["Classes offered"])
    .replace(/\[SCHOOL[^\]]*\]/g, settings["School name"])
    .replace(/\[PHONE[^\]]*\]/g, settings["Phone / WhatsApp"]);
};

function ideaFor(date, slot, option) {
  const ideas = ideasFor(date, slot);
  return ideas.find((idea) => idea.option === option) || null;
}

// ---------------------------------------------------------------------------
// Asking Claude for the design.

const SYSTEM_PROMPT = `You are the poster designer for an Indian preschool. You design one finished social-media poster at a time and reply with the poster as a single SVG document, nothing else: no explanation and no code fence. The SVG is turned into a JPEG by librsvg, so:

- Root element: <svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">. Fill the whole canvas, edge to edge.
- Use only these fonts, by these exact family names: "Fredoka" (weight 600, rounded and friendly, for headlines in English), "Noto Sans" (weights 400, 600, 700, for other English text) and "Noto Sans Devanagari" (weights 600 and 700, for any Marathi or Hindi text). No other fonts.
- SVG does not wrap text. Break every text into lines yourself with <tspan x=".." dy=".."> and keep every line inside the canvas with at least 60 px to spare on each side. As a guide, a line of Fredoka is about 0.55 times the font size per character, Noto Sans about 0.56, and Devanagari about 0.62. Headlines should be large (about 80 to 120 px) and easy to read from a phone screen.
- Draw everything with vector shapes: paths, circles, rects, polygons, gradients and simple patterns. No <image>, no external links or files, no scripts, no <foreignObject>, no CSS @import or url() other than url(#id) for your own gradients, patterns, clip paths and filters.
- Translate each requested art style into a clean, well-made vector illustration with the same mood, colours and composition (for "photorealistic" or "3D", use soft gradients, light and shadow). Illustrations should be clear, charming and appropriate for families: friendly simple characters, no realistic faces, nothing scary, no religious mistakes.
- The school logo is added after you finish: draw a plain white circle centred at (110, 110) with radius 74, with nothing inside or on top of it, and keep the area just around it calm. Write the school name to the right of it, starting at x = 205, on one or two lines, vertically centred near y = 110.
- Put the phone number in a slim footer at the bottom.
- Spell every word correctly. Show each piece of text once. Strong contrast between text and background. Do not add any text, logos or watermarks other than what you are asked for.`;

function designRequest(idea) {
  const { settings } = planner();
  const devanagari = /marathi|hindi/i.test(idea.language);
  const lines = [
    `Design today's poster for ${settings["School name"]}, ${settings.City}.`,
    "",
    `Occasion or topic: ${idea.occasion}${idea.category ? ` (${idea.category})` : ""}`,
    idea.theme ? `This month's theme: ${idea.theme}` : null,
    `Main scene: ${idea.visual}`,
    `Art style and layout: ${idea.style}`,
    `Colours: ${settings["School colours"]} for the header, footer and accents; the scene keeps its natural colours.`,
    "",
    "Text on the poster, each shown once:",
    `- Headline (large, bold): "${idea.headline}"`,
    idea.small ? `- A smaller line near the headline: "${idea.small}"` : null,
    `- School name beside the logo circle: "${settings["School name"]}"`,
    `- Footer: "${settings["Phone / WhatsApp"]}"`,
    devanagari
      ? `- Write the headline and the smaller line in natural, correctly spelled ${idea.language} in Devanagari script (font "Noto Sans Devanagari"), keeping the same meaning. The school name and phone stay in English.`
      : null,
    "",
    "Reply with the SVG only.",
  ];
  return lines.filter((line) => line !== null).join("\n");
}

let clientInstance = null;
function client() {
  if (!clientInstance) {
    const Anthropic = require("@anthropic-ai/sdk");
    clientInstance = new Anthropic();
  }
  return clientInstance;
}

class DesignError extends Error {}

// Asks Claude for the poster; returns { svg, usage, model }.
function buildRequest(idea, premium = false) {
  const name = model(premium);
  const request = {
    model: name,
    max_tokens: 64000,
    output_config: { effort: effort(premium) },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: designRequest(idea) }],
  };
  if (hasFallback(name)) {
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }
  return request;
}

async function askClaude(idea, { premium = false } = {}) {
  const request = buildRequest(idea, premium);
  const name = request.model;
  const message = await client().beta.messages.stream(request).finalMessage();
  if (message.stop_reason === "refusal") throw new DesignError("Claude declined to design this one. Press Refresh for the next idea.");
  if (message.stop_reason === "max_tokens") throw new DesignError("The design was too large and was cut off. Press Try again.");
  const text = message.content.filter((block) => block.type === "text").map((block) => block.text).join("");
  return { svg: cleanSvg(text), usage: message.usage, model: message.model || name };
}

// The SVG from Claude, made safe to draw: only the <svg> element, no
// pictures, scripts or links to anything outside the drawing.
function cleanSvg(text) {
  const start = text.indexOf("<svg");
  const end = text.lastIndexOf("</svg>");
  if (start < 0 || end < start) throw new DesignError("The design came back without a poster. Press Try again.");
  let svg = text.slice(start, end + "</svg>".length);
  if (/<!ENTITY|<!DOCTYPE|<\?xml-stylesheet|<script|<foreignObject|@import|javascript:/i.test(svg)) {
    svg = svg
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
      .replace(/@import[^;]*;?/gi, "");
    if (/<!ENTITY|<!DOCTYPE|<\?xml-stylesheet|<script|<foreignObject|javascript:/i.test(svg)) {
      throw new DesignError("The design could not be used. Press Try again.");
    }
  }
  svg = svg
    .replace(/<image\b[\s\S]*?(?:\/>|<\/image>)/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, (match, value) => (/^["']#/.test(value) ? match : ""))
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, "none");
  return svg;
}

// The SVG as the finished JPEG, with the school logo in its circle.
async function render(svg) {
  let base;
  try {
    base = await sharp(Buffer.from(svg), { limitInputPixels: 40_000_000 })
      .resize(WIDTH, HEIGHT, { fit: "fill" })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
  } catch {
    throw new DesignError("The design could not be drawn. Press Try again.");
  }
  const logo = await sharp(LOGO_FILE).resize(118, 118, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  const badge = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="152" height="152"><circle cx="76" cy="76" r="74" fill="#ffffff"/></svg>`);
  return sharp(base)
    .composite([
      { input: badge, left: 34, top: 34 },
      { input: logo, left: 51, top: 51 },
    ])
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

// ---------------------------------------------------------------------------
// Designs in the database.

async function writeFile(file, data) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporary, data);
  await fs.promises.rename(temporary, file);
}

const asDate = (value) => {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
};

const isStale = (row, now = Date.now()) => row.status === "working" && now - new Date(row.updated_at).getTime() > STALE_MS;

function view(row) {
  const status = isStale(row) ? "failed" : row.status;
  return {
    id: row.id,
    date: asDate(row.poster_date),
    slot: row.slot,
    option: row.option_no,
    premium: Boolean(row.premium),
    status,
    headline: row.headline,
    occasion: row.occasion,
    caption: row.caption || "",
    error: status === "failed" ? row.error || "The design stopped. Press Try again." : null,
    imageUrl: status === "ready" ? `/api/marketing/ai/${row.id}/image?v=${new Date(row.updated_at).getTime()}` : null,
    pickedAt: row.picked_at,
    updatedAt: row.updated_at,
  };
}

const running = new Set();

// Starts designing an idea in the background and returns its row at once;
// the page asks again until it is ready.
async function start(pool, { date, slot, option, premium = false, userId = null }) {
  const idea = ideaFor(date, slot, option);
  if (!idea) throw new ValidationError("The poster planner has no idea for that day");
  const key = `${date}|${slot}|${option}`;
  if (running.has(key)) throw new ValidationError("That poster is already being designed");
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO marketing_ai_posters (id, poster_date, slot, option_no, premium, status, headline, occasion, caption, requested_by, picked_at)
     VALUES (?, ?, ?, ?, ?, 'working', ?, ?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE status = 'working', error = NULL, premium = VALUES(premium), headline = VALUES(headline),
       occasion = VALUES(occasion), caption = VALUES(caption), requested_by = VALUES(requested_by), picked_at = NOW(3), updated_at = NOW()`,
    [id, date, slot, option, Boolean(premium), idea.headline.slice(0, 240), idea.occasion.slice(0, 240), fillSchool(idea.caption), userId]
  );
  const [rows] = await pool.query("SELECT * FROM marketing_ai_posters WHERE poster_date = ? AND slot = ? AND option_no = ?", [date, slot, option]);
  const row = rows[0];
  running.add(key);
  design(pool, row, idea, designOverride || askClaude, { premium: Boolean(premium) }).finally(() => running.delete(key));
  return row;
}

async function design(pool, row, idea, ask = askClaude, options = {}) {
  try {
    const result = await ask(idea, options);
    const jpeg = await render(result.svg);
    await writeFile(imagePath(row.id), jpeg);
    await pool.query(
      "UPDATE marketing_ai_posters SET status = 'ready', error = NULL, model = ?, input_tokens = ?, output_tokens = ? WHERE id = ?",
      [String(result.model || "").slice(0, 60), result.usage?.input_tokens ?? null, result.usage?.output_tokens ?? null, row.id]
    );
  } catch (error) {
    const message = error instanceof DesignError ? error.message : explain(error);
    console.error(`AI poster ${asDate(row.poster_date)} ${row.slot} #${row.option_no} failed:`, error.message);
    await pool.query("UPDATE marketing_ai_posters SET status = 'failed', error = ? WHERE id = ?", [message.slice(0, 400), row.id])
      .catch(() => {});
  }
}

// A short reason for the office when the request to Claude fails.
function explain(error) {
  const status = Number(error?.status) || 0;
  if (status === 401 || status === 403) return "The AI key in the server settings is not accepted. Ask the website administrator to check ANTHROPIC_API_KEY.";
  if (status === 429) return "The AI service is busy or the account's limit was reached. Try again in a few minutes.";
  if (status === 400 && /credit|billing/i.test(String(error?.message))) return "The AI account has run out of credit. Ask the website administrator to add credit.";
  if (status >= 500) return "The AI service is having trouble. Try again in a few minutes.";
  if (!status) return "The server could not reach the AI service. Try again in a few minutes.";
  return "The poster could not be designed. Try again.";
}

async function currentFor(pool, date, slot) {
  const [rows] = await pool.query(
    "SELECT * FROM marketing_ai_posters WHERE poster_date = ? AND slot = ? ORDER BY picked_at DESC LIMIT 1",
    [date, slot]
  );
  return rows[0] || null;
}

const checkDate = (value, fallback) => {
  const date = value ? String(value) : fallback;
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new ValidationError("Choose a valid date");
  return date;
};
const checkSlot = (value) => (SLOTS.includes(value) ? value : "main");

// Everything the AI poster panel shows for a day.
async function day(pool, rawDate) {
  const today = indiaClock().date;
  const date = checkDate(rawDate, today);
  const [rows] = await pool.query(
    "SELECT * FROM marketing_ai_posters WHERE poster_date = ? ORDER BY slot, option_no",
    [date]
  );
  const slots = [];
  for (const slot of SLOTS) {
    const ideas = ideasFor(date, slot);
    if (!ideas.length) continue;
    const designs = rows.filter((row) => row.slot === slot);
    const current = designs.slice().sort((a, b) => new Date(b.picked_at) - new Date(a.picked_at))[0] || null;
    slots.push({
      slot,
      occasion: ideas[0].occasion,
      category: ideas[0].category,
      theme: ideas[0].theme,
      ideas: ideas.map((idea) => ({ option: idea.option, headline: idea.headline, style: idea.style, language: idea.language })),
      current: current ? view(current) : null,
      designs: designs.map(view),
    });
  }
  const [recent] = await pool.query(
    `SELECT p.* FROM marketing_ai_posters p
     JOIN (SELECT poster_date, slot, MAX(picked_at) AS picked FROM marketing_ai_posters
           WHERE status = 'ready' AND poster_date < ? AND poster_date >= DATE_SUB(?, INTERVAL 21 DAY) GROUP BY poster_date, slot) last
       ON last.poster_date = p.poster_date AND last.slot = p.slot AND last.picked = p.picked_at
     ORDER BY p.poster_date DESC, p.slot`,
    [today, today]
  );
  return {
    date,
    today,
    configured: configured(),
    slots,
    recent: recent.filter((row) => row.status === "ready").map(view),
  };
}

// Refresh: design the slot's next idea (after the one on show), or a given one.
// With premium, the idea on show (or the given one) is designed again by the
// best model.
async function refresh(pool, user, body) {
  if (!configured()) throw new ValidationError("The AI poster designer is not set up yet. Ask the website administrator to add ANTHROPIC_API_KEY to the server settings.");
  const date = checkDate(body?.date, indiaClock().date);
  const slot = checkSlot(body?.slot);
  const premium = body?.premium === true;
  const ideas = ideasFor(date, slot);
  if (!ideas.length) throw new ValidationError("The poster planner has no poster for that day");
  let option = Number(body?.option);
  if (!ideas.some((idea) => idea.option === option)) {
    const current = await currentFor(pool, date, slot);
    const index = current ? ideas.findIndex((idea) => idea.option === current.option_no) : -1;
    option = premium && index >= 0 ? current.option_no : ideas[(index + 1) % ideas.length].option;
  }
  const row = await start(pool, { date, slot, option, premium, userId: user?.id || null });
  return { poster: view(row), ...(await day(pool, date)) };
}

// Show an earlier design of the day again.
async function pick(pool, id) {
  if (!UUID.test(String(id))) throw new NotFoundError("Poster not found");
  const [result] = await pool.query("UPDATE marketing_ai_posters SET picked_at = NOW(3) WHERE id = ?", [String(id)]);
  if (!result.affectedRows) throw new NotFoundError("Poster not found");
  const [rows] = await pool.query("SELECT poster_date FROM marketing_ai_posters WHERE id = ?", [String(id)]);
  return day(pool, asDate(rows[0].poster_date));
}

async function image(pool, id) {
  if (!UUID.test(String(id))) throw new NotFoundError("Poster not found");
  const [rows] = await pool.query("SELECT id, poster_date, slot, option_no, status FROM marketing_ai_posters WHERE id = ? LIMIT 1", [String(id)]);
  const row = rows[0];
  if (!row || row.status !== "ready") throw new NotFoundError("Poster not found");
  try {
    return {
      buffer: await fs.promises.readFile(imagePath(row.id)),
      fileName: `vellora-poster-${asDate(row.poster_date)}${row.slot === "extra" ? "-extra" : ""}-${row.option_no}.jpg`,
    };
  } catch {
    throw new NotFoundError("The poster file is missing. Press Refresh to design it again.");
  }
}

// ---------------------------------------------------------------------------
// Each morning: the day's first idea, for every slot the planner has.

async function tick(pool, now = new Date()) {
  if (!configured()) return null;
  const { date, hour } = indiaClock(now);
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return null;
  const [claim] = await pool.query("INSERT IGNORE INTO scheduled_runs (job, run_date) VALUES (?, ?)", [JOB, date]);
  if (claim.affectedRows !== 1) return null;
  const started = [];
  for (const slot of SLOTS) {
    const ideas = ideasFor(date, slot);
    if (!ideas.length || (await currentFor(pool, date, slot))) continue;
    await start(pool, { date, slot, option: ideas[0].option });
    started.push(slot);
  }
  console.log(`AI poster ${date}: designing ${started.join(", ") || "nothing new"}`);
  return started;
}

function startSchedule(getPool, { intervalMs = 60_000 } = {}) {
  const run = () => {
    const pool = getPool();
    if (pool) tick(pool).catch((error) => console.error("AI poster schedule failed:", error.message));
  };
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  setTimeout(run, 8_000).unref?.();
  return timer;
}

module.exports = {
  JOB,
  NotFoundError,
  DesignError,
  SYSTEM_PROMPT,
  indiaClock,
  planner,
  ideasFor,
  ideaFor,
  fillSchool,
  designRequest,
  buildRequest,
  cleanSvg,
  render,
  design,
  day,
  refresh,
  pick,
  image,
  tick,
  startSchedule,
  _setDesign: (fn) => { designOverride = fn; },
};
