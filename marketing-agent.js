const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const root = __dirname;
const dataRoot = path.resolve(root, "marketing-data");
const mediaRoot = path.join(dataRoot, "media");
const statePath = path.join(dataRoot, "state.json");
const tokenPath = path.join(dataRoot, "instagram-token.json");
const timezone = "Asia/Kolkata";
const campaigns = [
  {
    headline: "A joyful start to a bright future",
    body: "Admissions open for 2027–28. Discover joyful, hands-on learning at Vellora.",
    caption: "A joyful start to a bright future ✨ Admissions are open for 2027–28. Discover hands-on learning at Vellora English Medium Preschool.\n\nCall or WhatsApp 97629 53034 to enquire.\n\n#VelloraPreschool #PunePreschool #EarlyLearning #AdmissionsOpen",
  },
  {
    headline: "Little steps. Big beginnings.",
    body: "A happy place for little learners to explore, connect and grow.",
    caption: "Little steps can lead to big beginnings 🌱 Give your child a happy place to explore, connect and grow.\n\nEnquire today: 97629 53034\n\n#VelloraPreschool #PuneParents #PreschoolLife #EarlyYears",
  },
  {
    headline: "Curious minds grow here",
    body: "Play, practical activities and joyful discovery, every school day.",
    caption: "Curiosity makes every day an adventure 🌈 Explore joyful, hands-on learning at Vellora.\n\nAdmissions enquiries: 97629 53034\n\n#VelloraPreschool #LearningThroughPlay #PunePreschool #LittleLearners",
  },
  {
    headline: "A happy place to learn and grow",
    body: "Find the right beginning for your little one at Vellora.",
    caption: "Big smiles, new discoveries and happy beginnings 💛 Find the right program for your little one at Vellora.\n\nCall or WhatsApp 97629 53034\n\n#VelloraPreschool #Pune #PreschoolAdmissions #GrowingTogether",
  },
  {
    headline: "Learning starts with wonder",
    body: "Hands-on activities help curious little minds explore new ideas.",
    caption: "Learning starts with wonder ✨ Hands-on activities help little learners explore new ideas at Vellora.\n\nAdmissions enquiries: 97629 53034\n\n#VelloraPreschool #HandsOnLearning #PunePreschool #CuriousMinds",
  },
  {
    headline: "Play. Explore. Grow.",
    body: "Find daycare, playgroup, nursery and KG programs at Vellora.",
    caption: "Play. Explore. Grow. 🌈 Find a joyful early learning program at Vellora English Medium Preschool.\n\nCall or WhatsApp 97629 53034\n\n#VelloraPreschool #PlayBasedLearning #PuneParents #Preschool",
  },
  {
    headline: "Every little question matters",
    body: "Let curiosity lead the way with practical, playful learning.",
    caption: "Every little question can lead to a big discovery 💡 Let curiosity lead the way at Vellora.\n\nEnquire today: 97629 53034\n\n#VelloraPreschool #LittleLearners #LearningThroughPlay #Pune",
  },
  {
    headline: "A bright beginning for little learners",
    body: "Explore our preschool programs for the 2027–28 academic year.",
    caption: "A bright beginning starts with a happy first step 🌱 Explore Vellora's preschool programs for 2027–28.\n\nAdmissions enquiries: 97629 53034\n\n#VelloraPreschool #AdmissionsOpen #PunePreschool #EarlyYears",
  },
  {
    headline: "Room to wonder. Space to grow.",
    body: "A joyful school journey starts with a conversation.",
    caption: "Give little minds room to wonder and grow 💛 Come discover Vellora English Medium Preschool.\n\nCall or WhatsApp 97629 53034\n\n#VelloraPreschool #PuneParents #GrowingTogether #PreschoolLife",
  },
  {
    headline: "A school day full of discovery",
    body: "Discover Vellora English Medium Preschool on Handewadi Road, Pune.",
    caption: "A school day full of little discoveries 🌻 Visit Vellora on Handewadi Road, Satavnagar, Pune.\n\nCall ahead: 97629 53034\n\n#VelloraPreschool #HandewadiRoad #Pune #EarlyLearning",
  },
  {
    headline: "Your child's next little adventure",
    body: "Join us for joyful preschool learning and discovery in Pune.",
    caption: "Your child's next little adventure could start here 🐘 Discover Vellora Preschool in Pune.\n\nAdmissions enquiries: 97629 53034\n\n#VelloraPreschool #PunePreschool #ChildhoodAdventures #Admissions",
  },
  {
    headline: "Little learners, big possibilities",
    body: "Playful discovery can make every day a chance to grow.",
    caption: "Little learners have big possibilities 🌟 Make space for joyful discovery at Vellora.\n\nCall or WhatsApp 97629 53034\n\n#VelloraPreschool #LittleLearners #JoyfulLearning #PuneParents",
  },
  {
    headline: "Make room for wonder",
    body: "A happy preschool beginning for your curious little explorer.",
    caption: "Make room for wonder ✨ Find a happy preschool beginning for your little explorer at Vellora.\n\nEnquire today: 97629 53034\n\n#VelloraPreschool #Pune #EarlyLearning #PreschoolAdmissions",
  },
  {
    headline: "Small steps. New discoveries.",
    body: "Explore joyful, hands-on learning at Vellora Preschool.",
    caption: "Small steps. New discoveries. 🌼 Explore hands-on learning at Vellora English Medium Preschool.\n\nAdmissions enquiries: 97629 53034\n\n#VelloraPreschool #HandsOnLearning #PunePreschool #GrowingTogether",
  },
];
const palettes = [
  { background: "#fff1d2", teal: "#087f70", coral: "#ef8067", purple: "#9b82d2", yellow: "#f3bd35" },
  { background: "#eaf6ff", teal: "#087f70", coral: "#f18a72", purple: "#a18ad8", yellow: "#f3c64f" },
  { background: "#fff0f3", teal: "#087f70", coral: "#ec7d83", purple: "#9b82d2", yellow: "#f3bd35" },
  { background: "#e8f7ed", teal: "#087f70", coral: "#ef8067", purple: "#9683cf", yellow: "#f3bd35" },
];
const oauthStates = new Map();
const failedAuthAttempts = new Map();
let runningJob = false;

