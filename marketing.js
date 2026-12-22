// Marketing Studio: campaigns saved on the server (poster text, design and the
// rendered poster), the school's photo library for posters, and tracking:
// each campaign has a short code; www.../go/<code> (the poster's QR code)
// counts a visit and opens the website's enquiry form, and an enquiry sent
// from there is marked with the campaign. The office can also note the
// campaign of a walk-in or phone enquiry.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const qrcode = require("qrcode-generator");
const { ValidationError } = require("./students");
const templates = require("./marketing-templates");

const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const LANGUAGES = ["en", "mr", "hi"];
const THEMES = ["sky", "sunshine", "leaf", "berry", "festive", "night", "rose", "ocean"];
const MAX_POINTS = 4;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Codes avoid look-alike characters (0/O, 1/I/L) so they can be typed from paper.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = /^[A-Z2-9]{4,12}$/;

// Photos from the website that every poster can use.
const SITE_PHOTOS = [
  { id: "site:hero", title: "Colour blocks (website)", file: "assets/vellora-hero-learning.jpeg", width: 901, height: 1600 },
  { id: "site:playgroup", title: "Playgroup (website)", file: "assets/program-playgroup.jpg", width: 760, height: 526 },
  { id: "site:daycare", title: "Daycare (website)", file: "assets/program-daycare.jpg", width: 760, height: 525 },
];

class NotFoundError extends Error {}

// The principal and the office, and staff members the principal has allowed
// to use Marketing (users.marketing_access, e.g. the marketing teacher).
async function hasAccess(pool, user) {
  if (OFFICE_ROLES.includes(user?.role)) return true;
  if (!user?.id || user.role === "parent") return false;
  const [rows] = await pool.query("SELECT marketing_access FROM users WHERE id = ? AND is_active = TRUE LIMIT 1", [user.id]);
  return Boolean(rows[0]?.marketing_access);
}
async function assertOffice(pool, user) {
  if (!(await hasAccess(pool, user))) throw new ValidationError("Only the principal, the office and staff allowed by the principal can use Marketing");
}
const text = (value, max) => String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const oneLine = (value, max) => text(value, max * 2).replace(/\s+/g, " ").slice(0, max);
const uploadsRoot = () => path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, "uploads"));
const photoPath = (id) => path.join(uploadsRoot(), "marketing", "photos", `${id}.jpg`);
const posterPath = (id) => path.join(uploadsRoot(), "marketing", "posters", `${id}.jpg`);

