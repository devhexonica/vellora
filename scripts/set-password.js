// Sets the login password of a user in vellora_db.
//
//   npm run set-password -- <email>              prompts for the password
//   npm run set-password -- <email> --generate   generates one and prints it
//
// Changing a password signs the user out of every existing session.
const crypto = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const db = require("../db");
const passwords = require("../password");

const readAllStdin = () => new Promise((resolve, reject) => {
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => { data += chunk; });
  process.stdin.on("end", () => resolve(data.split(/\r?\n/)[0]));
  process.stdin.on("error", reject);
});

// Reads a line from the terminal without echoing it.
const promptHidden = (question) => new Promise((resolve) => {
  const { stdin, stdout } = process;
  let value = "";
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  const finish = () => {
    stdin.setRawMode(false);
    stdin.pause();
    stdin.off("data", onData);
    stdout.write("\n");
    resolve(value);
  };
  const onData = (chunk) => {
    for (const character of chunk) {
      if (character === "\r" || character === "\n") return finish();
      if (character === "\u0003") {
        stdin.setRawMode(false);
        stdout.write("\n");
        process.exit(130);
      }
      if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
      else value += character;
    }
  };
  stdin.on("data", onData);
});

const choosePassword = async (generate) => {
  if (generate) return { password: crypto.randomBytes(18).toString("base64url"), generated: true };
  if (!process.stdin.isTTY) return { password: await readAllStdin(), generated: false };
  const password = await promptHidden("New password: ");
  const confirmation = await promptHidden("Repeat password: ");
  if (password !== confirmation) throw new Error("The passwords do not match.");
  return { password, generated: false };
};

const main = async () => {
  const args = process.argv.slice(2);
  const generate = args.includes("--generate");
  const email = args.find((arg) => !arg.startsWith("--"))?.trim().toLowerCase();
  if (!email) {
    throw new Error("Usage: npm run set-password -- <email> [--generate]");
  }

  const pool = db.getPool();
  if (!pool) throw new Error("Set DB_HOST, DB_USER and DB_NAME in .env first.");
  try {
    const [rows] = await pool.query("SELECT id, email, role FROM users WHERE LOWER(email) = ? LIMIT 1", [email]);
    if (!rows.length) throw new Error(`No user with email ${email} exists in ${process.env.DB_NAME}.`);
    const user = rows[0];

    const { password, generated } = await choosePassword(generate);
    if (password.length < passwords.MIN_PASSWORD_LENGTH) {
      throw new Error(`Passwords must be at least ${passwords.MIN_PASSWORD_LENGTH} characters.`);
    }
    if (password.length > passwords.MAX_PASSWORD_LENGTH) {
      throw new Error(`Passwords must be at most ${passwords.MAX_PASSWORD_LENGTH} characters.`);
    }

    await pool.query("UPDATE users SET password_hash = ? WHERE id = ?", [await passwords.hashPassword(password), user.id]);
    await pool.query("DELETE FROM sessions WHERE user_id = ?", [user.id]);

    console.log(`Password set for ${user.email} (${user.role}). Existing sessions were signed out.`);
    if (generated) console.log(`Generated password (shown once, store it safely): ${password}`);
  } finally {
    await pool.end();
  }
};

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
