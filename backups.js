// Nightly backups: every night at 2 AM (India time) the server saves the
// database (mysqldump) and the uploaded homework photos into one
// vellora-YYYY-MM-DD_HHMM.tar.gz in BACKUP_DIR (default /var/backups/vellora)
// and keeps the newest 30. The admin can start one and download them from the
// portal, to keep a copy off the server.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { uploadsRoot } = require("./homework");
const { ValidationError } = require("./students");

const KEEP = 30;
const JOB = "nightly-backup";
const FROM_HOUR = 2;
const UNTIL_HOUR = 6;
const TIME_ZONE = "Asia/Kolkata";
const FILE_PATTERN = /^vellora-\d{4}-\d{2}-\d{2}_\d{4}\.tar\.gz$/;

let running = null;
let lastError = null;

const backupDir = (env = process.env) => path.resolve(env.BACKUP_DIR
  || (process.platform === "win32" ? path.join(os.homedir(), "vellora-backups") : "/var/backups/vellora"));

// { date: "2026-12-21", hour: 2, stamp: "2026-12-21_0200" } in India time.
function indiaClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((part) => [part.type, part.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, hour: Number(parts.hour), stamp: `${date}_${parts.hour}${parts.minute}` };
}

// Runs a program; resolves when it exits with 0, else rejects with its error output.
function run(command, args, { env, stdoutFile } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["ignore", stdoutFile ? "pipe" : "ignore", "pipe"] });
    let stderr = "";
    let out = null;
    if (stdoutFile) {
      out = fs.createWriteStream(stdoutFile, { mode: 0o600 });
      child.stdout.pipe(out);
    }
    child.stderr.on("data", (chunk) => { stderr += chunk.toString().slice(0, 2000); });
    child.on("error", (error) => reject(new Error(`${path.basename(command)} could not start: ${error.message}`)));
    child.on("close", (code) => {
      const finish = () => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} failed (${code}): ${stderr.trim().slice(0, 500)}`)));
      if (out) out.end(finish); else finish();
    });
  });
}

async function makeBackup(env = process.env, now = new Date()) {
  const dir = backupDir(env);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `vellora-${indiaClock(now).stamp}.tar.gz`);
  const work = await fsp.mkdtemp(path.join(dir, ".work-"));
  try {
    const dump = path.join(work, "vellora_db.sql");
    const args = ["--single-transaction", "--no-tablespaces", "--skip-triggers", "-u", env.DB_USER || "", "-h", env.DB_HOST || "localhost"];
    if (env.DB_PORT) args.push("-P", String(env.DB_PORT));
    args.push(env.DB_NAME || "vellora_db");
    await run(env.MYSQLDUMP_PATH || "mysqldump", args, { env: { MYSQL_PWD: env.DB_PASSWORD || "" }, stdoutFile: dump });
    const tarArgs = ["-czf", file, "-C", work, "vellora_db.sql"];
    const uploads = uploadsRoot();
    if (fs.existsSync(uploads)) tarArgs.push("-C", path.dirname(uploads), path.basename(uploads));
    await run(env.TAR_PATH || "tar", tarArgs);
    await fsp.chmod(file, 0o600).catch(() => {});
  } catch (error) {
    await fsp.rm(file, { force: true }).catch(() => {});
    throw error;
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
  await prune(dir);
  const stat = await fsp.stat(file);
  return { name: path.basename(file), size: stat.size, createdAt: stat.mtime.toISOString() };
}

// Keeps the newest KEEP backups.
async function prune(dir) {
  const names = (await fsp.readdir(dir)).filter((name) => FILE_PATTERN.test(name)).sort().reverse();
  for (const name of names.slice(KEEP)) await fsp.rm(path.join(dir, name), { force: true });
}

// Starts a backup unless one is running; resolves with the new backup.
async function backupNow(env = process.env) {
  if (running) throw new ValidationError("A backup is already running. Please wait a minute.");
  running = makeBackup(env);
  try {
    const result = await running;
    lastError = null;
    return result;
  } catch (error) {
    lastError = { message: error.message, at: new Date().toISOString() };
    throw error;
  } finally {
    running = null;
  }
}

async function list(env = process.env) {
  const dir = backupDir(env);
  let names = [];
  try {
    names = (await fsp.readdir(dir)).filter((name) => FILE_PATTERN.test(name)).sort().reverse();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const backups = [];
  for (const name of names) {
    const stat = await fsp.stat(path.join(dir, name));
    backups.push({ name, size: stat.size, createdAt: stat.mtime.toISOString() });
  }
  return { backups, keep: KEEP, folder: dir, running: Boolean(running), lastError };
}

// The full path of a backup file by name, or null.
function filePath(name, env = process.env) {
  if (typeof name !== "string" || !FILE_PATTERN.test(name)) return null;
  const file = path.join(backupDir(env), name);
  return fs.existsSync(file) ? file : null;
}

// The 2 AM backup, once a day; the day is claimed in scheduled_runs first.
async function tick(pool, now = new Date()) {
  const { date, hour } = indiaClock(now);
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return null;
  const [claim] = await pool.query("INSERT IGNORE INTO scheduled_runs (job, run_date) VALUES (?, ?)", [JOB, date]);
  if (claim.affectedRows !== 1) return null;
  const result = await backupNow();
  console.log(`Backup ${date}: ${result.name} (${Math.round(result.size / 1024)} KB)`);
  return result;
}

function start(getPool, { intervalMs = 5 * 60_000 } = {}) {
  const runTick = () => {
    const pool = getPool();
    if (!pool) return;
    tick(pool).catch((error) => console.error("Backup failed:", error.message));
  };
  const timer = setInterval(runTick, intervalMs);
  timer.unref?.();
  return timer;
}

module.exports = { KEEP, FILE_PATTERN, backupDir, indiaClock, backupNow, list, filePath, prune, tick, start };
