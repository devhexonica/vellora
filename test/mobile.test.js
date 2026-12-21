const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const mobile = require("../mobile");
const auth = require("../auth");
const passwords = require("../password");

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

// Fake pool answering the account lookups mobile.js makes.
const fakePool = (accounts) => {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT id, mobile")) return [accounts.filter((a) => a.mobile === params[0])];
      if (sql.startsWith("SELECT password_hash")) return [accounts.filter((a) => a.id === params[0])];
      return [{ affectedRows: 1 }];
    },
  };
};

let teacher;
test.before(async () => {
  teacher = {
    id: "u1", mobile: "9876543210", role: "teacher", full_name: "Asha", assigned_class: "Nursery",
    must_change_password: 1, password_hash: await passwords.hashPassword("Temp-pass-1"),
  };
});

test("login with mobile number and password returns a 30-day bearer token", async () => {
  const pool = fakePool([teacher]);
  const result = await mobile.login(pool, { mobile: "+91 98765 43210", password: "Temp-pass-1" });
  assert.deepEqual(result.user, { id: "u1", name: "Asha", mobile: "9876543210", role: "teacher", assignedClass: "Nursery", mustChangePassword: true });
  const insert = pool.calls.find((call) => call.sql.startsWith("INSERT INTO sessions"));
  assert.deepEqual(insert.params, ["u1", sha256(result.token), auth.MOBILE_SESSION_TTL_SECONDS]);
  assert.ok(!JSON.stringify(result).includes("scrypt"));
});

test("wrong password, unknown number and website-only roles all get the same 401", async () => {
  const admin = { ...teacher, id: "u9", mobile: "9000000000", role: "admin" };
  const pool = fakePool([teacher, admin]);
  for (const body of [
    { mobile: "9876543210", password: "wrong-password" },
    { mobile: "9111111111", password: "Temp-pass-1" },
    { mobile: "not a number", password: "Temp-pass-1" },
    { mobile: "9000000000", password: "Temp-pass-1" },
  ]) {
    await assert.rejects(mobile.login(pool, body), (error) => error.status === 401 && error.message === "Wrong mobile number or password");
  }
  assert.ok(!pool.calls.some((call) => call.sql.startsWith("INSERT INTO sessions")));
  await assert.rejects(mobile.login(pool, { mobile: "9876543210" }), (error) => error.status === 400);
});

test("an account with no password issued yet cannot log in", async () => {
  const pool = fakePool([{ ...teacher, password_hash: "!" }]);
  await assert.rejects(mobile.login(pool, { mobile: "9876543210", password: "!" }), (error) => error.status === 401);
});

test("changing the password clears the change requirement and ends other sessions", async () => {
  const pool = fakePool([teacher]);
  const request = { headers: { authorization: `Bearer ${"t".repeat(43)}` } };
  const result = await mobile.changePassword(pool, request, teacher, { currentPassword: "Temp-pass-1", newPassword: "my-new-secret" });
  assert.equal(result.user.mustChangePassword, false);
  const update = pool.calls.find((call) => call.sql.startsWith("UPDATE users SET password_hash"));
  assert.match(update.sql, /must_change_password = FALSE/);
  assert.ok(await passwords.verifyPassword("my-new-secret", update.params[0]));
  const others = pool.calls.find((call) => call.sql.startsWith("DELETE FROM sessions"));
  assert.deepEqual(others.params, ["u1", sha256("t".repeat(43))]);
});

test("password change refuses a wrong current password, a short one or the same one", async () => {
  const pool = fakePool([teacher]);
  const request = { headers: {} };
  const cases = [
    [{ currentPassword: "nope", newPassword: "my-new-secret" }, 401],
    [{ currentPassword: "Temp-pass-1", newPassword: "short" }, 400],
    [{ currentPassword: "Temp-pass-1", newPassword: "Temp-pass-1" }, 400],
  ];
  for (const [body, status] of cases) {
    await assert.rejects(mobile.changePassword(pool, request, teacher, body), (error) => error.status === status);
  }
  assert.ok(!pool.calls.some((call) => call.sql.startsWith("UPDATE")));
});