const json = (response, status, value) => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
};

const redirect = (response, location) => {
  response.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  response.end();
};

const getBasicAuthConfig = () => ({
  username: process.env.MARKETING_ADMIN_USERNAME,
  password: process.env.MARKETING_ADMIN_PASSWORD,
});

const safeEqual = (left, right) => {
  const leftBuffer = Buffer.from(left || "");
  const rightBuffer = Buffer.from(right || "");
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const authorized = (request) => {
  const { username, password } = getBasicAuthConfig();
  if (!username || !password) return false;
  const match = /^Basic\s+(.+)$/i.exec(request.headers.authorization || "");
  if (!match) return false;

  let decoded;
  try {
    decoded = Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return false;
  }

  const separator = decoded.indexOf(":");
  return separator >= 0
    && safeEqual(decoded.slice(0, separator), username)
    && safeEqual(decoded.slice(separator + 1), password);
};

const protectedResponse = (response) => {
  response.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="Vellora Marketing Agent", charset="UTF-8"',
    "Cache-Control": "no-store",
  });
  response.end("Authentication required");
};

const authenticationAllowed = (request) => {
  const key = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const attempts = failedAuthAttempts.get(key) || { count: 0, resetAt: now + 60_000 };
  if (attempts.resetAt <= now) {
    failedAuthAttempts.set(key, { count: 0, resetAt: now + 60_000 });
    return true;
  }
  if (failedAuthAttempts.size > 1_000) {
    for (const [address, entry] of failedAuthAttempts) {
      if (entry.resetAt <= now) failedAuthAttempts.delete(address);
    }
  }
  if (failedAuthAttempts.size > 1_000) return false;
  if (attempts.count >= 20) return false;
  return true;
};

