const assert = require("node:assert/strict");
const test = require("node:test");
const records = require("../records");
const staffApp = require("../staff-app");
const parents = require("../parents");
const marks = require("../marks");
const { ValidationError } = require("../students");

// Pool answering portal_staff / portal_records / portal_students lookups.
const fakePool = ({ staffRow = { id: "st1", data: JSON.stringify({ name: "Asha", empId: "E1", baseSalary: 26000 }) }, recordRows = {}, studentRows = [] } = {}) => {
  const calls = [];
  const pool = {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT id, data FROM portal_staff")) return [staffRow ? [staffRow] : []];
      if (sql.startsWith("SELECT data FROM portal_records")) {
        const rows = (recordRows[params[0]] || []).filter((r) => {
          if (sql.includes("staff_id = ?") && records.indexFields(params[0], r).staffId !== params[1]) return false;
          const date = records.indexFields(params[0], r).date;
          if (sql.includes("record_date >= ?") && !(date >= params[2])) return false;
          if (sql.includes("record_date <= ?") && !(date <= params[sql.includes("record_date >= ?") ? 3 : 2])) return false;
          return true;
        });
        return [rows.map((r) => ({ data: JSON.stringify(r) }))];
      }
      if (sql.startsWith("SELECT id FROM portal_students")) return [studentRows];
      return [{ affectedRows: 1 }];
    },
    getConnection: async () => ({ ...pool, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} }),
  };
  return pool;
};
const teacher = { id: "u1", role: "teacher", assigned_class: "Nursery" };
const NOON_IST = new Date("2026-12-21T06:30:00Z");

test("indexFields copies staff, student and date out of records", () => {
  assert.deepEqual(records.indexFields("attendance", { entityId: "st1", date: "2026-12-01" }), { staffId: "st1", studentId: null, date: "2026-12-01" });
  assert.deepEqual(records.indexFields("leaves", { entityId: "st1", startDate: "2026-12-03" }), { staffId: "st1", studentId: null, date: "2026-12-03" });
  assert.deepEqual(records.indexFields("receipts", { studentId: "s1", paidDate: "2026-06-05" }), { staffId: null, studentId: "s1", date: "2026-06-05" });
  assert.deepEqual(records.indexFields("rents", { month: "2026-10" }), { staffId: null, studentId: null, date: "2026-10-01" });
  assert.deepEqual(records.indexFields("holidays", { date: "not a date" }), { staffId: null, studentId: null, date: null });
});

test("records batch refuses unknown collections, non-admins and bad ids", async () => {
  const admin = { id: "a", role: "admin" };
  await assert.rejects(records.applyBatch(fakePool(), admin, "users", {}), ValidationError);
  await assert.rejects(records.applyBatch(fakePool(), teacher, "leaves", {}), /Only an administrator/);
  await assert.rejects(records.applyBatch(fakePool(), admin, "leaves", { upsert: [{ id: "bad id" }] }), /invalid id/);
  assert.deepEqual(await records.list(fakePool(), teacher, "leaves"), []);
});

// The school gate, and a point about 1 km away.
const AT_SCHOOL = { latitude: 18.47625, longitude: 73.93175, accuracy: 12 };
const FAR_AWAY = { latitude: 18.4851, longitude: 73.9317, accuracy: 12 };

