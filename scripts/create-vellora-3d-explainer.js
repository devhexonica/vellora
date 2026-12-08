const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const outputDirectory = path.join(root, "assets", "video");
const workDirectory = path.join(outputDirectory, ".vellora-3d-render-work");
const framesDirectory = path.join(workDirectory, "frames");
const framePattern = path.join(framesDirectory, "frame_%04d.png");
const outputVideo = path.join(outputDirectory, "vellora-preschool-3d-explainer.mp4");
const outputSubtitles = path.join(outputDirectory, "vellora-preschool-3d-explainer.srt");
const blenderPath = path.join(
  root,
  "tools",
  "blender-portable",
  "blender-5.3.0-windows-x64",
  "blender.exe",
);
const sceneScript = path.join(root, "scripts", "render-vellora-3d.py");
const fps = 10;

const scenes = [
  {
    title: "Welcome to Vellora",
    hindiTitle: "वेलोरा में आपका स्वागत है",
    detail: "A happy beginning for little learners",
    hindiDetail: "नन्हे बच्चों के लिए प्यारी शुरुआत",
    narration: "Every little learner deserves a happy place to begin. Welcome to Vellora English Medium Preschool.",
  },
  {
    title: "Learn through joyful play",
    hindiTitle: "खेल-खेल में खुश होकर सीखें",
    detail: "Caring teachers · Kreedo hands-on activities",
    hindiDetail: "स्नेहभरे शिक्षक · करके सीखने की गतिविधियाँ",
    narration: "Children explore through caring guidance, joyful play, and Kreedo-powered hands-on activities.",
  },
  {
    title: "A program for every stage",
    hindiTitle: "हर उम्र के लिए सीखने का पड़ाव",
    detail: "Daycare · Playgroup · Nursery · Junior KG · Senior KG",
    hindiDetail: "डेकेयर · प्लेग्रुप · नर्सरी · जूनियर केजी · सीनियर केजी",
    narration: "From daycare and playgroup to nursery, Junior KG and Senior KG, families can explore a program for each stage.",
  },
  {
    title: "Care and peace of mind",
    hindiTitle: "देखभाल और मन की तसल्ली",
    detail: "CCTV-secured · Transport in nearby areas",
    hindiDetail: "सीसीटीवी सुरक्षा · आसपास के क्षेत्रों में परिवहन",
    narration: "A welcoming environment and CCTV-secured campus support a reassuring school day. Transport is available in selected nearby areas.",
  },
  {
    title: "Come meet us and explore",
    hindiTitle: "आइए, मिलें और स्कूल देखें",
    detail: "Handewadi Road · Satavnagar · Pune",
    hindiDetail: "हांडेवाडी रोड · सतवनगर · पुणे",
    narration: "Visit us on Handewadi Road in Satavnagar, Pune. Talk with our team about programs, fees, and current availability.",
  },
  {
    title: "A bright beginning starts here",
    hindiTitle: "एक नई शुरुआत यहाँ से",
    detail: "Admissions open for 2027–28",
    hindiDetail: "2027–28 के प्रवेश शुरू",
    narration: "Admissions are open for 2027–28. Call or WhatsApp Vellora at 97629 53034. We look forward to meeting your family.",
  },
];

const run = (command, args, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { stdio: "inherit", windowsHide: true, ...options });
  child.on("error", reject);
  child.on("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`${path.basename(command)} failed with exit code ${code}.`));
  });
});

const getWaveDuration = (wave) => {
  if (wave.toString("ascii", 0, 4) !== "RIFF" || wave.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Windows speech synthesis did not create a valid WAV file.");
  }
  let byteRate = 0;
  for (let offset = 12; offset + 8 < wave.length;) {
    const name = wave.toString("ascii", offset, offset + 4);
    const length = wave.readUInt32LE(offset + 4);
    if (name === "fmt ") {
      byteRate = wave.readUInt32LE(offset + 16);
    }
    if (name === "data") {
      if (!byteRate) throw new Error("The generated narration has an invalid WAV byte rate.");
      return length / byteRate;
    }
    offset += 8 + length + (length % 2);
  }
  throw new Error("Could not read the generated narration duration.");
};

const formatTimestamp = (seconds) => {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
};

const makeSubtitles = (duration) => {
  const wordCounts = scenes.map((scene) => scene.narration.split(/\s+/).length);
  const totalWords = wordCounts.reduce((sum, count) => sum + count, 0);
  let start = 0;
  return scenes.map((scene, index) => {
    const end = start + duration * wordCounts[index] / totalWords;
    const caption = `${index + 1}\n${formatTimestamp(start)} --> ${formatTimestamp(end)}\n${scene.title}\n${scene.hindiTitle}\n${scene.detail}\n${scene.hindiDetail}`;
    start = end;
    return caption;
  }).join("\n\n") + "\n";
};

const synthesizeNarration = async () => {
  const textPath = path.join(workDirectory, "narration.txt");
  const audioPath = path.join(workDirectory, "narration.wav");
  const scriptPath = path.join(workDirectory, "synthesize.ps1");
  const narration = scenes.map((scene) => scene.narration).join(" ");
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
  await fs.writeFile(textPath, narration, "utf8");
  await fs.writeFile(scriptPath, script, "utf8");
  await run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    scriptPath,
    textPath,
    audioPath,
  ]);
  const wave = await fs.readFile(audioPath);
  return { audioPath, duration: getWaveDuration(wave) };
};

const main = async () => {
  if (process.platform !== "win32") throw new Error("This video pipeline currently requires Windows.");
  const ffmpegPath = require("ffmpeg-static");
  if (!ffmpegPath) throw new Error("The FFmpeg executable could not be located.");
  await fs.access(blenderPath);
  await fs.access(sceneScript);
  await fs.mkdir(outputDirectory, { recursive: true });
  await fs.mkdir(workDirectory, { recursive: true });

  let completed = false;
  try {
    const narration = await synthesizeNarration();
    console.log(`Narration ready (${narration.duration.toFixed(1)} seconds).`);
    await run(blenderPath, [
      "--gpu-backend",
      "opengl",
      "--background",
      "--factory-startup",
      "--threads",
      "4",
      "--python",
      sceneScript,
    ], {
      env: {
        ...process.env,
        VELLORA_AUDIO_DURATION: String(narration.duration),
        VELLORA_RENDER_DIR: framesDirectory,
      },
    });
    await run(ffmpegPath, [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-framerate",
      String(fps),
      "-start_number",
      "1",
      "-i",
      framePattern,
      "-i",
      narration.audioPath,
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-t",
      narration.duration.toFixed(3),
      "-shortest",
      "-movflags",
      "+faststart",
      outputVideo,
    ]);
    await fs.writeFile(outputSubtitles, makeSubtitles(narration.duration), "utf8");
    const stats = await fs.stat(outputVideo);
    if (!stats.size) throw new Error("FFmpeg created an empty final video.");
    completed = true;
    console.log(`Created ${outputVideo} (${(stats.size / 1_000_000).toFixed(1)} MB).`);
    console.log(`Created ${outputSubtitles}.`);
  } finally {
    await fs.rm(workDirectory, { recursive: true, force: true });
    if (!completed) console.error("Temporary render files were cleaned up.");
  }
};

main().catch((error) => {
  console.error("Could not create the Vellora 3D explainer:", error.message);
  process.exitCode = 1;
});