const recordAuthenticationFailure = (request) => {
  const key = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const attempts = failedAuthAttempts.get(key) || { count: 0, resetAt: now + 60_000 };
  if (attempts.resetAt <= now) {
    failedAuthAttempts.set(key, { count: 1, resetAt: now + 60_000 });
  } else {
    attempts.count += 1;
    failedAuthAttempts.set(key, attempts);
  }
};

const getEncryptionKey = () => {
  const encoded = process.env.MARKETING_TOKEN_ENCRYPTION_KEY;
  if (!encoded) return null;
  const key = Buffer.from(encoded, "base64");
  return key.length === 32 ? key : null;
};

const encrypt = (value) => {
  const key = getEncryptionKey();
  if (!key) throw new Error("Set MARKETING_TOKEN_ENCRYPTION_KEY to a base64-encoded 32-byte key.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return JSON.stringify({
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: ciphertext.toString("base64"),
  });
};

const decrypt = (serialized) => {
  const key = getEncryptionKey();
  if (!key) throw new Error("Set MARKETING_TOKEN_ENCRYPTION_KEY to a base64-encoded 32-byte key.");
  const payload = JSON.parse(serialized);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(payload.data, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(plaintext.toString("utf8"));
};

const readState = async () => {
  try {
    return JSON.parse(await fs.promises.readFile(statePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { settings: { enabled: false, publishTime: "09:00" }, lastRunDate: null, history: [] };
  }
};

const writeState = async (state) => {
  await fs.promises.mkdir(dataRoot, { recursive: true });
  const temporaryPath = `${statePath}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporaryPath, JSON.stringify(state, null, 2), { mode: 0o600 });
  await fs.promises.rename(temporaryPath, statePath);
};

const readToken = async () => {
  try {
    return decrypt(await fs.promises.readFile(tokenPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

const writeToken = async (token) => {
  await fs.promises.mkdir(dataRoot, { recursive: true });
  await fs.promises.writeFile(tokenPath, encrypt(token), { mode: 0o600 });
};

const getInstagramConfig = () => ({
  appId: process.env.META_APP_ID,
  appSecret: process.env.META_APP_SECRET,
  graphVersion: process.env.META_GRAPH_API_VERSION,
  graphVersionValid: /^v\d+\.\d+$/.test(process.env.META_GRAPH_API_VERSION || ""),
  encryptionReady: Boolean(getEncryptionKey()),
});

const getBaseUrl = () => {
  const value = process.env.MARKETING_PUBLIC_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
};

const getRedirectUri = () => {
  const baseUrl = getBaseUrl();
  if (!baseUrl) return null;
  const expectedUri = `${baseUrl}/marketing-api/oauth/instagram/callback`;
  const configured = process.env.META_REDIRECT_URI;
  if (!configured) return expectedUri;
  try {
    return new URL(configured).toString() === expectedUri ? expectedUri : null;
  } catch {
    return null;
  }
};

const getApiRoot = () => `https://graph.facebook.com/${process.env.META_GRAPH_API_VERSION}`;

const readBody = async (request, limit = 16_384) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const assertSameOrigin = (request) => {
  const origin = request.headers.origin;
  if (!origin) return;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new Error("Invalid request origin.");
  }
  if (parsedOrigin.host !== request.headers.host) throw new Error("Cross-origin request rejected.");
};

const makeStatus = async () => {
  const state = await readState();
  let token = null;
  let tokenError = null;
  try {
    token = await readToken();
  } catch (error) {
    tokenError = error.message;
  }
  const config = getInstagramConfig();
  const basicAuthReady = Boolean(process.env.MARKETING_ADMIN_USERNAME && process.env.MARKETING_ADMIN_PASSWORD);
  const metaReady = Boolean(config.appId && config.appSecret && config.graphVersionValid && getRedirectUri());
  const publicMediaReady = Boolean(getBaseUrl());
  const connected = Boolean(token?.instagramUserId && token?.accessToken);
  const tokenExpired = Boolean(token?.expiresAt && Date.parse(token.expiresAt) <= Date.now());
  const missing = [];
  if (!basicAuthReady) missing.push("Set MARKETING_ADMIN_USERNAME and MARKETING_ADMIN_PASSWORD.");
  if (!config.encryptionReady) missing.push("Set MARKETING_TOKEN_ENCRYPTION_KEY (base64-encoded 32-byte key).");
  if (!metaReady) missing.push("Configure META_APP_ID, META_APP_SECRET, META_GRAPH_API_VERSION and the OAuth redirect URI.");
  if (!publicMediaReady) missing.push("Set MARKETING_PUBLIC_URL to the deployed HTTPS origin so Instagram can fetch poster images.");
  if (!connected) missing.push("Connect the Instagram professional account and its linked Facebook Page.");
  if (tokenExpired) missing.push("The Instagram access token has expired. Reconnect the account.");
  if (token?.expiresAt && !tokenExpired && Date.parse(token.expiresAt) - Date.now() < 7 * 86_400_000) {
    missing.push("The Instagram access token expires within seven days. Reconnect it to avoid a missed post.");
  }
  if (tokenError) missing.push(`Stored token cannot be read: ${tokenError}`);

  return {
    enabled: state.settings.enabled,
    publishTime: state.settings.publishTime,
    timezone,
    instagram: {
      connected,
      accountName: token?.instagramUsername || null,
      pageName: token?.pageName || null,
      tokenExpiresAt: token?.expiresAt || null,
      canPublish: Boolean(connected && !tokenExpired && config.graphVersion && publicMediaReady),
    },
    googleBusinessProfile: {
      state: "gated",
      note: "The profile is verified but under 60 days old. Apply for Google Business Profile API access after the eligibility period, then enable Google posts and review replies.",
    },
    requirements: missing,
    latestRuns: state.history.slice(0, 10),
  };
};

const addHistory = async (entry) => {
  const state = await readState();
  state.history.unshift({ ...entry, at: new Date().toISOString() });
  state.history = state.history.slice(0, 100);
  await writeState(state);
};

const campaignForDate = (date) => {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  const index = ((day % campaigns.length) + campaigns.length) % campaigns.length;
  return { campaign: campaigns[index], palette: palettes[index % palettes.length] };
};

const escapeXml = (text) => text.replace(/[<>&'"]/g, (character) => ({
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  "'": "&apos;",
  '"': "&quot;",
}[character]));

const wrapText = (text, maxCharacters) => {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxCharacters && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const createPoster = async (date, id) => {
  const { campaign, palette } = campaignForDate(date);
  const headlineLines = wrapText(campaign.headline, 22);
  const bodyLines = wrapText(campaign.body, 39);
  const headlineSvg = headlineLines.map((line, index) =>
    `<text x="82" y="${884 + index * 78}" fill="#17342d" font-size="66" font-family="Arial, sans-serif" font-weight="800">${escapeXml(line)}</text>`).join("");
  const bodyStart = 1045 + (headlineLines.length - 1) * 55;
  const bodySvg = bodyLines.map((line, index) =>
    `<text x="84" y="${bodyStart + index * 43}" fill="#44514c" font-size="31" font-family="Arial, sans-serif">${escapeXml(line)}</text>`).join("");
  const ctaY = 1200;
  const overlay = Buffer.from(`
    <svg width="1080" height="1350" viewBox="0 0 1080 1350" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="backdrop" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stop-color="${palette.background}"/>
          <stop offset="1" stop-color="#f0f3ff"/>
        </linearGradient>
        <linearGradient id="panel" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stop-color="#ffffff"/>
          <stop offset="1" stop-color="#fffdf6"/>
        </linearGradient>
      </defs>
      <rect width="1080" height="1350" fill="url(#backdrop)"/>
      <circle cx="100" cy="252" r="95" fill="${palette.yellow}" opacity=".72"/>
      <circle cx="981" cy="384" r="142" fill="${palette.purple}" opacity=".38"/>
      <circle cx="104" cy="555" r="50" fill="${palette.coral}" opacity=".62"/>
      <circle cx="804" cy="213" r="186" fill="#ffffff" opacity=".58"/>
      <path d="M0 594 C210 515 330 638 526 575 C745 504 880 578 1080 490 L1080 760 L0 760 Z" fill="#ffffff" opacity=".55"/>
      <path d="M130 650 l28 -54 28 54 -56 0 M240 516 l19 -36 19 36 -38 0 M730 574 l24 -46 24 46 -48 0" fill="${palette.yellow}"/>
      <circle cx="305" cy="245" r="14" fill="${palette.coral}"/>
      <circle cx="660" cy="321" r="10" fill="${palette.teal}" opacity=".8"/>
      <circle cx="913" cy="548" r="16" fill="${palette.yellow}"/>
      <rect x="106" y="426" width="510" height="62" rx="31" fill="#ffffff" opacity=".8"/>
      <text x="361" y="466" text-anchor="middle" fill="${palette.teal}" font-size="24" font-family="Arial, sans-serif" font-weight="800" letter-spacing="1">A HAPPY PLACE TO LEARN AND GROW</text>
      <rect x="282" y="568" width="76" height="90" rx="12" fill="${palette.coral}"/>
      <rect x="370" y="526" width="82" height="132" rx="12" fill="${palette.yellow}"/>
      <rect x="464" y="582" width="78" height="76" rx="12" fill="${palette.purple}"/>
      <circle cx="320" cy="604" r="12" fill="#ffffff" opacity=".8"/>
      <path d="M398 566 l13 -23 13 23 z" fill="#ffffff" opacity=".85"/>
      <path d="M481 620 h44" stroke="#ffffff" stroke-width="8" stroke-linecap="round" opacity=".8"/>
      <rect x="44" y="42" width="992" height="92" rx="30" fill="${palette.teal}"/>
      <text x="540" y="101" text-anchor="middle" fill="#ffffff" font-size="31" font-family="Arial, sans-serif" font-weight="800" letter-spacing="1.3">VELLORA ENGLISH MEDIUM PRESCHOOL</text>
      <rect x="787" y="170" width="220" height="220" rx="78" fill="#ffffff"/>
      <rect x="44" y="735" width="992" height="590" rx="44" fill="url(#panel)"/>
      <rect x="82" y="795" width="14" height="76" rx="7" fill="${palette.coral}"/>
      <circle cx="946" cy="791" r="18" fill="${palette.yellow}"/>
      <circle cx="979" cy="819" r="9" fill="${palette.coral}"/>
      ${headlineSvg}
      ${bodySvg}
      <rect x="82" y="${ctaY}" width="916" height="74" rx="24" fill="${palette.teal}"/>
      <text x="540" y="${ctaY + 48}" text-anchor="middle" fill="#ffffff" font-size="34" font-family="Arial, sans-serif" font-weight="800">ENQUIRE TODAY  •  97629 53034</text>
      <text x="540" y="1310" text-anchor="middle" fill="#65756f" font-size="20" font-family="Arial, sans-serif" font-weight="700">DAYCARE  •  PLAYGROUP  •  NURSERY  •  JUNIOR KG  •  SENIOR KG</text>
    </svg>
  `);
  const logoPath = path.join(root, "assets", "vellora-elephant-logo.png");
  await fs.promises.access(logoPath, fs.constants.R_OK);
  const logo = await sharp(logoPath)
    .flatten({ background: "#ffffff" })
    .resize(190, 220, { fit: "contain", background: "#ffffff" })
    .png()
    .toBuffer();
  const outputPath = path.join(mediaRoot, `${id}.jpg`);
  await fs.promises.mkdir(mediaRoot, { recursive: true });
  const oldMedia = await fs.promises.readdir(mediaRoot, { withFileTypes: true });
  await Promise.all(oldMedia
    .filter((entry) => entry.isFile() && /^[a-f0-9]{48}\.jpg$/.test(entry.name))
    .map(async (entry) => {
      const filePath = path.join(mediaRoot, entry.name);
      const fileStats = await fs.promises.stat(filePath);
      if (Date.now() - fileStats.mtimeMs > 30 * 86_400_000) await fs.promises.rm(filePath, { force: true });
    }));
  await sharp({ create: { width: 1080, height: 1350, channels: 3, background: palette.background } })
    .composite([
      { input: overlay, top: 0, left: 0 },
      { input: logo, top: 170, left: 802 },
    ])
    .jpeg({ quality: 91, mozjpeg: true })
    .toFile(outputPath);
  return { outputPath, caption: campaign.caption };
};

const callGraph = async (pathPart, options = {}) => {
  const url = new URL(`${getApiRoot()}/${pathPart.replace(/^\//, "")}`);
  const init = { method: options.method || "GET" };
  if (options.params) {
    for (const [key, value] of Object.entries(options.params)) url.searchParams.set(key, String(value));
  }
  if (options.body) {
    init.method = "POST";
    init.headers = { "Content-Type": "application/x-www-form-urlencoded" };
    init.body = new URLSearchParams(options.body).toString();
  }
  const response = await fetch(url, init);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) {
    throw new Error(result.error?.message || `Meta Graph API returned HTTP ${response.status}.`);
  }
  return result;
};

const publishImage = async (token, mediaUrl, caption) => {
  const container = await callGraph(`${token.instagramUserId}/media`, {
    body: {
      image_url: mediaUrl,
      caption,
      access_token: token.accessToken,
    },
  });
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const status = await callGraph(container.id, {
      params: { fields: "status_code,status", access_token: token.accessToken },
    });
    if (status.status_code === "FINISHED") {
      ready = true;
      break;
    }
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new Error(status.status || `Instagram image container ${status.status_code.toLowerCase()}.`);
    }
  }
  if (!ready) throw new Error("Instagram did not finish processing the poster in time.");
  const published = await callGraph(`${token.instagramUserId}/media_publish`, {
    body: { creation_id: container.id, access_token: token.accessToken },
  });
  return published.id;
};

