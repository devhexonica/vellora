const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const outputDirectory = path.join(root, "assets", "video");
const workDirectory = path.join(outputDirectory, ".render-work");
const outputVideo = path.join(outputDirectory, "vellora-preschool-explainer.mp4");
const outputSubtitles = path.join(outputDirectory, "vellora-preschool-explainer.srt");
const fps = 15;
const width = 720;
const height = 1280;

const scenes = [
  {
    title: "Every little step starts somewhere",
    hindiTitle: "हर छोटी शुरुआत खास होती है",
    detail: "A happy beginning for your little learner",
    hindiDetail: "आपके नन्हे बच्चे के लिए एक प्यारी शुरुआत",
    narration: "Every little step starts somewhere. Welcome to Vellora English Medium Preschool.",
    colors: ["#fff1c8", "#e7f5ff", "#d9f3e8"],
    prop: "sun",
  },
  {
    title: "A happy place to learn and grow",
    hindiTitle: "सीखने और आगे बढ़ने की प्यारी जगह",
    detail: "Play, caring guidance and hands-on discovery",
    hindiDetail: "खेल, स्नेहभरा मार्गदर्शन और करके सीखना",
    narration: "Here, caring teachers, joyful play and Kreedo-powered hands-on activities invite children to explore, connect and grow.",
    colors: ["#fff0ee", "#fff4d8", "#e8f4ff"],
    prop: "blocks",
  },
  {
    title: "A program for every little stage",
    hindiTitle: "हर उम्र के लिए सीखने का सही पड़ाव",
    detail: "Daycare · Playgroup · Nursery · Junior KG · Senior KG",
    hindiDetail: "डेकेयर · प्लेग्रुप · नर्सरी · जूनियर केजी · सीनियर केजी",
    narration: "From daycare and playgroup to nursery, Junior KG and Senior KG, families can explore a program that fits their child's stage.",
    colors: ["#e8f5ed", "#fff3d4", "#efe8ff"],
    prop: "rainbow",
  },
  {
    title: "Care that helps little ones feel at home",
    hindiTitle: "अपनापन और देखभाल, हर दिन",
    detail: "Caring teachers · CCTV-secured campus",
    hindiDetail: "स्नेहभरे शिक्षक · सीसीटीवी से सुरक्षित परिसर",
    narration: "A welcoming environment and a CCTV-secured campus support a reassuring school day. Transport is available in selected nearby areas.",
    colors: ["#e8f2ff", "#e2f5e9", "#fff1d2"],
    prop: "home",
  },
  {
    title: "Come meet us and explore",
    hindiTitle: "आइए, मिलें और स्कूल देखें",
    detail: "Talk with our team about programs and your child's needs",
    hindiDetail: "कक्षाओं और बच्चे की ज़रूरतों पर हमारी टीम से बात करें",
    narration: "Visit us on Handewadi Road in Satavnagar, Pune. Meet our team and talk about the right program, current availability and fees.",
    colors: ["#fff1dc", "#e9f4ff", "#e4f6ed"],
    prop: "school",
  },
  {
    title: "A bright beginning can start today",
    hindiTitle: "एक नई शुरुआत आज से हो सकती है",
    detail: "Admissions open for 2027–28 · 97629 53034",
    hindiDetail: "2027–28 प्रवेश · 97629 53034 पर कॉल करें",
    narration: "Admissions are open for 2027–28. Call or WhatsApp Vellora at 97629 53034. We look forward to meeting your family.",
    colors: ["#fff0d0", "#e9f2ff", "#e4f6e8"],
    prop: "celebrate",
  },
];

const voiceover = scenes.map((scene) => scene.narration).join(" ");

const escapeXml = (text) => text.replace(/[<>&'"]/g, (character) => ({
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  "'": "&apos;",
  '"': "&quot;",
}[character]));

