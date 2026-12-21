const assert = require("node:assert/strict");
const test = require("node:test");
const staff = require("../staff");
const passwords = require("../password");

const member = (id, extra = {}) => ({
  id, name: `Teacher ${id}`, empId: `E-${id}`, mobile: "98765 43210", assignedClass: "Nursery", status: "Active", ...extra,
});

// Fake pool. The connection answers "SELECT ... FROM portal_staff ps" with
// `linked` (id -> { user_id, role }) and "SELECT user_id" likewise; any
// statement matching failOn throws the given error once per match rule.
const fakePool = ({ linked = {}, listRows = [], failOn = null } = {}) => {
  const calls = [];
  const connection = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (failOn && failOn.test(sql, params)) throw failOn.error;
      if (sql.startsWith("SELECT ps.user_id")) {
        const row = linked[params[0]];
        return [row ? [row] : []];
      }
      if (sql.startsWith("SELECT user_id FROM portal_staff WHERE id = ?")) {
        const row = linked[params[0]];
        return [row ? [{ user_id: row.user_id }] : []];
      }
      if (sql.startsWith("SELECT user_id FROM portal_staff WHERE id IN")) {
        return [params[0].filter((id) => linked[id]).map((id) => ({ user_id: linked[id].user_id }))];
      }
      return [{ affectedRows: 1 }];
    },
    beginTransaction: async () => calls.push({ sql: "BEGIN" }),
    commit: async () => calls.push({ sql: "COMMIT" }),
    rollback: async () => calls.push({ sql: "ROLLBACK" }),
    release: () => calls.push({ sql: "RELEASE" }),
  };
  return {
    calls,
    getConnection: async () => connection,
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [listRows];
    },
  };
};

const admin = { id: "u-admin", role: "admin" };
const find = (pool, prefix) => pool.calls.filter((call) => call.sql.startsWith(prefix));

test("normalizeMobile accepts common Indian formats and rejects the rest", () => {
  assert.equal(staff.normalizeMobile("98765 43210"), "9876543210");
  assert.equal(staff.normalizeMobile("+91-98765-43210"), "9876543210");
  assert.equal(staff.normalizeMobile("09876543210"), "9876543210");
  assert.equal(staff.normalizeMobile(9876543210), "9876543210");
  for (const bad of ["", null, undefined, "12345", "1234567890", "98765432100", "abc"]) {
    assert.equal(staff.normalizeMobile(bad), null, String(bad));
  }
});

test("a new staff member gets a teacher login with no password yet, and no password is stored in the record", async () => {
  const pool = fakePool();
  const result = await staff.applyBatch(pool, admin, { upsert: [member("t1", { password: "secret123", account: { x: 1 } })] });
  assert.deepEqual(result, { saved: 1, deleted: 0, passwordsIssued: 0, warnings: [] });
  const [insertUser] = find(pool, "INSERT INTO users");
  assert.match(insertUser.sql, /'!', TRUE/);
  assert.deepEqual(insertUser.params.slice(1), ["Teacher t1", "9876543210", "teacher", "Nursery", true]);
  const [insertStaff] = find(pool, "INSERT INTO portal_staff");
  assert.equal(insertStaff.params[1], insertUser.params[0]);
  const stored = JSON.parse(insertStaff.params[4]);
  assert.equal(stored.password, undefined);
  assert.equal(stored.account, undefined);
  assert.equal(stored.mobile, "98765 43210");
  assert.ok(!JSON.stringify(pool.calls).includes("secret123"));
});

test("staff without a class get the staff role; inactive staff are switched off and signed out", async () => {
  const pool = fakePool({ linked: { t1: { user_id: "u1", role: "teacher" } } });
  await staff.applyBatch(pool, admin, { upsert: [member("t1", { assignedClass: "", status: "Resigned" })] });
  const [update] = find(pool, "UPDATE users SET full_name");
  assert.deepEqual(update.params, ["Teacher t1", "9876543210", "staff", null, false, "u1"]);
  assert.deepEqual(find(pool, "DELETE FROM sessions")[0].params, ["u1"]);
});

test("an assistant teacher keeps that role while they have a class", async () => {
  const pool = fakePool({ linked: { a1: { user_id: "u2", role: "assistant_teacher" } } });
  await staff.applyBatch(pool, admin, { upsert: [member("a1", { assignedClass: "Jr.KG" })] });
  assert.equal(find(pool, "UPDATE users SET full_name")[0].params[2], "assistant_teacher");
});