const runDailyJob = async (now = new Date()) => {
  if (runningJob) return;
  runningJob = true;
  try {
    const state = await readState();
    const dateKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const localTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now);
    if (!state.settings.enabled || localTime < state.settings.publishTime || state.lastRunDate === dateKey) return;

    state.lastRunDate = dateKey;
    await writeState(state);
    const token = await readToken();
    if (!token?.instagramUserId || !token?.accessToken) throw new Error("Instagram account is not connected.");
    const baseUrl = getBaseUrl();
    if (!baseUrl) throw new Error("Set MARKETING_PUBLIC_URL to the public HTTPS origin.");
    const id = crypto.randomBytes(24).toString("hex");
    const poster = await createPoster(now, id);
    const mediaUrl = `${baseUrl}/marketing-media/${id}.jpg`;
    const mediaId = await publishImage(token, mediaUrl, poster.caption);
    await addHistory({
      date: dateKey,
      status: "published",
      platform: "Instagram",
      mediaId,
      caption: poster.caption,
    });
  } catch (error) {
    await addHistory({
      status: "failed",
      platform: "Instagram",
      error: error.message,
    }).catch((historyError) => console.error("Could not save marketing run history:", historyError.message));
    console.error("Daily marketing job failed:", error.message);
  } finally {
    runningJob = false;
  }
};