test("punch in marks today (India time) once, with the portal's id format, at school only", async () => {
  const pool = fakePool();
  await assert.rejects(staffApp.checkIn(pool, teacher, {}, NOON_IST), /Your location is needed/);
  await assert.rejects(staffApp.checkIn(pool, teacher, FAR_AWAY, NOON_IST), /about 9\d\d m from school.*within 150 m/);
  await assert.rejects(staffApp.checkIn(pool, teacher, { ...AT_SCHOOL, mocked: true }, NOON_IST), /fake-location/);
  const first = await staffApp.checkIn(pool, teacher, AT_SCHOOL, NOON_IST);
  assert.equal(first.alreadyMarked, false);
  assert.equal(first.record.id, "att_st1_2026-12-21");
  assert.equal(first.record.status, "Present");
  assert.ok(first.record.checkInDistance < 20);
  const insert = pool.calls.find((c) => c.sql.startsWith("INSERT INTO portal_records"));
  assert.deepEqual(insert.params.slice(0, 5), ["attendance", "att_st1_2026-12-21", "st1", null, "2026-12-21"]);

  const again = await staffApp.checkIn(fakePool({ recordRows: { attendance: [first.record] } }), teacher, AT_SCHOOL, NOON_IST);
  assert.equal(again.alreadyMarked, true);
  assert.equal(staffApp.todayIso(new Date("2026-12-21T20:00:00Z")), "2026-12-22");
});

test("punch out needs a punch in first, at school, once", async () => {
  const EVENING_IST = new Date("2026-12-21T11:45:00Z");
  await assert.rejects(staffApp.checkOut(fakePool(), teacher, AT_SCHOOL, EVENING_IST), /Punch in first/);
  const punchedIn = { id: "att_st1_2026-12-21", date: "2026-12-21", entityId: "st1", entityType: "Staff", status: "Present", checkInTime: "09:02 am" };
  const pool = fakePool({ recordRows: { attendance: [punchedIn] } });
  await assert.rejects(staffApp.checkOut(pool, teacher, FAR_AWAY, EVENING_IST), /from school/);
  const out = await staffApp.checkOut(pool, teacher, AT_SCHOOL, EVENING_IST);
  assert.equal(out.alreadyMarked, false);
  assert.equal(out.record.checkInTime, "09:02 am");
  assert.match(out.record.checkOutTime, /05:15/i);
  const done = await staffApp.checkOut(fakePool({ recordRows: { attendance: [out.record] } }), teacher, AT_SCHOOL, EVENING_IST);
  assert.equal(done.alreadyMarked, true);
});

test("the school location comes from .env, with the plus code as default", () => {
  assert.deepEqual(staffApp.schoolLocation({}), { lat: 18.4761875, lng: 73.9316875, radius: 150 });
  assert.deepEqual(staffApp.schoolLocation({ SCHOOL_LAT: "18.5", SCHOOL_LNG: "73.9", SCHOOL_RADIUS_M: "200" }), { lat: 18.5, lng: 73.9, radius: 200 });
  assert.equal(Math.round(staffApp.distanceMeters({ lat: 18.4761875, lng: 73.9316875 }, { lat: 18.4851, lng: 73.9316875 })), 991);
});

test("staff without a staff record get a clear not-found error", async () => {
  await assert.rejects(staffApp.profile(fakePool({ staffRow: null }), teacher), staffApp.NotFoundError);
});

test("leave requests are validated and saved as pending", async () => {
  const ok = await staffApp.requestLeave(fakePool(), teacher, { type: "Sick", startDate: "2026-12-22", endDate: "2026-12-24", reason: "Fever" }, NOON_IST);
  assert.equal(ok.leave.days, 3);
  assert.equal(ok.leave.status, "Pending");
  assert.equal(ok.leave.entityId, "st1");
  assert.match(ok.leave.id, /^leave_\d{13}_[a-z0-9]{5}$/);
  const bad = [
    [{ type: "Holiday", startDate: "2026-12-22", reason: "x" }, /Leave type/],
    [{ type: "Sick", startDate: "2026-12-24", endDate: "2026-12-22", reason: "x" }, /before the start/],
    [{ type: "Sick", startDate: "2026-10-01", reason: "x" }, /more than 30 days ago/],
    [{ type: "Sick", startDate: "2026-12-22", reason: " " }, /reason/],
    [{ type: "Sick", startDate: "2026-12-22", endDate: "2027-03-22", reason: "x" }, /at most 60 days/],
  ];
  for (const [body, message] of bad) await assert.rejects(staffApp.requestLeave(fakePool(), teacher, body, NOON_IST), message);
});

