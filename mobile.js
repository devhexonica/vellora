// Sign-in for the Vellora mobile app: teachers, other staff and (later)
// parents log in with their mobile number and password and receive a bearer
// token. Administrators sign in on the website only.
const auth = require("./auth");
const passwords = require("./password");
const { normalizeMobile } = require("./staff");

const MOBILE_ROLES = ["principal", "teacher", "assistant_teacher", "staff", "parent"];
const MIN_MOBILE_PASSWORD_LENGTH = 8;

class MobileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const publicUser = (user) => ({
  id: user.id,
  name: user.full_name,
  mobile: user.mobile,
  role: user.role,
  assignedClass: user.assigned_class || null,
  mustChangePassword: Boolean(user.must_change_password),
});

// Returns { token, user }. Throws MobileError(401) for any wrong number or
// password, without revealing which. The caller rate-limits attempts.
async function login(pool, body) {
  const mobile = normalizeMobile(body?.mobile);
  const password = String(body?.password ?? "");
  if (!password) throw new MobileError(400, "Mobile number and password are required");
  const [rows] = mobile
    ? await pool.query(
      "SELECT id, mobile, role, full_name, assigned_class, must_change_password, password_hash FROM users WHERE mobile = ? AND is_active = TRUE LIMIT 1",
      [mobile]
    )
    : [[]];
  const account = rows.find((row) => MOBILE_ROLES.includes(row.role));
  const valid = await passwords.verifyPassword(password, account ? account.password_hash : null);
  if (!account || !valid) throw new MobileError(401, "Wrong mobile number or password");
  if (passwords.needsRehash(account.password_hash)) {
    await pool.query("UPDATE users SET password_hash = ? WHERE id = ?", [await passwords.hashPassword(password), account.id]);
  }
  const token = await auth.createSession(pool, account.id, auth.MOBILE_SESSION_TTL_SECONDS);
  await pool.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [account.id]);
  return { token, user: publicUser(account) };
}

// Changes the signed-in user's password. Other sessions of the user end.
async function changePassword(pool, request, user, body) {
  const currentPassword = String(body?.currentPassword ?? "");
  const newPassword = String(body?.newPassword ?? "");
  if (newPassword.length < MIN_MOBILE_PASSWORD_LENGTH || newPassword.length > passwords.MAX_PASSWORD_LENGTH) {
    throw new MobileError(400, `The new password must be at least ${MIN_MOBILE_PASSWORD_LENGTH} characters`);
  }
  if (newPassword === currentPassword) throw new MobileError(400, "Choose a password different from the current one");
  const [rows] = await pool.query("SELECT password_hash FROM users WHERE id = ? LIMIT 1", [user.id]);
  if (!rows[0] || !(await passwords.verifyPassword(currentPassword, rows[0].password_hash))) {
    throw new MobileError(401, "The current password is wrong");
  }
  await pool.query("UPDATE users SET password_hash = ?, must_change_password = FALSE WHERE id = ?", [
    await passwords.hashPassword(newPassword),
    user.id,
  ]);
  await auth.destroyOtherSessions(pool, request, user.id);
  return { user: publicUser({ ...user, must_change_password: false }) };
}

module.exports = {
  MOBILE_ROLES,
  MIN_MOBILE_PASSWORD_LENGTH,
  MobileError,
  publicUser,
  login,
  changePassword,
};