const instagramAuthorize = async (response) => {
  const { appId } = getInstagramConfig();
  const redirectUri = getRedirectUri();
  if (!appId || !process.env.META_APP_SECRET || !/^v\d+\.\d+$/.test(process.env.META_GRAPH_API_VERSION || "") || !redirectUri || !getEncryptionKey()) {
    json(response, 503, { error: "Meta OAuth or encrypted token storage is not configured on the server." });
    return;
  }
  const state = crypto.randomBytes(32).toString("hex");
  oauthStates.set(state, Date.now() + 10 * 60_000);
  const authorizeUrl = new URL(`https://www.facebook.com/${process.env.META_GRAPH_API_VERSION}/dialog/oauth`);
  authorizeUrl.searchParams.set("client_id", appId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "pages_show_list,instagram_basic,instagram_content_publish,pages_read_engagement");
  authorizeUrl.searchParams.set("state", state);
  redirect(response, authorizeUrl.toString());
};

const finishInstagramOAuth = async (request, response, url) => {
  const state = url.searchParams.get("state");
  const expiresAt = oauthStates.get(state);
  oauthStates.delete(state);
  if (!state || !expiresAt || expiresAt < Date.now()) {
    json(response, 400, { error: "Instagram connection expired or state validation failed. Try connecting again." });
    return;
  }
  const providerError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (providerError) {
    json(response, 400, { error: `Meta authorization was not completed: ${providerError}` });
    return;
  }
  const code = url.searchParams.get("code");
  const redirectUri = getRedirectUri();
  if (!code || !redirectUri) {
    json(response, 400, { error: "Meta did not return an authorization code." });
    return;
  }
  try {
    const shortToken = await callGraph("oauth/access_token", {
      params: {
        client_id: process.env.META_APP_ID,
        client_secret: process.env.META_APP_SECRET,
        redirect_uri: redirectUri,
        code,
      },
    });
    const longToken = await callGraph("oauth/access_token", {
      params: {
        grant_type: "fb_exchange_token",
        client_id: process.env.META_APP_ID,
        client_secret: process.env.META_APP_SECRET,
        fb_exchange_token: shortToken.access_token,
      },
    });
    const pages = await callGraph("me/accounts", {
      params: {
        fields: "id,name,instagram_business_account{id,username}",
        access_token: longToken.access_token,
      },
    });
    const instagramPage = (pages.data || []).find((page) => page.instagram_business_account?.id);
    if (!instagramPage) {
      throw new Error("No linked Instagram professional account was found on the authorized Facebook Pages.");
    }
    await writeToken({
      accessToken: longToken.access_token,
      instagramUserId: instagramPage.instagram_business_account.id,
      instagramUsername: instagramPage.instagram_business_account.username || null,
      pageId: instagramPage.id,
      pageName: instagramPage.name,
      expiresAt: longToken.expires_in
        ? new Date(Date.now() + Number(longToken.expires_in) * 1000).toISOString()
        : null,
      connectedAt: new Date().toISOString(),
    });
    redirect(response, "/marketing-agent/?connected=instagram");
  } catch (error) {
    console.error("Instagram OAuth connection failed:", error.message);
    json(response, 502, { error: error.message });
  }
};

const parseTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const handleApi = async (request, response, url) => {
  if (url.pathname === "/marketing-api/status" && request.method === "GET") {
    json(response, 200, await makeStatus());
    return;
  }
  if (url.pathname === "/marketing-api/settings" && request.method === "POST") {
    assertSameOrigin(request);
    let payload;
    try {
      payload = await readBody(request);
    } catch (error) {
      json(response, 400, { error: error instanceof SyntaxError ? "Request body must be valid JSON." : error.message });
      return;
    }
    if (!parseTime(payload.publishTime)) {
      json(response, 400, { error: "Publish time must be in 24-hour HH:MM format." });
      return;
    }
    if (typeof payload.enabled !== "boolean") {
      json(response, 400, { error: "Enabled must be a boolean." });
      return;
    }
    const status = await makeStatus();
    if (payload.enabled && (!status.instagram.canPublish || status.requirements.length)) {
      json(response, 409, { error: "The agent cannot be enabled until all server and Instagram requirements are satisfied.", requirements: status.requirements });
      return;
    }
    const state = await readState();
    state.settings = { enabled: payload.enabled, publishTime: payload.publishTime };
    await writeState(state);
    json(response, 200, await makeStatus());
    return;
  }
  if (url.pathname === "/marketing-api/connect/instagram" && request.method === "GET") {
    await instagramAuthorize(response);
    return;
  }
  if (url.pathname === "/marketing-api/oauth/instagram/callback" && request.method === "GET") {
    await finishInstagramOAuth(request, response, url);
    return;
  }
  if (url.pathname === "/marketing-api/connect/instagram" && request.method === "DELETE") {
    assertSameOrigin(request);
    await fs.promises.rm(tokenPath, { force: true });
    const state = await readState();
    state.settings.enabled = false;
    await writeState(state);
    json(response, 200, await makeStatus());
    return;
  }
  json(response, 404, { error: "Marketing API route not found." });
};

