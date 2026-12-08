const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const test = require("node:test");
const sharp = require("sharp");
const { campaignForDate, createPoster } = require("../marketing-agent");

test("daily campaign selection is stable and has publishable text", () => {
  const date = new Date("2026-11-12T09:00:00+05:30");
  const first = campaignForDate(date);
  const second = campaignForDate(date);

  assert.deepEqual(first, second);
  assert.match(first.campaign.caption, /97629 53034/);
  assert.match(first.palette.background, /^#[0-9a-f]{6}$/i);
});

test("poster renderer creates an Instagram portrait JPEG", async () => {
  const id = "a".repeat(48);
  const posterPath = path.join(__dirname, "..", "marketing-data", "media", `${id}.jpg`);

  try {
    const poster = await createPoster(new Date("2026-11-12T09:00:00+05:30"), id);
    const metadata = await sharp(poster.outputPath).metadata();

    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.width, 1080);
    assert.equal(metadata.height, 1350);
    assert.match(poster.caption, /Vellora/);
  } finally {
    await fs.rm(posterPath, { force: true });
    await fs.rmdir(path.dirname(posterPath)).catch(() => {});
  }
});