const wrap = (text, max) => {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > max && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const getDuration = (wave) => {
  if (wave.toString("ascii", 0, 4) !== "RIFF" || wave.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Windows speech synthesis did not create a valid WAV file.");
  }
  let byteRate = 0;
  for (let offset = 12; offset + 8 < wave.length;) {
    const chunkName = wave.toString("ascii", offset, offset + 4);
    const chunkLength = wave.readUInt32LE(offset + 4);
    if (chunkName === "fmt ") byteRate = wave.readUInt32LE(offset + 16);
    if (chunkName === "data") return chunkLength / byteRate;
    offset += 8 + chunkLength + (chunkLength % 2);
  }
  throw new Error("Could not read the generated narration duration.");
};

const timestamp = (seconds) => {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
};

const drawProp = (prop, time) => {
  const bob = Math.sin(time * Math.PI * 2) * 12;
  if (prop === "sun" || prop === "celebrate") {
    const stars = Array.from({ length: 10 }, (_, index) => {
      const x = 95 + ((index * 71) % 530);
      const y = 360 + ((index * 97) % 290);
      return `<path d="M${x} ${y - 12} l4 9 10 2 -8 6 2 10 -8 -6 -9 5 3 -9 -7 -8 10 0z" fill="${index % 2 ? "#f5b933" : "#ee7e75"}" opacity=".8"/>`;
    }).join("");
    return `<circle cx="360" cy="${500 + bob}" r="154" fill="#ffffff" opacity=".72"/><circle cx="360" cy="${500 + bob}" r="128" fill="#f3bf43"/><circle cx="360" cy="${500 + bob}" r="105" fill="#ffd972"/>${stars}`;
  }
  if (prop === "blocks") {
    return `<ellipse cx="360" cy="680" rx="260" ry="38" fill="#668477" opacity=".16"/>
      <rect x="134" y="${480 + bob}" width="130" height="200" rx="25" fill="#ee8277"/>
      <rect x="281" y="${395 - bob}" width="155" height="285" rx="29" fill="#f4c13e"/>
      <rect x="452" y="${520 + bob}" width="132" height="160" rx="25" fill="#9985d2"/>
      <circle cx="198" cy="${538 + bob}" r="18" fill="#ffe5dc"/>
      <path d="M328 ${491 - bob} l30 -52 30 52z" fill="#fff3cd"/>
      <path d="M479 ${578 + bob} h76" stroke="#ded5f7" stroke-width="15" stroke-linecap="round"/>`;
  }
  if (prop === "rainbow") {
    return `<path d="M154 666 A206 206 0 0 1 566 666" fill="none" stroke="#ed7c72" stroke-width="32" stroke-linecap="round"/>
      <path d="M192 666 A168 168 0 0 1 528 666" fill="none" stroke="#f4c13e" stroke-width="31" stroke-linecap="round"/>
      <path d="M232 666 A128 128 0 0 1 488 666" fill="none" stroke="#50a88d" stroke-width="31" stroke-linecap="round"/>
      <path d="M270 666 A90 90 0 0 1 450 666" fill="none" stroke="#9985d2" stroke-width="30" stroke-linecap="round"/>
      <ellipse cx="360" cy="676" rx="245" ry="30" fill="#ffffff" opacity=".65"/>`;
  }
  if (prop === "home" || prop === "school") {
    const wall = prop === "school" ? "#fff2cf" : "#e4f3ea";
    return `<ellipse cx="360" cy="690" rx="248" ry="34" fill="#668477" opacity=".15"/>
      <path d="M155 490 L360 ${350 + bob} L565 490 V680 H155Z" fill="${wall}" stroke="#ffffff" stroke-width="16" stroke-linejoin="round"/>
      <path d="M126 498 L360 ${316 + bob} L594 498 L562 526 L360 ${367 + bob} L158 526Z" fill="#ef8067"/>
      <rect x="324" y="547" width="72" height="133" rx="26" fill="#087f70"/>
      <rect x="202" y="524" width="70" height="68" rx="14" fill="#b9ddf1"/>
      <rect x="447" y="524" width="70" height="68" rx="14" fill="#b9ddf1"/>
      <circle cx="360" cy="444" r="44" fill="#f3bf43"/>
      <path d="M360 407 v74 M323 444 h74" stroke="#ffffff" stroke-width="8" opacity=".8"/>`;
  }
  return "";
};

const createFrameSvg = (scene, mascotData, time, sceneIndex, progress) => {
  const [start, end] = scene.colors;
  const title = wrap(scene.title, 28);
  const hindi = wrap(scene.hindiTitle, 30);
  const detail = wrap(scene.detail, 42);
  const hindiDetail = wrap(scene.hindiDetail, 38);
  const titleTop = 822;
  const hindiTop = titleTop + title.length * 50 + 16;
  const detailsTop = hindiTop + hindi.length * 36 + 13;
  const hindiDetailsTop = detailsTop + detail.length * 27 + 10;
  const titleSvg = title.map((line, index) =>
    `<text x="64" y="${titleTop + index * 50}" font-family="Arial, sans-serif" font-size="39" font-weight="800" fill="#17342d">${escapeXml(line)}</text>`).join("");
  const hindiSvg = hindi.map((line, index) =>
    `<text x="66" y="${hindiTop + index * 36}" font-size="26" font-weight="700" fill="#087f70" font-family="Nirmala UI, sans-serif">${escapeXml(line)}</text>`).join("");
  const detailsSvg = detail.map((line, index) =>
    `<text x="68" y="${detailsTop + index * 27}" font-family="Arial, sans-serif" font-size="20" fill="#52625c">${escapeXml(line)}</text>`).join("");
  const hindiDetailsSvg = hindiDetail.map((line, index) =>
    `<text x="68" y="${hindiDetailsTop + index * 27}" font-size="20" fill="#52625c" font-family="Nirmala UI, sans-serif">${escapeXml(line)}</text>`).join("");
  const mascotX = 246 + Math.sin(time * 1.4) * 12;
  const mascotY = 250 + Math.sin(time * 2.1) * 11;
  const rotation = Math.sin(time * 1.4) * 3;
  const badge = sceneIndex === 2 ? "DAYCARE · PLAYGROUP · NURSERY · JUNIOR KG · SENIOR KG" : "JOYFUL LEARNING · HANDS-ON DISCOVERY";
  const sceneProp = drawProp(scene.prop, time);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient>
      <linearGradient id="card" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#fffdf5"/></linearGradient>
      <filter id="shadow" x="-25%" y="-25%" width="150%" height="160%"><feDropShadow dx="0" dy="16" stdDeviation="18" flood-color="#325b4d" flood-opacity=".18"/></filter>
      <filter id="mascotShadow" x="-30%" y="-20%" width="160%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="8" flood-color="#284e4b" flood-opacity=".23"/></filter>
    </defs>
    <rect width="720" height="1280" fill="url(#bg)"/>
    <circle cx="${75 + progress * 40}" cy="260" r="74" fill="#f6c94e" opacity=".65"/>
    <circle cx="${650 - progress * 30}" cy="544" r="118" fill="#9d8bd4" opacity=".26"/>
    <circle cx="100" cy="725" r="46" fill="#ef8072" opacity=".38"/>
    <path d="M0 680 C160 605 257 733 401 658 C531 590 620 666 720 615 V807 H0Z" fill="#fff" opacity=".46"/>
    <g>${sceneProp}</g>
    <rect x="38" y="38" width="644" height="70" rx="23" fill="#087f70" filter="url(#shadow)"/>
    <text x="360" y="83" text-anchor="middle" fill="#fff" font-size="21" font-family="Arial, sans-serif" font-weight="800" letter-spacing=".8">VELLORA ENGLISH MEDIUM PRESCHOOL</text>
    <g transform="translate(${mascotX} ${mascotY}) rotate(${rotation} 114 155)" filter="url(#mascotShadow)">
      <rect x="9" y="4" width="210" height="304" rx="77" fill="#ffffff" opacity=".94"/>
      <image href="data:image/png;base64,${mascotData}" x="27" y="9" width="174" height="286" preserveAspectRatio="xMidYMid meet"/>
    </g>
    <rect x="34" y="760" width="652" height="488" rx="38" fill="url(#card)" filter="url(#shadow)"/>
    <rect x="64" y="824" width="10" height="43" rx="5" fill="#ef8067"/>
    ${titleSvg}${hindiSvg}${detailsSvg}${hindiDetailsSvg}
    <rect x="63" y="1168" width="594" height="2" rx="1" fill="#e5eee8"/>
    <text x="360" y="1201" text-anchor="middle" fill="#087f70" font-size="13" font-weight="800" letter-spacing=".65">${escapeXml(badge)}</text>
    <text x="360" y="1233" text-anchor="middle" fill="#8a9991" font-size="12" font-weight="700">A happy place to learn and grow · Handewadi Road, Pune</text>
  </svg>`;
};

const writeNarration = async (directory) => {
  if (process.platform !== "win32") throw new Error("This narration helper currently requires Windows System.Speech.");
  const textPath = path.join(directory, "narration.txt");
  const audioPath = path.join(directory, "narration.wav");
  const powershellPath = path.join(directory, "create-narration.ps1");
  const script = [
    "Add-Type -AssemblyName System.Speech",
    "$text = [System.IO.File]::ReadAllText($args[0], [System.Text.Encoding]::UTF8)",
    "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    "$voice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'en-IN' -and $_.VoiceInfo.Gender -eq 'Female' } | Select-Object -First 1",
    "if ($voice) { $synth.SelectVoice($voice.VoiceInfo.Name) }",
    "$synth.Rate = -1",
    "$synth.Volume = 100",
    "$synth.SetOutputToWaveFile($args[1])",
    "$synth.Speak($text)",
    "$synth.Dispose()",
  ].join("\r\n");
  await fs.writeFile(textPath, voiceover, "utf8");
  await fs.writeFile(powershellPath, script, "utf8");
  await new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      powershellPath,
      textPath,
      audioPath,
    ], { stdio: "inherit", windowsHide: true });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`Windows narration failed with exit code ${code}.`)));
  });
  return { audioPath, wave: await fs.readFile(audioPath) };
};

const createSubtitles = (duration) => {
  const wordCounts = scenes.map((scene) => scene.narration.split(/\s+/).length);
  const totalWords = wordCounts.reduce((sum, count) => sum + count, 0);
  let offset = 0;
  return scenes.map((scene, index) => {
    const start = offset;
    offset += duration * wordCounts[index] / totalWords;
    return `${index + 1}\n${timestamp(start)} --> ${timestamp(offset)}\n${scene.title}\n${scene.hindiTitle}\n${scene.detail}\n${scene.hindiDetail}`;
  }).join("\n\n") + "\n";
};

const main = async () => {
  if (process.platform !== "win32") throw new Error("This video script currently requires Windows.");
  const ffmpegPath = require("ffmpeg-static");
  if (!ffmpegPath) throw new Error("The FFmpeg executable could not be located.");
  const logoPath = path.join(root, "assets", "vellora-elephant-logo.png");
  const mascotData = (await fs.readFile(logoPath)).toString("base64");
  await fs.mkdir(workDirectory, { recursive: true });

  try {
    const narration = await writeNarration(workDirectory);
    const duration = getDuration(narration.wave);
    await fs.mkdir(outputDirectory, { recursive: true });
    const wordCounts = scenes.map((scene) => scene.narration.split(/\s+/).length);
    const totalWords = wordCounts.reduce((sum, count) => sum + count, 0);
    const transition = 0.45;
    const clipDurations = wordCounts.map((count) =>
      count / totalWords * (duration + transition * (scenes.length - 1)));
    const scenePaths = [];
    for (let index = 0; index < scenes.length; index += 1) {
      const scenePath = path.join(workDirectory, `scene-${index}.png`);
      const svg = createFrameSvg(scenes[index], mascotData, 0.35, index, 0.5);
      await sharp(Buffer.from(svg)).png().toFile(scenePath);
      scenePaths.push(scenePath);
      console.log(`Rendered illustrated scene ${index + 1}/${scenes.length}`);
    }

    const filterParts = [];
    const inputArgs = [];
    for (let index = 0; index < scenes.length; index += 1) {
      inputArgs.push("-loop", "1", "-framerate", String(fps), "-t", clipDurations[index].toFixed(3), "-i", scenePaths[index]);
      filterParts.push(`[${index}:v]zoompan=z='min(zoom+0.0007,1.05)':d=1:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[v${index}]`);
    }
    let activeVideo = "v0";
    let elapsed = clipDurations[0];
    for (let index = 1; index < scenes.length; index += 1) {
      const nextVideo = index === 1 ? "v1" : `v${index}`;
      const outputLabel = `xf${index}`;
      filterParts.push(`[${activeVideo}][${nextVideo}]xfade=transition=fade:duration=${transition}:offset=${(elapsed - transition * index).toFixed(3)}[${outputLabel}]`);
      activeVideo = outputLabel;
      elapsed += clipDurations[index];
    }
    const audioInputIndex = scenes.length;
    filterParts.push(`[${activeVideo}]trim=duration=${duration.toFixed(3)},setpts=PTS-STARTPTS[vout]`);

    await new Promise((resolve, reject) => {
      const child = spawn(ffmpegPath, [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        ...inputArgs,
        "-i",
        narration.audioPath,
        "-filter_complex",
        filterParts.join(";"),
        "-map",
        "[vout]",
        "-map",
        `${audioInputIndex}:a:0`,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        "-t",
        duration.toFixed(3),
        "-movflags",
        "+faststart",
        outputVideo,
      ], { stdio: "inherit", windowsHide: true });
      child.on("error", reject);
      child.on("exit", (code) => code === 0 ? resolve(true) : reject(new Error(`FFmpeg failed with exit code ${code}.`)));
    });
    await fs.writeFile(outputSubtitles, createSubtitles(duration), "utf8");
    const videoStats = await fs.stat(outputVideo);
    console.log(`Created ${outputVideo} (${Math.round(duration)} seconds, ${(videoStats.size / 1_000_000).toFixed(1)} MB)`);
    console.log(`Created ${outputSubtitles}`);
  } finally {
    await fs.rm(workDirectory, { recursive: true, force: true });
  }
};

main().catch((error) => {
  console.error("Could not create the Vellora explainer:", error.message);
  process.exitCode = 1;
});