test("only your own pending leave can be withdrawn", async () => {
  const pending = { id: "leave_1", entityId: "st1", status: "Pending" };
  const pool = fakePool({ recordRows: { leaves: [pending, { id: "leave_2", entityId: "st1", status: "Approved" }, { id: "leave_3", entityId: "other", status: "Pending" }] } });
  pool.query = ((original) => async (sql, params) => {
    if (sql.startsWith("SELECT data FROM portal_records WHERE collection = ? AND id = ?")) {
      const all = [pending, { id: "leave_2", entityId: "st1", status: "Approved" }, { id: "leave_3", entityId: "other", status: "Pending" }];
      const found = all.find((r) => r.id === params[1]);
      return [found ? [{ data: JSON.stringify(found) }] : []];
    }
    return original(sql, params);
  })(pool.query);
  assert.deepEqual(await staffApp.cancelLeave(pool, teacher, "leave_1"), { cancelled: true });
  await assert.rejects(staffApp.cancelLeave(pool, teacher, "leave_2"), /Only a pending/);
  await assert.rejects(staffApp.cancelLeave(pool, teacher, "leave_3"), staffApp.NotFoundError);
});

test("payroll follows the portal's formula", async () => {
  const attendance = [
    ...Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, entityId: "st1", date: `2026-11-${String(i + 1).padStart(2, "0")}`, status: "Present" })),
    { id: "h1", entityId: "st1", date: "2026-11-25", status: "Half-Day" },
    { id: "x", entityId: "st1", date: "2026-12-01", status: "Present" },
  ];
  const leaves = [{ id: "l1", entityId: "st1", startDate: "2026-11-26", days: 2, status: "Approved" }];
  const pool = fakePool({ recordRows: { attendance, leaves } });
  const result = await staffApp.payroll(pool, { id: "st1", baseSalary: 26000 }, "2026-11");
  assert.equal(result.presentDays, 21); // 20.5 rounded
  assert.equal(result.paidLeaves, 2);
  assert.equal(result.calculatedSalary, 21000);
  assert.equal(result.deductions, 5000);
});

test("payslips are listed only for months the office paid, old and new style", async () => {
  const expenses = [
    { id: "e1", title: "Staff Salary: Asha (E1) - 2026-10", amount: 20000, date: "2026-11-01" },
    { id: "e2", title: "Salary", staffId: "st1", month: "2026-11", amount: 21000, date: "2026-12-01" },
    { id: "e3", title: "Staff Salary: Someone (E9) - 2026-11", amount: 5 },
  ];
  const { documents } = await staffApp.documents(fakePool({ recordRows: { expenses } }), teacher);
  assert.deepEqual(documents.map((d) => d.id), ["offer-letter", "payslip-2026-11", "payslip-2026-10"]);
  await assert.rejects(staffApp.documentData(fakePool({ recordRows: { expenses } }), teacher, "payslip-2026-09"), /No salary payment/);
});

test("fee summary uses the paid amounts the office recorded", () => {
  const summary = parents.feeSummary({ feeSlots: {
    kit: { name: "1. Kit", amount: 4000, paidAmount: 4000, status: "Paid", paidDate: "2026-06-05" },
    installment1: { name: "2. 1st Installment", amount: 10000, paidAmount: 2500 },
    installment2: { name: "3. 2nd Installment", amount: 10000 },
  } });
  assert.deepEqual(summary.slots.map((s) => s.status), ["Paid", "Partial", "Pending"]);
  assert.deepEqual([summary.total, summary.paid, summary.pending], [24000, 6500, 17500]);
  assert.match(parents.generatePassword(), /^Vel@[a-z2-9]{12}$/);
});

