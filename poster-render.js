// Draws a campaign's poster on the server (1080 x 1350 JPEG), for campaigns
// made or edited in the app: the website's Marketing Studio draws its own in
// the browser. Same parts as the website's poster: the logo header, the
// photo, headline, tagline, points, and a footer with the call to action,
// phone, address and QR code.
require("./poster-fonts");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { THEMES, CONTACT_LABEL, SCAN_LABEL } = require("./marketing-templates");

const W = 1080;
const H = 1350;
const M = 60;
const PHONE = "97629 53034";
const ADDRESS = "Handewadi Road, Satavnagar, Pune";
const LOGO_FILE = path.join(__dirname, "assets", "vellora-elephant-logo.png");

const escapeXml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const DEVANAGARI = /[ऀ-ॿ]/;
const fontFor = (value, display) => {
  if (DEVANAGARI.test(value)) return { family: "Noto Sans Devanagari", factor: 0.6 };
  return display ? { family: "Fredoka", factor: 0.56 } : { family: "Noto Sans", factor: 0.57 };
};

// Splits text into lines that fit `width` at `size` (estimated widths).
function wrap(value, size, width, factor) {
  const perLine = Math.max(4, Math.floor(width / (size * factor)));
  const lines = [];
  for (const paragraph of String(value || "").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if ([...next].length > perLine && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

// The largest size from `sizes` at which the text fits in `maxLines`.
function fit(value, sizes, width, maxLines, display) {
  const { family, factor } = fontFor(value, display);
  for (const size of sizes) {
    const lines = wrap(value, size, width, factor);
    if (lines.length <= maxLines) return { family, size, lines };
  }
  const size = sizes[sizes.length - 1];
  return { family, size, lines: wrap(value, size, width, factor).slice(0, maxLines) };
}

const textBlock = ({ family, size, lines }, top, color, weight, lineHeight = 1.18) => {
  const tspans = lines.map((line, index) =>
    `<tspan x="${W / 2}" y="${Math.round(top + size + index * size * lineHeight)}">${escapeXml(line)}</tspan>`).join("");
  return {
    svg: `<text font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${color}" text-anchor="middle">${tspans}</text>`,
    height: Math.round(size * 0.25 + lines.length * size * lineHeight),
  };
};

// A little seeded randomness so each poster's dots stay where they were.
function seeded(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function decorations(theme, seed) {
  const random = seeded(seed);
  const colors = [theme.accent, theme.accent2, "#22C55E", "#EC4899", "#38BDF8", "#FACC15"];
  const shapes = [];
  for (let i = 0; i < 26; i += 1) {
    const x = Math.round(random() * W);
    const y = Math.round(random() * H);
    if (x > 140 && x < W - 140 && y > 190 && y < H - 300) continue;
    const r = Math.round(6 + random() * 16);
    const color = colors[Math.floor(random() * colors.length)];
    shapes.push(random() < 0.5
      ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="0.55"/>`
      : `<rect x="${x}" y="${y}" width="${r * 1.6}" height="${r * 0.8}" rx="${r * 0.3}" fill="${color}" opacity="0.5" transform="rotate(${Math.round(random() * 180)} ${x} ${y})"/>`);
  }
  return shapes.join("");
}

function qrSvg(qr, x, y, size) {
  if (!qr?.rows?.length) return "";
  const cell = size / (qr.size + 2);
  const cells = [];
  qr.rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] === "1") cells.push(`<rect x="${(x + (c + 1) * cell).toFixed(2)}" y="${(y + (r + 1) * cell).toFixed(2)}" width="${(cell + 0.3).toFixed(2)}" height="${(cell + 0.3).toFixed(2)}"/>`);
    }
  });
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="14" fill="#ffffff"/><g fill="#111827">${cells.join("")}</g>`;
}

// campaign: the marketing view (headline, tagline, points, cta, language,
// theme, showQr, qr). photo: a Buffer or null. Returns the JPEG.
async function renderCampaign(campaign, photo) {
  const theme = THEMES[campaign.theme] || THEMES.sky;
  const language = ["en", "mr", "hi"].includes(campaign.language) ? campaign.language : "en";
  const width = W - 2 * M;
  const parts = [];
  const composites = [];

  parts.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${theme.background[0]}"/><stop offset="1" stop-color="${theme.background[1]}"/></linearGradient></defs>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#bg)"/>`);
  parts.push(decorations(theme, `${campaign.id || ""}${campaign.headline || ""}`));

  // Header: logo and school name on a white pill.
  parts.push(`<rect x="${M}" y="44" width="620" height="124" rx="62" fill="#ffffff" opacity="0.94"/>`);
  parts.push(`<text x="${M + 140}" y="98" font-family="Fredoka" font-weight="600" font-size="44" fill="#0B3B6F">Vellora</text>`);
  parts.push(`<text x="${M + 140}" y="140" font-family="Noto Sans" font-weight="600" font-size="25" fill="#33507A">English Medium Preschool</text>`);
  const logo = await sharp(LOGO_FILE).resize(104, 104, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  composites.push({ input: logo, left: M + 20, top: 54 });

  const compactFooter = !campaign.cta && !(campaign.showQr && campaign.qr);
  const footerHeight = compactFooter ? 140 : 210;
  const footerTop = H - 40 - footerHeight;
  let y = 200;

  const points = (campaign.points || []).filter(Boolean).slice(0, 4);
  if (photo) {
    const photoHeight = points.length >= 3 ? 270 : points.length ? 340 : 430;
    // Cover the box, keeping the upper part of the photo (faces), like the website.
    const upright = await sharp(photo).rotate().toBuffer({ resolveWithObject: true });
    const scale = Math.max(width / upright.info.width, photoHeight / upright.info.height);
    const scaledWidth = Math.max(width, Math.round(upright.info.width * scale));
    const scaledHeight = Math.max(photoHeight, Math.round(upright.info.height * scale));
    const image = await sharp(upright.data)
      .resize(scaledWidth, scaledHeight)
      .extract({ left: Math.floor((scaledWidth - width) / 2), top: Math.floor((scaledHeight - photoHeight) * 0.25), width, height: photoHeight })
      .png()
      .toBuffer();
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${photoHeight}"><rect width="${width}" height="${photoHeight}" rx="36" fill="#fff"/></svg>`);
    const rounded = await sharp(image).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
    composites.push({ input: rounded, left: M, top: y });
    y += photoHeight + 30;
  } else {
    y += 40;
  }

  const room = footerTop - y - 20;
  const headline = fit(campaign.headline, photo ? (points.length >= 3 ? [84, 74, 64] : [96, 84, 74, 64]) : [124, 110, 96, 84, 72], width, photo ? 2 : 3, true);
  const head = textBlock(headline, y, theme.ink, 600, 1.12);
  parts.push(head.svg);
  y += head.height + 14;

  if (campaign.tagline) {
    const tagline = fit(campaign.tagline, [44, 40, 36, 32], width, 2, false);
    const block = textBlock(tagline, y, theme.sub, 600, 1.25);
    parts.push(block.svg);
    y += block.height + 20;
  }

  if (points.length && room > 0) {
    const size = points.length > 3 ? 32 : 36;
    const chipHeight = size + 30;
    for (const point of points) {
      if (y + chipHeight > footerTop - 16) break;
      const { family, factor } = fontFor(point, false);
      const chipWidth = Math.min(width, Math.round([...point].length * size * factor + 70));
      parts.push(`<rect x="${(W - chipWidth) / 2}" y="${y}" width="${chipWidth}" height="${chipHeight}" rx="${chipHeight / 2}" fill="${theme.dark ? "rgba(255,255,255,0.14)" : "#ffffff"}" opacity="${theme.dark ? 1 : 0.9}"/>`);
      parts.push(`<text x="${W / 2}" y="${y + chipHeight / 2 + size * 0.36}" font-family="${family}" font-weight="600" font-size="${size}" fill="${theme.ink}" text-anchor="middle">${escapeXml(point)}</text>`);
      y += chipHeight + 14;
    }
  }

  // Footer card.
  const showQr = campaign.showQr && campaign.qr;
  const qrSize = 170;
  parts.push(`<rect x="${M}" y="${footerTop}" width="${width}" height="${footerHeight}" rx="34" fill="#ffffff"/>`);
  const textLeft = M + 36;
  const textWidth = width - 72 - (showQr ? qrSize + 24 : 0);
  let footerY = footerTop + 34;
  if (campaign.cta) {
    const { family, factor } = fontFor(campaign.cta, false);
    const size = 34;
    const buttonWidth = Math.min(textWidth, Math.round([...campaign.cta].length * size * factor + 64));
    parts.push(`<rect x="${textLeft}" y="${footerY}" width="${buttonWidth}" height="64" rx="32" fill="${theme.accent}"/>`);
    parts.push(`<text x="${textLeft + buttonWidth / 2}" y="${footerY + 44}" font-family="${family}" font-weight="700" font-size="${size}" fill="#ffffff" text-anchor="middle">${escapeXml(campaign.cta)}</text>`);
    footerY += 84;
  } else {
    footerY -= 4;
  }
  const contact = CONTACT_LABEL[language];
  parts.push(`<text x="${textLeft}" y="${footerY + 30}" font-family="${fontFor(contact, false).family}" font-weight="700" font-size="34" fill="#0B3B6F">${escapeXml(`${contact}: ${PHONE}`)}</text>`);
  parts.push(`<text x="${textLeft}" y="${footerY + 72}" font-family="Noto Sans" font-weight="600" font-size="26" fill="#475569">${escapeXml(ADDRESS)}</text>`);
  if (showQr) {
    const qrX = W - M - 20 - qrSize;
    const qrY = footerTop + 8;
    parts.push(qrSvg(campaign.qr, qrX, qrY, qrSize));
    const scan = SCAN_LABEL[language];
    parts.push(`<text x="${qrX + qrSize / 2}" y="${footerTop + 200}" font-family="${fontFor(scan, false).family}" font-weight="600" font-size="20" fill="#475569" text-anchor="middle">${escapeXml(scan)}</text>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
  return sharp(Buffer.from(svg))
    .composite(composites)
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

// The photo file of a campaign's photo id (website photo or library photo).
async function photoBuffer(campaign, photoFile) {
  if (!campaign.photo) return null;
  try {
    if (campaign.photo.startsWith("site:")) {
      const url = String(campaign.photoUrl || "").replace(/^\//, "");
      return await fs.promises.readFile(path.join(__dirname, url));
    }
    return await photoFile(campaign.photo);
  } catch {
    return null;
  }
}

module.exports = { renderCampaign, photoBuffer, wrap, fit, escapeXml };
