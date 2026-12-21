// Sets the login password of a user in vellora_db.
//
//   npm run set-password -- <email>              prompts for the password
//   npm run set-password -- <email> --generate   generates one and prints it
//   npm run set-password -- <mobile number>      the same for a mobile-app
//                                                account (temporary password)
//
// Changing a password signs the user out of every existing session.
const crypto = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const db = require("../db");
const passwords = require("../password");
const { normalizeMobile } = require("../staff");
const { MIN_MOBILE_PASSWORD_LENGTH } = require("../mobile");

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
  const login = args.find((arg) => !arg.startsWith("--"))?.trim().toLowerCase();
  if (!login) {
    throw new Error("Usage: npm run set-password -- <email or mobile number> [--generate]");
  }
  // An app account (no @) is looked up by mobile number; it must then choose
  // its own password at its next sign-in, as with one the admin issues.
  const byMobile = !login.includes("@");
  const mobile = byMobile ? normalizeMobile(login) : null;
  if (byMobile && !mobile) throw new Error(`${login} is neither an email address nor a 10-digit mobile number.`);

  const pool = db.getPool();
  if (!pool) throw new Error("Set DB_HOST, DB_USER and DB_NAME in .env first.");
  try {
    const [rows] = byMobile
      ? await pool.query("SELECT id, email, mobile, role FROM users WHERE mobile = ? LIMIT 1", [mobile])
      : await pool.query("SELECT id, email, mobile, role FROM users WHERE LOWER(email) = ? LIMIT 1", [login]);
    if (!rows.length) throw new Error(`No user with ${byMobile ? "mobile number" : "email"} ${byMobile ? mobile : login} exists in ${process.env.DB_NAME}.`);
    const user = rows[0];

    const { password, generated } = await choosePassword(generate);
    const minimum = byMobile ? MIN_MOBILE_PASSWORD_LENGTH : passwords.MIN_PASSWORD_LENGTH;
    if (password.length < minimum) {
      throw new Error(`Passwords must be at least ${minimum} characters.`);
    }
    if (password.length > passwords.MAX_PASSWORD_LENGTH) {
      throw new Error(`Passwords must be at most ${passwords.MAX_PASSWORD_LENGTH} characters.`);
    }

    await pool.query("UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?", [
      await passwords.hashPassword(password),
      byMobile,
      user.id,
    ]);
    await pool.query("DELETE FROM sessions WHERE user_id = ?", [user.id]);

    console.log(`Password set for ${user.email || user.mobile} (${user.role}). Existing sessions were signed out.`);
    if (byMobile) console.log("They will be asked to choose their own password when they next sign in to the app.");
    if (generated) console.log(`Generated password (shown once, store it safely): ${password}`);
  } finally {
    await pool.end();
  }
};

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