const newCode = () => Array.from(crypto.randomBytes(6), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
const normalizeCode = (value) => {
  const code = String(value ?? "").trim().toUpperCase();
  return CODE.test(code) ? code : null;
};

// The campaign's tracking link, and its QR code as rows of 0/1.
const linkFor = (origin, code) => `${String(origin).replace(/\/+$/, "")}/go/${code}`;
function qrFor(link) {
  const qr = qrcode(0, "M");
  qr.addData(link);
  qr.make();
  const size = qr.getModuleCount();
  const rows = [];
  for (let row = 0; row < size; row += 1) {
    let line = "";
    for (let col = 0; col < size; col += 1) line += qr.isDark(row, col) ? "1" : "0";
    rows.push(line);
  }
  return { size, rows };
}

const photoUrl = (id) => {
  if (!id) return null;
  const site = SITE_PHOTOS.find((photo) => photo.id === id);
  return site ? `/${site.file}` : `/api/marketing/photos/${id}`;
};

const view = (row, origin) => {
  const link = linkFor(origin, row.code);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    template: row.template,
    language: row.language,
    theme: row.theme,
    headline: row.headline,
    tagline: row.tagline,
    points: String(row.points || "").split("\n").filter(Boolean),
    cta: row.cta,
    caption: row.caption || "",
    photo: row.photo || null,
    photoUrl: photoUrl(row.photo),
    showQr: Boolean(row.show_qr),
    archived: Boolean(row.archived),
    link,
    qr: qrFor(link),
    hasPoster: Boolean(row.poster_at),
    posterAt: row.poster_at || null,
    stats: {
      visits: Number(row.visits) || 0,
      enquiries: Number(row.enquiries) || 0,
      admitted: Number(row.admitted) || 0,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const STATS_SELECT = `SELECT c.*,
    (SELECT COUNT(*) FROM admission_enquiries e WHERE e.campaign_id = c.id) AS enquiries,
    (SELECT COUNT(*) FROM admission_enquiries e WHERE e.campaign_id = c.id AND e.status = 'admitted') AS admitted
  FROM marketing_campaigns c`;

async function getRow(pool, id) {
  if (!UUID.test(String(id))) throw new NotFoundError("Campaign not found");
  const [rows] = await pool.query(`${STATS_SELECT} WHERE c.id = ? LIMIT 1`, [String(id)]);
  if (!rows[0]) throw new NotFoundError("Campaign not found");
  return rows[0];
}

async function photoExists(pool, id) {
  if (SITE_PHOTOS.some((photo) => photo.id === id)) return true;
  if (!UUID.test(id)) return false;
  const [rows] = await pool.query("SELECT id FROM marketing_photos WHERE id = ? LIMIT 1", [id]);
  return rows.length > 0;
}

// The campaign fields from the editor, validated.
async function fields(pool, body) {
  const name = oneLine(body?.name, 140);
  if (!name) throw new ValidationError("Give the campaign a name");
  const headline = text(body?.headline, 160);
  if (!headline) throw new ValidationError("Write a headline for the poster");
  const language = LANGUAGES.includes(body?.language) ? body.language : "en";
  const theme = THEMES.includes(body?.theme) ? body.theme : "sky";
  const template = /^[a-z0-9-]{1,40}$/.test(String(body?.template ?? "")) ? body.template : "custom";
  const points = (Array.isArray(body?.points) ? body.points : [])
    .map((point) => oneLine(point, 80))
    .filter(Boolean);
  if (points.length > MAX_POINTS) throw new ValidationError(`A poster can show at most ${MAX_POINTS} points`);
  const photo = body?.photo ? String(body.photo) : null;
  if (photo && !(await photoExists(pool, photo))) throw new ValidationError("That photo is no longer in the library");
  return {
    name,
    template,
    language,
    theme,
    headline,
    tagline: text(body?.tagline, 240),
    points: points.join("\n") || null,
    cta: oneLine(body?.cta, 80),
    caption: text(body?.caption, 2200) || null,
    photo,
    show_qr: body?.showQr !== false,
  };
}

// Everything the Marketing tab shows: campaigns with their numbers, the photo
// library, and the enquiries that came from no campaign.
async function overview(pool, user, origin) {
  await assertOffice(pool, user);
  const [rows] = await pool.query(`${STATS_SELECT} ORDER BY c.archived, c.updated_at DESC`);
  const [photos] = await pool.query("SELECT id, title, width, height, created_at FROM marketing_photos ORDER BY created_at DESC");
  const [other] = await pool.query(
    "SELECT source, COUNT(*) AS n, SUM(status = 'admitted') AS admitted FROM admission_enquiries WHERE campaign_id IS NULL GROUP BY source"
  );
  const unknown = (source) => {
    const row = other.find((item) => item.source === source);
    return { enquiries: Number(row?.n) || 0, admitted: Number(row?.admitted) || 0 };
  };
  return {
    campaigns: rows.map((row) => view(row, origin)),
    photos: [
      ...photos.map((photo) => ({ id: photo.id, title: photo.title, width: photo.width, height: photo.height, url: photoUrl(photo.id), site: false })),
      ...SITE_PHOTOS.map((photo) => ({ id: photo.id, title: photo.title, width: photo.width, height: photo.height, url: photoUrl(photo.id), site: true })),
    ],
    noCampaign: { website: unknown("website"), office: unknown("office") },
    origin,
    templates: templates.forApp(),
    themes: Object.entries(templates.THEMES).map(([key, theme]) => ({ key, name: theme.name, colors: [theme.background[0], theme.accent, theme.ink] })),
  };
}

async function save(pool, user, body, origin) {
  await assertOffice(pool, user);
  const data = await fields(pool, body);
  if (body?.id) {
    const row = await getRow(pool, body.id);
    await pool.query(
      "UPDATE marketing_campaigns SET name = ?, template = ?, language = ?, theme = ?, headline = ?, tagline = ?, points = ?, cta = ?, caption = ?, photo = ?, show_qr = ?, updated_by = ? WHERE id = ?",
      [data.name, data.template, data.language, data.theme, data.headline, data.tagline, data.points, data.cta, data.caption, data.photo, data.show_qr, user.id, row.id]
    );
    return { campaign: view(await getRow(pool, row.id), origin) };
  }
  const id = crypto.randomUUID();
  for (let attempt = 0; ; attempt += 1) {
    try {
      await pool.query(
        "INSERT INTO marketing_campaigns (id, code, name, template, language, theme, headline, tagline, points, cta, caption, photo, show_qr, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, newCode(), data.name, data.template, data.language, data.theme, data.headline, data.tagline, data.points, data.cta, data.caption, data.photo, data.show_qr, user.id, user.id]
      );
      break;
    } catch (error) {
      if (error?.code !== "ER_DUP_ENTRY" || attempt >= 4) throw error;
    }
  }
  return { campaign: view(await getRow(pool, id), origin) };
}

async function setArchived(pool, user, id, archived, origin) {
  await assertOffice(pool, user);
  const row = await getRow(pool, id);
  await pool.query("UPDATE marketing_campaigns SET archived = ?, updated_by = ? WHERE id = ?", [Boolean(archived), user.id, row.id]);
  return { campaign: view(await getRow(pool, row.id), origin) };
}

// Deletes a campaign. Its enquiries stay, no longer marked with it.
async function remove(pool, user, id) {
  await assertOffice(pool, user);
  const row = await getRow(pool, id);
  await pool.query("DELETE FROM marketing_campaigns WHERE id = ?", [row.id]);
  await fs.promises.rm(posterPath(row.id), { force: true });
  return { deleted: true };
}

const decodeImage = (value) => {
  const base64 = String(value ?? "").replace(/^data:image\/[a-z+.-]+;base64,/i, "");
  if (!base64 || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new ValidationError("That is not a valid image");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > MAX_IMAGE_BYTES) throw new ValidationError("The image is larger than 12 MB");
  return buffer;
};

async function toJpeg(buffer, maxEdge, quality) {
  try {
    return await sharp(buffer, { limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ValidationError("The image could not be read. Use a JPG or PNG photo.");
  }
}

async function writeFile(file, data) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporary, data);
  await fs.promises.rename(temporary, file);
}

// Keeps the rendered Instagram-post poster, so the office app can share it.
async function savePoster(pool, user, id, body) {
  await assertOffice(pool, user);
  const row = await getRow(pool, id);
  const { data } = await toJpeg(decodeImage(body?.image), 1350, 88);
  await writeFile(posterPath(row.id), data);
  await pool.query("UPDATE marketing_campaigns SET poster_at = NOW() WHERE id = ?", [row.id]);
  return { saved: true };
}

// Draws the poster on the server (campaigns made or changed in the app).
async function renderPoster(pool, user, id, origin) {
  await assertOffice(pool, user);
  const campaign = view(await getRow(pool, id), origin);
  const { renderCampaign, photoBuffer } = require("./poster-render");
  const photo = await photoBuffer(campaign, async (photoId) => fs.promises.readFile(photoPath(photoId)));
  const jpeg = await renderCampaign(campaign, photo);
  await writeFile(posterPath(campaign.id), jpeg);
  await pool.query("UPDATE marketing_campaigns SET poster_at = NOW() WHERE id = ?", [campaign.id]);
  return { campaign: view(await getRow(pool, campaign.id), origin) };
}

async function posterFile(pool, user, id) {
  await assertOffice(pool, user);
  const row = await getRow(pool, id);
  try {
    return { buffer: await fs.promises.readFile(posterPath(row.id)), fileName: `vellora-${row.code}.jpg` };
  } catch {
    throw new NotFoundError("This campaign's poster has not been saved yet. Open it in Marketing Studio on the website and press Save.");
  }
}

async function addPhoto(pool, user, body) {
  await assertOffice(pool, user);
  const { data, info } = await toJpeg(decodeImage(body?.image), 2000, 85);
  const id = crypto.randomUUID();
  await writeFile(photoPath(id), data);
  await pool.query(
    "INSERT INTO marketing_photos (id, title, width, height, bytes, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)",
    [id, oneLine(body?.title, 140), info.width, info.height, data.length, user.id]
  );
  return { photo: { id, title: oneLine(body?.title, 140), width: info.width, height: info.height, url: photoUrl(id), site: false } };
}

async function photoFile(pool, user, id) {
  await assertOffice(pool, user);
  if (!UUID.test(String(id))) throw new NotFoundError("Photo not found");
  const [rows] = await pool.query("SELECT id FROM marketing_photos WHERE id = ? LIMIT 1", [String(id)]);
  if (!rows[0]) throw new NotFoundError("Photo not found");
  try {
    return await fs.promises.readFile(photoPath(rows[0].id));
  } catch {
    throw new NotFoundError("Photo file is missing");
  }
}

// Deletes a photo; campaigns that used it keep their text, without a photo.
async function removePhoto(pool, user, id) {
  await assertOffice(pool, user);
  if (!UUID.test(String(id))) throw new NotFoundError("Photo not found");
  const [result] = await pool.query("DELETE FROM marketing_photos WHERE id = ?", [String(id)]);
  if (!result.affectedRows) throw new NotFoundError("Photo not found");
  const [used] = await pool.query("UPDATE marketing_campaigns SET photo = NULL WHERE photo = ?", [String(id)]);
  await fs.promises.rm(photoPath(String(id)), { force: true });
  return { deleted: true, campaignsChanged: used.affectedRows || 0 };
}

// Link previews (WhatsApp, Facebook) and crawlers fetch links without a person.
const AUTOMATED = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|skype|discord|curl|wget|python|headless/i;
const recentVisits = new Map();
const VISIT_WINDOW_MS = 30 * 60_000;

// A visit to www.../go/<code>: counts it (once per address per half hour)
// and returns the code if the campaign exists.
async function visit(pool, rawCode, { address = "", userAgent = "" } = {}, now = Date.now()) {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const [rows] = await pool.query("SELECT id FROM marketing_campaigns WHERE code = ? LIMIT 1", [code]);
  if (!rows[0]) return null;
  const key = `${code}|${address}`;
  const automated = !userAgent || AUTOMATED.test(userAgent);
  if (!automated && !(recentVisits.get(key) > now - VISIT_WINDOW_MS)) {
    recentVisits.set(key, now);
    if (recentVisits.size > 5000) {
      for (const [entry, at] of recentVisits) if (at <= now - VISIT_WINDOW_MS) recentVisits.delete(entry);
    }
    await pool.query("UPDATE marketing_campaigns SET visits = visits + 1 WHERE id = ?", [rows[0].id]);
  }
  return code;
}

// The campaign id for a code (website enquiries), or null.
async function idForCode(pool, rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const [rows] = await pool.query("SELECT id FROM marketing_campaigns WHERE code = ? LIMIT 1", [code]);
  return rows[0]?.id || null;
}

// A campaign id chosen by the office, checked; "" or null means none.
async function checkedId(pool, value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!UUID.test(String(value))) throw new ValidationError("Choose a valid campaign");
  const [rows] = await pool.query("SELECT id FROM marketing_campaigns WHERE id = ? LIMIT 1", [String(value)]);
  if (!rows[0]) throw new ValidationError("That campaign no longer exists");
  return rows[0].id;
}

module.exports = {
  LANGUAGES,
  THEMES,
  SITE_PHOTOS,
  NotFoundError,
  hasAccess,
  assertOffice,
  linkFor,
  qrFor,
  normalizeCode,
  overview,
  save,
  setArchived,
  remove,
  savePoster,
  renderPoster,
  posterFile,
  addPhoto,
  photoFile,
  removePhoto,
  visit,
  idForCode,
  checkedId,
};
