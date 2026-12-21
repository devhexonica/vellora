const assert = require("node:assert/strict");
const test = require("node:test");
const students = require("../students");

const record = (id, className, extra = {}) => ({
  id, name: `Child ${id}`, className, rollNumber: `R-${id}`, parentsMobile: "9800000000",
  feeSlots: { kit: { amount: 4000, paidAmount: 0 } }, totalFees: 4000, totalPaid: 0, pendingFees: 4000, ...extra,
});

// Fake pool: SELECTs return rows filtered like the real queries would.
const fakePool = (stored = []) => {
  const calls = [];
  const connection = {
    calls,
    failOn: null,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (connection.failOn && sql.startsWith(connection.failOn)) throw new Error("db down");
      return [{ affectedRows: 1 }];
    },
    beginTransaction: async () => calls.push({ sql: "BEGIN" }),
    commit: async () => calls.push({ sql: "COMMIT" }),
    rollback: async () => calls.push({ sql: "ROLLBACK" }),
    release: () => calls.push({ sql: "RELEASE" }),
  };
  return {
    connection,
    calls,
    getConnection: async () => connection,
    query: async (sql, params) => {
      calls.push({ sql, params });
      const rows = sql.includes("WHERE class_name = ?") ? stored.filter((s) => s.className === params[0]) : stored;
      return [rows.map((s) => ({ data: JSON.stringify(s) }))];
    },
  };
};

const admin = { id: "u-admin", role: "admin" };
const superadmin = { id: "u-super", role: "superadmin" };
const nurseryTeacher = { id: "u-t1", role: "teacher", assigned_class: "Nursery" };
const assistant = { id: "u-a1", role: "assistant_teacher", assigned_class: "Jr.KG" };
const unassignedTeacher = { id: "u-t2", role: "teacher", assigned_class: null };
const staff = { id: "u-s1", role: "staff" };

const all = [record("s1", "Nursery"), record("s2", "Jr.KG"), record("s3", "Nursery")];

test("admins and superadmins see every student with fees", async () => {
  for (const user of [admin, superadmin]) {
    const list = await students.listStudents(fakePool(all), user);
    assert.deepEqual(list.map((s) => s.id), ["s1", "s2", "s3"]);
    assert.equal(list[0].totalFees, 4000);
  }
});

test("teachers see only their assigned class, without fee details", async () => {
  const pool = fakePool(all);
  const list = await students.listStudents(pool, nurseryTeacher);
  assert.deepEqual(list.map((s) => s.id), ["s1", "s3"]);
  assert.deepEqual(pool.calls[0].params, ["Nursery"]);
  for (const s of list) {
    assert.equal(s.feeSlots, undefined);
    assert.equal(s.totalFees, undefined);
    assert.equal(s.pendingFees, undefined);
    assert.equal(s.parentsMobile, "9800000000");
  }
  assert.deepEqual((await students.listStudents(fakePool(all), assistant)).map((s) => s.id), ["s2"]);
});

test("teachers with no class and other roles see nothing", async () => {
  const pool = fakePool(all);
  assert.deepEqual(await students.listStudents(pool, unassignedTeacher), []);
  assert.deepEqual(await students.listStudents(pool, staff), []);
  assert.deepEqual(await students.listStudents(pool, null), []);
  assert.equal(pool.calls.length, 0);
});

test("applyBatch upserts and deletes in one transaction", async () => {
  const pool = fakePool();
  const result = await students.applyBatch(pool, admin, { upsert: [record("s1", "Nursery"), record("s2", "Sr.KG")], delete: ["old_1"] });
  assert.deepEqual(result, { saved: 2, deleted: 1 });
  const sqls = pool.connection.calls.map((c) => c.sql.split(" ")[0]);
  assert.deepEqual(sqls, ["BEGIN", "INSERT", "INSERT", "DELETE", "COMMIT", "RELEASE"]);
  const insert = pool.connection.calls[1];
  assert.deepEqual(insert.params.slice(0, 6), ["s1", "Nursery", "Child s1", "R-s1", "9800000000", null]);
  assert.deepEqual(JSON.parse(insert.params[6]), record("s1", "Nursery"));
  assert.equal(insert.params[7], "u-admin");
  assert.deepEqual(pool.connection.calls[3].params, [["old_1"]]);
});

test("applyBatch rolls back when the database fails", async () => {
  const pool = fakePool();
  pool.connection.failOn = "DELETE";
  await assert.rejects(students.applyBatch(pool, admin, { upsert: [record("s1", "Nursery")], delete: ["x"] }), /db down/);
  const sqls = pool.connection.calls.map((c) => c.sql.split(" ")[0]);
  assert.ok(sqls.includes("ROLLBACK"));
  assert.ok(!sqls.includes("COMMIT"));
  assert.equal(sqls.at(-1), "RELEASE");
});

test("applyBatch refuses non-admins and invalid input before touching the database", async () => {
  const cases = [
    [nurseryTeacher, { upsert: [record("s1", "Nursery")] }, /Only an administrator/],
    [admin, { upsert: "nope" }, /must be lists/],
    [admin, { upsert: [{ ...record("s1", "Nursery"), id: "bad id!" }] }, /invalid id/],
    [admin, { upsert: [{ ...record("s1", "Nursery"), name: "  " }] }, /needs a name/],
    [admin, { upsert: [{ ...record("s1", "Nursery"), className: 5 }] }, /invalid class/],
    [admin, { upsert: [{ ...record("s1", "Nursery"), notes: "x".repeat(70_000) }] }, /too large/],
    [admin, { delete: ["ok", "../etc"] }, /invalid id/],
    [admin, { upsert: Array.from({ length: 2001 }, (_, i) => record(`s${i}`, "Nursery")) }, /At most 2000/],
  ];
  for (const [user, payload, message] of cases) {
    const pool = fakePool();
    await assert.rejects(students.applyBatch(pool, user, payload), (error) => error instanceof students.ValidationError && message.test(error.message));
    assert.equal(pool.connection.calls.length, 0);
  }
});

test("an empty batch is a no-op that still succeeds", async () => {
  assert.deepEqual(await students.applyBatch(fakePool(), admin, {}), { saved: 0, deleted: 0 });
});