test("both parents see the child; passwords for parent 1 or parent 2", async () => {
  const child = { id: "s1", name: "Asha", parentName: "Ravi", parentsMobile: "9811111111", parent2Name: "Meera", parent2Mobile: "+91 98222 22222" };
  const calls = [];
  const pool = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT data, parent_mobile, parent_mobile_2 FROM portal_students")) {
        return [[{ data: JSON.stringify(child), parent_mobile: "9811111111", parent_mobile_2: "9822222222" }]];
      }
      if (sql.startsWith("SELECT id, role, full_name FROM users")) return [[]];
      return [{ affectedRows: 1 }];
    },
  };
  for (const mobile of ["9811111111", "9822222222"]) {
    assert.equal((await parents.ownChild(pool, { role: "parent", mobile }, "s1")).id, "s1");
  }
  await assert.rejects(parents.ownChild(pool, { role: "parent", mobile: "9833333333" }, "s1"), parents.NotFoundError);

  const admin = { id: "a", role: "admin" };
  const second = await parents.issuePassword(pool, admin, { studentId: "s1", parent: 2 });
  assert.equal(second.mobile, "9822222222");
  const insert = calls.find((c) => c.sql.startsWith("INSERT INTO users"));
  assert.equal(insert.params[2], "Meera");
  assert.equal((await parents.issuePassword(pool, admin, { studentId: "s1" })).mobile, "9811111111");
  await assert.rejects(parents.issuePassword(pool, admin, { studentId: "s1", parent: 3 }), /1 or 2/);
});

test("parent login status for the office: admins only, no passwords", async () => {
  const pool = { query: async () => [[{ mobile: "9811111111", is_active: 1, must_change_password: 0, last_login_at: "2026-12-21 10:00:00", password_hash: "secret" }]] };
  await assert.rejects(parents.accounts(pool, { role: "teacher" }), /Only an administrator/);
  const { accounts } = await parents.accounts(pool, { role: "admin" });
  assert.deepEqual(accounts, { "9811111111": { active: true, mustChangePassword: false, lastLoginAt: "2026-12-21 10:00:00" } });
});

test("UPI payee comes from .env and must look like a UPI ID", () => {
  assert.equal(parents.upiPayee({}), null);
  assert.equal(parents.upiPayee({ SCHOOL_UPI_ID: "9876543210" }), null);
  assert.equal(parents.upiPayee({ SCHOOL_UPI_ID: "bad id@ybl" }), null);
  assert.deepEqual(parents.upiPayee({ SCHOOL_UPI_ID: " vellora.school@okaxis " }), { upiId: "vellora.school@okaxis", payeeName: "Vellora Preschool" });
  assert.deepEqual(parents.upiPayee({ SCHOOL_UPI_ID: "9876543210@ybl", SCHOOL_UPI_NAME: "Vellora <School>" }), { upiId: "9876543210@ybl", payeeName: "Vellora School" });
});

test("marks: teachers only, own class only, sane numbers", async () => {
  const entry = { studentId: "s1", subject: "Maths", marks: 18, maxMarks: 20 };
  await assert.rejects(marks.save(fakePool(), { id: "p", role: "parent" }, { exam: "Term 1", entries: [entry] }), /Only teachers/);
  await assert.rejects(marks.save(fakePool(), { ...teacher, assigned_class: null }, { exam: "Term 1", entries: [entry] }), /no class/);
  await assert.rejects(marks.save(fakePool({ studentRows: [] }), teacher, { exam: "Term 1", entries: [entry] }), /own class/);
  await assert.rejects(marks.save(fakePool({ studentRows: [{ id: "s1" }] }), teacher, { exam: "Term 1", entries: [{ ...entry, marks: 25 }] }), /more than the maximum/);
  await assert.rejects(marks.save(fakePool({ studentRows: [{ id: "s1" }] }), teacher, { exam: " ", entries: [entry] }), /Choose exam/);
  const pool = fakePool({ studentRows: [{ id: "s1" }] });
  const result = await marks.save(pool, teacher, { exam: "Term 1", entries: [entry, { studentId: "s1", subject: "EVS", marks: "" }] });
  assert.deepEqual(result, { saved: 1, removed: 1 });
});
