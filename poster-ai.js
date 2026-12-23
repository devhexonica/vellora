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
const { enrich, marketingFor } = require("./poster-guide");

const TIME_ZONE = "Asia/Kolkata";
const JOB = "ai-poster";
const FROM_HOUR = 6;
const UNTIL_HOUR = 22;
// Instagram square post.
const WIDTH = 1080;
const HEIGHT = 1080;
const STALE_MS = 15 * 60_000;
const SLOTS = ["main", "extra"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// The full school logo (elephant and VELLORA lettering), put on every poster
// exactly as it is. Until assets/poster-logo.png is added (or POSTER_LOGO_FILE
// names another file), the elephant mascot is used and the school name is
// written in the footer.
const MASCOT_FILE = path.join(__dirname, "assets", "vellora-elephant-logo.png");
const fullLogoFile = () => {
  const file = process.env.POSTER_LOGO_FILE || path.join(__dirname, "assets", "poster-logo.png");
  return fs.existsSync(file) ? file : null;
};
// The logo sits on a white tile in the upper-right corner.
const LOGO_TILE = { size: 236, right: 40, top: 40, padding: 16 };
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

// The admissions year advertised on a poster, from the month's marketing plan
// (sessions start in April): January to November advertise this year's session
// (March 2027 → "2027–28", October 2027 mid-term → "2027–28"), December books
// next April's (December 2026 → "2027–28").
function admissionYear(date) {
  return marketingFor(date).year;
}

// The post text for WhatsApp and Instagram: the planner's caption (or, when
// the workbook was saved without calculated formulas, the same text built
// here), always carrying the month's admission tag, year and marketing line.
function captionFor(idea, date = idea.date) {
  const { settings } = planner();
  const marketing = marketingFor(date, idea);
  const pitch = `${marketing.tag} ${marketing.year}: ${marketing.line}`;
  let caption = fillSchool(idea.caption).trim();
  if (!caption) {
    caption = [
      idea.headline,
      idea.small,
      pitch,
      idea.extra ? "Warm wishes to every family." : "Visit us and see the school with your child.",
      `${settings["School name"]}, ${settings.City}`,
      `Classes: ${settings["Classes offered"]}`,
      `Call or WhatsApp: ${settings["Phone / WhatsApp"]}`,
    ].filter(Boolean).join("\n");
  } else if (!caption.toUpperCase().includes(marketing.tag)) {
    caption += `\n${pitch}`;
  }
  return caption;
}

function ideaFor(date, slot, option) {
  const ideas = ideasFor(date, slot);
  return ideas.find((idea) => idea.option === option) || null;
}

// ---------------------------------------------------------------------------
// Asking Claude for the design.

const SYSTEM_PROMPT = `You are an experienced social-media graphic designer making Instagram posts for an Indian preschool. You design one finished square poster at a time and reply with it as a single SVG document, nothing else: no explanation and no code fence. The SVG is turned into a JPEG by librsvg.

Canvas and drawing:
- Root element: <svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">. Fill the whole canvas with a beautiful background, edge to edge.
- Use only these fonts, by these exact family names: "Fredoka" (weight 600, rounded and bold, for English headings), "Noto Sans" (weights 400, 600, 700, for other English text) and "Noto Sans Devanagari" (weights 600 and 700, for any Marathi or Hindi text). No other fonts.
- SVG does not wrap text. Break every text into lines yourself with <tspan x=".." dy="..">. As a guide, a line of Fredoka is about 0.55 times the font size per character, Noto Sans about 0.56, and Devanagari about 0.62.
- Safe margins: every letter stays inside x 60 to 1020 and y 60 to 1020.
- Draw everything with vector shapes: paths, circles, rects, polygons, gradients, patterns and filters. No <image>, no external links or files, no scripts, no <foreignObject>, no CSS @import or url() other than url(#id) for your own gradients, patterns, clip paths and filters.

Every poster is first of all an admissions advertisement for the school; the day's occasion is the reason people stop and look. Show both: the occasion in the scene, the heading and the second text, and the admission tag, the year and the marketing line, exactly as given.

Layout, top to bottom:
1. The top band (y from 0 to 330) is kept free. After you finish, the server writes the admission tag and the year in its left part (x 60 to 770), in large navy-blue and golden letters with a white outline, and puts the school logo on a white tile in its upper-right corner (x 790 to 1080). Fill the whole band with a calm, light, plain part of the background (sky, soft gradient, gentle texture) so both stand out. Draw nothing else in it: no text, no plants, stalks, grass, flowers, birds, sun, characters, buildings or decorations, and nothing from the scene may reach up into it. Do not write the admission tag or the year yourself.
2. The middle and lower part (from y = 340) show the occasion, following the composition you are given: a rich, detailed, beautiful illustration of it, with professional lighting, depth, soft gradients, highlights and shadows, so it looks premium and almost real. Add tasteful decorative elements that suit the occasion (for example lights, flowers, stars, confetti, leaves, rangoli patterns).
3. The main heading in large, creative typography that suits the day (about 64 to 96 px), clearly readable over the scene, starting at y = 360 or lower.
4. The second text, smaller (about 30 to 40 px), on at most three lines, readable over the background; a quote goes in quotation marks.
5. The marketing line, just above the footer (about 30 to 36 px, bold, an inviting colour), on the background or on a soft translucent strip.
6. A slim footer line at the bottom with only the text you are given for it.
No text may overlap a drawing that makes it hard to read, and no drawing may cross a text: leave clear space around every text.

Quality:
- Bright, cheerful, child-friendly and premium, like a top advertising poster (on days whose mood is calm and dignified, stay respectful: soft light, muted colours, no party elements). Vibrant colours, strong contrast, excellent readability, a clear hierarchy (the heading first, then the second text, then the marketing line) and plenty of breathing space: do not overcrowd.
- Children and people, if any, are friendly illustrated characters, never scary; respect every religion and tradition accurately.
- Spell every word exactly as given. Show each piece of text once. Do not add any other text, logos, labels or watermarks.`;

function designRequest(idea, { date = idea.date, fullLogo = Boolean(fullLogoFile()) } = {}) {
  const { settings } = planner();
  const devanagari = /marathi|hindi/i.test(idea.language);
  const footer = fullLogo
    ? `Call / WhatsApp ${settings["Phone / WhatsApp"]}`
    : `${settings["School name"]}, ${settings.City} · ${settings["Phone / WhatsApp"]}`;
  const guide = enrich(idea);
  const marketing = marketingFor(date, idea);
  const lines = [
    `Design today's Instagram poster for ${settings["School name"]}, ${settings.City}.`,
    "",
    `Occasion: ${idea.occasion}${idea.category ? ` (${idea.category})` : ""}`,
    idea.theme ? `This month's theme: ${idea.theme}` : null,
    `Scene to illustrate: ${idea.visual}`,
    `Art style: ${guide.art}. Draw it as: ${guide.rendering}.`,
    `Composition (below the top band): ${guide.composition}.`,
    `Colours: ${guide.palette}; use the school's ${settings["School colours"]} in small accents where they suit.`,
    `Decorations: ${guide.decorations}.`,
    `Mood and lighting: ${guide.mood}.`,
    "If the scene says what not to show, follow it over the decorations.",
    guide.respectful
      ? "This is a day of remembrance: show the marketing line quietly, so the day itself comes first."
      : null,
    `The server writes "${marketing.tag}" and "${marketing.year}" in the top band.`,
    guide.respectful
      ? null
      : `Marketing this month: ${marketing.focus}. Where it fits the day naturally, let the scene or the second text support it (for example happy children learning at the school); never let it push the occasion aside.`,
    "",
    "Text for you to write, each shown once, exactly as written:",
    `- Main heading: "${idea.headline}"`,
    `- Second text (under the heading, smaller): write ${guide.secondText}.${idea.small ? ` Context: "${idea.small}".` : ""}`,
    `- Marketing line (above the footer): "${marketing.line}"`,
    `- Footer: "${footer}"`,
    devanagari
      ? `- Write the main heading and the second text in natural, correctly spelled ${idea.language} in Devanagari script (font "Noto Sans Devanagari"), keeping the meaning. The marketing line and the footer stay in English.`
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
function buildRequest(idea, premium = false, date = idea.date) {
  const name = model(premium);
  const request = {
    model: name,
    max_tokens: 64000,
    output_config: { effort: effort(premium) },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: designRequest(idea, { date }) }],
  };
  if (hasFallback(name)) {
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }
  return request;
}

async function askClaude(idea, { premium = false, date } = {}) {
  const request = buildRequest(idea, premium, date || idea.date);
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
  // The server writes the admission tag and year itself: drop any the design
  // wrote too (texts made only of those words), so they are shown once.
  svg = svg.replace(/<text\b[^>]*>([\s\S]*?)<\/text>/gi, (match, inner) => {
    const words = inner.replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").trim();
    return words && HEADER_WORDS.test(words) ? "" : match;
  });
  return svg;
}
const HEADER_WORDS = /^(?:\s*(?:MID-?\s*TERM|MID|TERM|ADMISSIONS?|OPEN|NOW|20\d\d\s*[–—-]\s*\d{2,4})\s*[!:·.,-]*)+$/i;

// The admission tag and the year, drawn by the server at the top left so they
// always fit before the logo tile and nothing covers them: navy and golden
// letters with a white outline and a soft shadow, readable on any background.
// A long tag goes on two lines. Calm colours and smaller letters on days of
// remembrance; a little smaller in months where the day leads.
const HEADER = { left: 60, top: 64, right: 760, bottom: 318 };
const textWidths = new Map();
async function textWidth(text, size) {
  const key = `${text}|${size}`;
  if (!textWidths.has(key)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(size * text.length * 0.9) + 40}" height="${Math.ceil(size * 1.6)}">` +
      `<text x="20" y="${Math.round(size * 1.2)}" font-family="Fredoka" font-weight="600" font-size="${size}" fill="#000">${escapeXml(text)}</text></svg>`;
    const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true });
    textWidths.set(key, info.width);
  }
  return textWidths.get(key);
}
const escapeXml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function headerLayer({ tag, year, hero = true, respectful = false }) {
  const room = HEADER.right - HEADER.left;
  const most = respectful ? 60 : hero ? 104 : 84;
  // One line if it fits at a good size, else the most balanced two lines.
  let lines = [tag];
  const words = tag.split(/\s+/);
  if (words.length > 1 && (await textWidth(tag, 100)) * 0.8 > room) {
    let best = null;
    for (let cut = 1; cut < words.length; cut += 1) {
      const pair = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
      const widest = Math.max(await textWidth(pair[0], 100), await textWidth(pair[1], 100));
      if (!best || widest < best.widest) best = { pair, widest };
    }
    lines = best.pair;
  }
  const widest = Math.max(...(await Promise.all(lines.map((line) => textWidth(line, 100)))));
  let size = Math.min(most, Math.floor((100 * room) / widest));
  let yearSize = Math.min(Math.round(size * (lines.length > 1 ? 1 : 1.15)), Math.floor((100 * room) / (await textWidth(year, 100))));
  // Keep everything inside the band: cap height ~0.72, line gap ~1.0.
  const height = () => size * 0.74 + (lines.length - 1) * size * 1.02 + yearSize * 1.04;
  const fit = (HEADER.bottom - HEADER.top) / height();
  if (fit < 1) { size = Math.floor(size * fit); yearSize = Math.floor(yearSize * fit); }
  const [tagFill, yearFill] = respectful ? ["#3a4766", "#6b778f"] : ["url(#tag)", "url(#year)"];
  let y = HEADER.top + size * 0.74;
  const texts = lines.map((line, index) => {
    const at = y + index * size * 1.02;
    return `<text x="${HEADER.left}" y="${Math.round(at)}" font-size="${size}" fill="${tagFill}" stroke-width="${Math.max(4, Math.round(size * 0.09))}">${escapeXml(line)}</text>`;
  });
  y += (lines.length - 1) * size * 1.02 + yearSize * 1.04;
  texts.push(`<text x="${HEADER.left}" y="${Math.round(y)}" font-size="${yearSize}" fill="${yearFill}" stroke-width="${Math.max(4, Math.round(yearSize * 0.09))}">${escapeXml(year)}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEADER.bottom + 30}">` +
    `<defs><linearGradient id="tag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3f9e"/><stop offset="1" stop-color="#16205c"/></linearGradient>` +
    `<linearGradient id="year" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffc928"/><stop offset="1" stop-color="#e8890c"/></linearGradient>` +
    `<filter id="shade" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#1e1b3a" flood-opacity="${respectful ? 0.15 : 0.3}"/></filter>` +
    `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="38"/></filter></defs>` +
    // A soft, edgeless light behind the letters (not a box), so anything the
    // design drew there fades back.
    `<ellipse cx="${HEADER.left + room * 0.46}" cy="${Math.round((HEADER.top + y) / 2)}" rx="${Math.round(room * 0.6)}" ry="${Math.round((y - HEADER.top) * 0.75)}" fill="#ffffff" opacity="0.62" filter="url(#glow)"/>` +
    `<g font-family="Fredoka" font-weight="600" stroke="#ffffff" stroke-linejoin="round" paint-order="stroke" filter="url(#shade)">${texts.join("")}</g></svg>`;
  return { input: await sharp(Buffer.from(svg)).png().toBuffer(), left: 0, top: 0 };
}

// The SVG as the finished JPEG, with the admission tag and year (header:
// { tag, year, hero, respectful }) and the school logo on top.
async function render(svg, header = null) {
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
  return sharp(base)
    .composite([...(header ? [await headerLayer(header)] : []), ...(await logoLayers())])
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

// The logo exactly as it is (only scaled, keeping its proportions), on a
// white tile with a soft shadow in the upper-right corner. Made once per
// logo file.
let logoCache = null;
async function logoLayers() {
  const file = fullLogoFile() || MASCOT_FILE;
  if (logoCache && logoCache.file === file) return logoCache.layers;
  const { size, right, top, padding } = LOGO_TILE;
  const inner = size - padding * 2;
  const logo = await sharp(file).resize(inner, inner, { fit: "inside" }).png().toBuffer();
  const { width: logoWidth, height: logoHeight } = await sharp(logo).metadata();
  const shade = 24;
  const tile = await sharp(Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size + shade * 2}" height="${size + shade * 2}">` +
      `<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="9" flood-color="#1e1b3a" flood-opacity="0.28"/></filter></defs>` +
      `<rect x="${shade}" y="${shade}" width="${size}" height="${size}" rx="40" fill="#ffffff" filter="url(#s)"/></svg>`
  )).png().toBuffer();
  const tileLeft = WIDTH - right - size;
  const layers = [
    { input: tile, left: tileLeft - shade, top: top - shade },
    { input: logo, left: tileLeft + Math.round((size - logoWidth) / 2), top: top + Math.round((size - logoHeight) / 2) },
  ];
  logoCache = { file, layers };
  return layers;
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
    [id, date, slot, option, Boolean(premium), idea.headline.slice(0, 240), idea.occasion.slice(0, 240), captionFor(idea, date), userId]
  );
  const [rows] = await pool.query("SELECT * FROM marketing_ai_posters WHERE poster_date = ? AND slot = ? AND option_no = ?", [date, slot, option]);
  const row = rows[0];
  running.add(key);
  design(pool, row, idea, designOverride || askClaude, { premium: Boolean(premium), date }).finally(() => running.delete(key));
  return row;
}

async function design(pool, row, idea, ask = askClaude, options = {}) {
  try {
    const result = await ask(idea, options);
    const marketing = marketingFor(options.date || idea.date, idea);
    const jpeg = await render(result.svg, { ...marketing, respectful: enrich(idea).respectful });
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
  captionFor,
  designRequest,
  admissionYear,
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
