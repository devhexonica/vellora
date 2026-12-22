const test = require("node:test");
const assert = require("node:assert/strict");
const logins = require("../logins");

const principal = { id: "u-principal", role: "principal" };

// A pool that answers each query from a function of (sql, params).
function fakePool(answer) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return [answer(sql, params) || []];
    },
  };
}

test("the list has each parent once, with all their children, and staff", async () => {
  const pool = fakePool((sql) => {
    if (sql.startsWith("SELECT data FROM portal_students")) {
      return [
        { data: JSON.stringify({ id: "s1", name: "Asha", className: "Nursery", parentName: "Ravi", parentsMobile: "+91 98111 11111", parent2Name: "Meera", parent2Mobile: "9822222222" }) },
        { data: JSON.stringify({ id: "s2", name: "Kabir", className: "Jr.KG", parentName: "Ravi", parentsMobile: "9811111111" }) },
        { data: JSON.stringify({ id: "s3", name: "Tara", className: "Playgroup", parentName: "Sana", parentsMobile: "9833333333" }) },
      ];
    }
    if (sql.startsWith("SELECT mobile, full_name")) {
      return [
        { mobile: "9811111111", role: "parent", is_active: 1, must_change_password: 0, password_hash: "x" },
        { mobile: "9822222222", role: "parent", is_active: 1, must_change_password: 1, password_hash: "x" },
        { mobile: "9833333333", role: "teacher", is_active: 1, must_change_password: 0, password_hash: "x" },
      ];
    }
    if (sql.startsWith("SELECT ps.id")) {
      return [
        { id: "st1", name: "Sana", data: JSON.stringify({ designation: "Class Teacher", assignedClass: "Playgroup" }), user_id: "u-sana", mobile: "9833333333", is_active: 1, must_change_password: 1, password_hash: "x" },
        { id: "st2", name: "Noor", data: "{}", user_id: null, mobile: null },
        { id: "st3", name: "Head", data: "{}", user_id: "u-principal", mobile: "9844444444", is_active: 1, must_change_password: 0, password_hash: "x" },
      ];
    }
    return [];
  });
  const { parents, staff } = await logins.list(pool, principal);
  const ravi = parents.find((entry) => entry.mobile === "9811111111");
  assert.deepEqual(ravi.children.map((child) => child.name), ["Asha", "Kabir"]);
  assert.equal(ravi.status, "set");
  assert.deepEqual({ studentId: ravi.studentId, parent: ravi.parent }, { studentId: "s1", parent: 1 });
  assert.equal(parents.find((entry) => entry.mobile === "9822222222").status, "issued");
  assert.equal(parents.find((entry) => entry.mobile === "9833333333").status, "staff");
  assert.equal(parents.length, 3);
  assert.deepEqual(staff.map((member) => member.status), ["issued", "nomobile", "set"]);
  assert.equal(staff[2].self, true);
});

test("only the office can see app logins", async () => {
  await assert.rejects(logins.list(fakePool(() => []), { id: "t", role: "teacher" }), /Only the principal/);
});

test("a new staff password is hashed, must be changed and signs them out", async () => {
  const pool = fakePool((sql) => (sql.startsWith("SELECT ps.name")
    ? [{ name: "Sana", id: "u-sana", mobile: "9833333333", role: "teacher", is_active: 1 }]
    : []));
  const result = await logins.issueStaffPassword(pool, principal, "st1");
  assert.equal(result.mobile, "9833333333");
  assert.match(result.password, /^Vel@.{12}$/);
  const update = pool.calls.find((call) => call.sql.startsWith("UPDATE users"));
  assert.notEqual(update.params[0], result.password);
  assert.match(update.sql, /must_change_password = TRUE/);
  assert.deepEqual(update.params.slice(1), ["u-sana"]);
  assert.ok(pool.calls.some((call) => call.sql.startsWith("DELETE FROM sessions") && call.params[0] === "u-sana"));
});

test("a staff password is refused without a login, for yourself, for admins and when switched off", async () => {
  const pool = (row) => fakePool((sql) => (sql.startsWith("SELECT ps.name") ? (row ? [row] : []) : []));
  await assert.rejects(logins.issueStaffPassword(pool(null), principal, "st9"), logins.NotFoundError);
  await assert.rejects(logins.issueStaffPassword(pool({ name: "Noor", id: null, mobile: null }), principal, "st2"), /no app login/);
  await assert.rejects(logins.issueStaffPassword(pool({ name: "Head", id: "u-principal", mobile: "9844444444", role: "principal", is_active: 1 }), principal, "st3"), /your own password/);
  await assert.rejects(logins.issueStaffPassword(pool({ name: "Boss", id: "u-a", mobile: "9855555555", role: "admin", is_active: 1 }), principal, "st4"), /administrator/);
  await assert.rejects(logins.issueStaffPassword(pool({ name: "Left", id: "u-l", mobile: "9866666666", role: "teacher", is_active: 0 }), principal, "st5"), /switched off/);
  await assert.rejects(logins.issueStaffPassword(pool(null), principal, "bad id!"), logins.NotFoundError);
});