test("missing or repeated mobile numbers save the record without a login and warn", async () => {
  const pool = fakePool();
  const result = await staff.applyBatch(pool, admin, {
    upsert: [member("t1"), member("t2"), member("t3", { mobile: "N/A" })],
  });
  assert.equal(result.saved, 3);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /Teacher t2: same mobile number as Teacher t1/);
  assert.match(result.warnings[1], /Teacher t3: no valid 10-digit mobile number/);
  const inserts = find(pool, "INSERT INTO users");
  assert.deepEqual(inserts.map((call) => [call.params[2], call.params[5]]), [["9876543210", true], [null, false], [null, false]]);
});

test("a mobile number taken by another account falls back to no login", async () => {
  const duplicate = Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
  const pool = fakePool({ failOn: { test: (sql, params) => sql.startsWith("INSERT INTO users") && params[2] === "9876543210", error: duplicate } });
  const result = await staff.applyBatch(pool, admin, { upsert: [member("t1")] });
  assert.match(result.warnings[0], /belongs to another account/);
  const inserts = find(pool, "INSERT INTO users");
  assert.equal(inserts.length, 2);
  assert.equal(inserts[1].params[2], null);
  assert.ok(find(pool, "COMMIT").length);
});

test("issued passwords are stored hashed, force a change and end existing sessions", async () => {
  const pool = fakePool({ linked: { t1: { user_id: "u1", role: "teacher" } } });
  const result = await staff.applyBatch(pool, admin, { credentials: [{ id: "t1", password: "Temp-pass-1" }] });
  assert.equal(result.passwordsIssued, 1);
  const [update] = find(pool, "UPDATE users SET password_hash");
  assert.match(update.sql, /must_change_password = TRUE/);
  assert.equal(update.params[1], "u1");
  assert.ok(await passwords.verifyPassword("Temp-pass-1", update.params[0]));
  assert.ok(!JSON.stringify(pool.calls).includes("Temp-pass-1"));
  assert.deepEqual(find(pool, "DELETE FROM sessions")[0].params, ["u1"]);
});

test("removing staff deactivates their login, frees the number and deletes the record", async () => {
  const pool = fakePool({ linked: { t1: { user_id: "u1" } } });
  await staff.applyBatch(pool, admin, { delete: ["t1", "never-synced"] });
  assert.match(find(pool, "UPDATE users SET is_active = FALSE")[0].sql, /mobile = NULL/);
  assert.deepEqual(find(pool, "UPDATE users SET is_active = FALSE")[0].params, [["u1"]]);
  assert.deepEqual(find(pool, "DELETE FROM portal_staff")[0].params, [["t1", "never-synced"]]);
});

test("a password for unknown staff rolls the whole batch back", async () => {
  const pool = fakePool();
  await assert.rejects(
    staff.applyBatch(pool, admin, { upsert: [member("t1")], credentials: [{ id: "ghost", password: "Temp-pass-1" }] }),
    staff.ValidationError
  );
  assert.ok(find(pool, "ROLLBACK").length);
  assert.equal(find(pool, "COMMIT").length, 0);
  assert.equal(pool.calls.at(-1).sql, "RELEASE");
});

test("applyBatch refuses non-admins and invalid input before touching the database", async () => {
  const cases = [
    [{ id: "t", role: "teacher" }, { upsert: [member("t1")] }, /Only an administrator/],
    [admin, { credentials: "x" }, /must be lists/],
    [admin, { upsert: [member("bad id")] }, /invalid id/],
    [admin, { upsert: [member("t1", { name: " " })] }, /needs a name/],
    [admin, { upsert: [member("t1", { notes: "x".repeat(70_000) })] }, /too large/],
    [admin, { credentials: [{ id: "t1", password: "short" }] }, /8 to/],
    [admin, { delete: ["../x"] }, /invalid id/],
  ];
  for (const [user, payload, message] of cases) {
    const pool = fakePool();
    await assert.rejects(staff.applyBatch(pool, user, payload), (error) => error instanceof staff.ValidationError && message.test(error.message));
    assert.equal(pool.calls.length, 0);
  }
});

test("listStaff is for administrators and reports login status without hashes", async () => {
  const pool = fakePool({
    listRows: [{ data: JSON.stringify(member("t1")), mobile: "9876543210", is_active: 1, must_change_password: 1, password_hash: "scrypt$x", last_login_at: null }],
  });
  const [row] = await staff.listStaff(pool, admin);
  assert.deepEqual(row.account, { mobile: "9876543210", active: true, passwordIssued: true, mustChangePassword: true, lastLoginAt: null });
  assert.ok(!JSON.stringify(row).includes("scrypt"));
  assert.deepEqual(await staff.listStaff(pool, { role: "teacher" }), []);
});
