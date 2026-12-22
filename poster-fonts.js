// Fonts for posters drawn on the server (SVG turned into JPEG with sharp):
// points fontconfig at assets/fonts, so "Fredoka", "Noto Sans" and
// "Noto Sans Devanagari" in an SVG use the same fonts as the website. Must
// run before sharp draws its first text; poster modules require it first.
// (On Linux, the server. On Windows, sharp uses the system fonts instead.)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const FONTS_DIR = path.join(__dirname, "assets", "fonts");
const FAMILIES = {
  display: "Fredoka",
  text: "Noto Sans",
  devanagari: "Noto Sans Devanagari",
};

function setup() {
  if (process.env.FONTCONFIG_FILE) return;
  try {
    const dir = path.join(os.tmpdir(), "vellora-fontconfig");
    fs.mkdirSync(path.join(dir, "cache"), { recursive: true });
    const file = path.join(dir, "fonts.conf");
    const slash = (value) => value.replace(/\\/g, "/");
    fs.writeFileSync(file, [
      '<?xml version="1.0"?>',
      '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">',
      "<fontconfig>",
      `  <dir>${slash(FONTS_DIR)}</dir>`,
      "  <dir>/usr/share/fonts</dir>",
      `  <cachedir>${slash(path.join(dir, "cache"))}</cachedir>`,
      "</fontconfig>",
      "",
    ].join("\n"));
    process.env.FONTCONFIG_FILE = file;
  } catch (error) {
    console.error("Poster fonts could not be set up:", error.message);
  }
}

setup();

module.exports = { FONTS_DIR, FAMILIES };
