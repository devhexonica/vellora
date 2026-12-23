// Prints, as JSON, the upgraded design details (poster-guide.js) for every
// idea in data/poster-planner.json.gz. Used by export-upgraded-planner.py to
// write them into the planner workbook as extra columns.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { enrich, marketingFor } = require("../poster-guide");

const file = path.join(__dirname, "..", "data", "poster-planner.json.gz");
const { items } = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8"));
const rows = items.map((item) => {
  const details = enrich(item);
  const marketing = marketingFor(item.date, item);
  return {
    admissionTag: marketing.tag,
    admissionYear: marketing.year,
    marketingLine: marketing.line,
    date: item.date,
    extra: item.extra,
    option: item.option,
    composition: details.composition,
    rendering: details.rendering,
    palette: details.palette,
    decorations: details.decorations,
    mood: details.mood,
    secondText: details.secondText,
  };
});
process.stdout.write(JSON.stringify(rows));