const serveFile = async (response, filePath, contentType) => {
  try {
    const content = await fs.promises.readFile(filePath);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": content.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    throw error;
  }
};

const handle = (request, response) => {
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  } catch {
    response.writeHead(400);
    response.end("Invalid URL");
    return true;
  }
  const pathname = url.pathname;
  const isMedia = /^\/marketing-media\/[a-f0-9]{48}\.jpg$/.test(pathname);
  const isProtected = pathname === "/marketing-agent"
    || pathname.startsWith("/marketing-agent/")
    || pathname === "/marketing-agent-client.js"
    || pathname === "/marketing-agent.css"
    || pathname.startsWith("/marketing-api/");
  if (!isMedia && !isProtected) return false;

  if (isMedia) {
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end("Method not allowed");
      return true;
    }
    const mediaId = path.basename(pathname, ".jpg");
    void serveFile(response, path.join(mediaRoot, `${mediaId}.jpg`), "image/jpeg").catch((error) => {
      console.error("Could not serve marketing image:", error.message);
      if (!response.headersSent) {
        response.writeHead(500);
        response.end("Unable to read image");
      }
    });
    return true;
  }

  const isOAuthCallback = pathname === "/marketing-api/oauth/instagram/callback";
  if (!isOAuthCallback && !authenticationAllowed(request)) {
    response.writeHead(429, { "Retry-After": "60", "Cache-Control": "no-store" });
    response.end("Too many authentication attempts");
    return true;
  }
  if (!isOAuthCallback && !authorized(request)) {
    recordAuthenticationFailure(request);
    protectedResponse(response);
    return true;
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204, { Allow: "GET, HEAD, POST, DELETE, OPTIONS" });
    response.end();
    return true;
  }
  if (!pathname.startsWith("/marketing-api/") && !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD, OPTIONS" });
    response.end("Method not allowed");
    return true;
  }
  if (pathname === "/marketing-agent" || pathname === "/marketing-agent/") {
    void serveFile(response, path.join(root, "marketing-agent.html"), "text/html; charset=utf-8").catch((error) => {
      console.error("Could not serve marketing console:", error.message);
      if (!response.headersSent) {
        response.writeHead(500);
        response.end("Unable to load the marketing console");
      }
    });
    return true;
  }
  if (pathname === "/marketing-agent-client.js") {
    void serveFile(response, path.join(root, "marketing-agent-client.js"), "text/javascript; charset=utf-8").catch((error) => {
      console.error("Could not serve marketing console script:", error.message);
      if (!response.headersSent) {
        response.writeHead(500);
        response.end("Unable to load marketing console script");
      }
    });
    return true;
  }
  if (pathname === "/marketing-agent.css") {
    void serveFile(response, path.join(root, "marketing-agent.css"), "text/css; charset=utf-8").catch((error) => {
      console.error("Could not serve marketing console styles:", error.message);
      if (!response.headersSent) {
        response.writeHead(500);
        response.end("Unable to load marketing console styles");
      }
    });
    return true;
  }
  if (!pathname.startsWith("/marketing-api/")) {
    response.writeHead(404);
    response.end("Not found");
    return true;
  }
  if (!["GET", "POST", "DELETE"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, POST, DELETE, OPTIONS" });
    response.end("Method not allowed");
    return true;
  }
  void handleApi(request, response, url).catch((error) => {
    console.error("Marketing API request failed:", error.message);
    if (!response.headersSent) json(response, 500, { error: "Marketing service could not complete the request." });
    else response.end();
  });
  return true;
};

const startScheduler = () => {
  const timer = setInterval(() => {
    void runDailyJob().catch((error) => console.error("Marketing scheduler error:", error.message));
  }, 30_000);
  timer.unref();
};

module.exports = {
  handle,
  startScheduler,
  campaignForDate,
  createPoster,
  runDailyJob,
};
