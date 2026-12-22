// The office in the mobile app, for the principal (and administrators):
// students and their fees, staff attendance, leave requests, holidays and
// reports. Records are written in the staff portal's own format, so the
// portal shows every change (it re-reads attendance, leave, holidays and
// receipts every minute, and students when the page is opened).
const crypto = require("node:crypto");
const records = require("./records");
const students = require("./students");
const staffApp = require("./staff-app");
const { normalizeMobile } = require("./staff");
const { feeSummary } = require("./parents");
const { SLOT_NAMES, dueDates } = require("./fees");

const { ValidationError } = students;
const OFFICE_ROLES = ["superadmin", "admin", "principal"];
// The staff portal's yearly fee per class and slot (rupees).
const CLASS_FEES = {
  Playgroup: { kit: 4200, installment1: 10000, installment2: 10000, installment3: 8000, sportsAnnual: 4000 },
  Nursery: { kit: 4200, installment1: 11000, installment2: 11000, installment3: 9500, sportsAnnual: 5000 },
  "Jr.KG": { kit: 4200, installment1: 12000, installment2: 12000, installment3: 10000, sportsAnnual: 5000 },
  "Sr.KG": { kit: 4200, installment1: 13000, installment2: 13000, installment3: 10500, sportsAnnual: 6000 },
};
const CLASSES = Object.keys(CLASS_FEES);
const PAYMENT_MODES = ["UPI", "Cash", "Card", "Net Banking", "Cheque"];
const ATTENDANCE_STATUSES = ["Present", "Half-Day", "Absent", "On-Leave"];
const HOLIDAY_TYPES = ["Festival", "National", "Term Break", "School Event"];
const GENDERS = ["", "Male", "Female", "Other"];

class NotFoundError extends Error {}

const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can do this");
};
const portalId = (prefix) => `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex").slice(0, 5)}`;
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const money = (value) => Math.round(Number(value) || 0);
const academicYear = (date) => {
  const [year, month] = date.split("-").map(Number);
  return month >= 6 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
};
const officeName = (user) => (user.role === "principal" ? `${user.full_name || "Principal"} (Principal)` : "Admin Accounts Office");

// New fee slots for a class, as the portal creates them.
function feeSlotsFor(className) {
  const fees = CLASS_FEES[className] || CLASS_FEES.Playgroup;
  return Object.fromEntries(Object.entries(SLOT_NAMES).map(([key, name]) => [key, { key, name, amount: fees[key], paidAmount: 0, status: "Pending" }]));
}

const withTotals = (student) => {
  const totalFees = Object.values(student.feeSlots || {}).reduce((sum, slot) => sum + money(slot.amount), 0);
  const totalPaid = Object.values(student.feeSlots || {}).reduce((sum, slot) => sum + money(slot.paidAmount), 0);
  return { ...student, totalFees, totalPaid, pendingFees: Math.max(0, totalFees - totalPaid) };
};

async function allStudents(pool) {
  const [rows] = await pool.query("SELECT data FROM portal_students ORDER BY class_name, roll_number, name");
  return rows.map((row) => (typeof row.data === "string" ? JSON.parse(row.data) : row.data));
}

async function staffRecords(pool) {
  const [rows] = await pool.query("SELECT ps.id, ps.data, u.role, u.is_active FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id ORDER BY ps.name");
  return rows.map((row) => ({ ...(typeof row.data === "string" ? JSON.parse(row.data) : row.data), id: row.id, appRole: row.role || null }));
}

const covers = (record, date) => String(record.startDate || "") <= date && date <= String(record.endDate || record.startDate || "");

// Today at a glance: students and fees by class, staff present, pending leave
// requests, upcoming holidays.
async function summary(pool, user, now = new Date()) {
  assertOffice(user);
  const today = staffApp.todayIso(now);
  const list = await allStudents(pool);
  const classes = new Map(CLASSES.map((name) => [name, { className: name, students: 0, total: 0, paid: 0, pending: 0 }]));
  for (const student of list) {
    const name = student.className || "No class";
    if (!classes.has(name)) classes.set(name, { className: name, students: 0, total: 0, paid: 0, pending: 0 });
    const fees = feeSummary(student);
    const entry = classes.get(name);
    entry.students += 1;
    entry.total += fees.total;
    entry.paid += fees.paid;
    entry.pending += fees.pending;
  }
  const byClass = [...classes.values()].filter((entry) => entry.students || CLASSES.includes(entry.className));
  const staff = await staffRecords(pool);
  const attendance = (await records.all(pool, "attendance")).filter((record) => record.date === today);
  const leaves = await records.all(pool, "leaves");
  const holidays = (await records.all(pool, "holidays")).filter((holiday) => String(holiday.endDate || holiday.date || "") >= today)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const statusOf = new Map(attendance.map((record) => [record.entityId, record.status]));
  return {
    today,
    students: {
      total: list.length,
      byClass,
      fees: byClass.reduce((sum, entry) => ({ total: sum.total + entry.total, paid: sum.paid + entry.paid, pending: sum.pending + entry.pending }), { total: 0, paid: 0, pending: 0 }),
    },
    staff: {
      total: staff.length,
      present: staff.filter((member) => ["Present", "Half-Day"].includes(statusOf.get(member.id))).length,
      absent: staff.filter((member) => statusOf.get(member.id) === "Absent").length,
      onLeave: staff.filter((member) => statusOf.get(member.id) === "On-Leave" || leaves.some((leave) => leave.entityId === member.id && leave.status === "Approved" && covers(leave, today))).length,
      notMarked: staff.filter((member) => !statusOf.has(member.id)).length,
    },
    pendingLeaves: leaves.filter((leave) => leave.status === "Pending").length,
    holidays: holidays.slice(0, 5),
  };
}

// Every student with fees, optionally of one class.
async function studentList(pool, user, className = null) {
  assertOffice(user);
  const list = await allStudents(pool);
  return {
    classes: CLASSES,
    students: list.filter((student) => !className || student.className === className).map((student) => {
      const fees = feeSummary(student);
      return {
        ...student,
        fees: { total: fees.total, paid: fees.paid, pending: fees.pending },
      };
    }),
  };
}

async function studentDetail(pool, user, studentId) {
  assertOffice(user);
  const student = await students.getStudent(pool, studentId);
  if (!student) throw new NotFoundError("Student not found");
  const { parentMobileNormalized, parentMobiles, ...record } = student;
  const receipts = await records.forStudent(pool, "receipts", student.id);
  return { student: record, fees: feeSummary(student, await dueDates(pool)), receipts, paymentModes: PAYMENT_MODES };
}

// Adds a student (body without id; fee slots from the class's fees) or
// changes one's details (body.id; fees are left as they are).
async function saveStudent(pool, user, body) {
  assertOffice(user);
  const name = text(body?.name, 200);
  const className = text(body?.className, 40);
  if (!name) throw new ValidationError("Please give the student's name");
  if (!CLASSES.includes(className)) throw new ValidationError(`Class must be one of: ${CLASSES.join(", ")}`);
  const parentsMobile = normalizeMobile(body?.parentsMobile);
  if (!parentsMobile) throw new ValidationError("Parent 1 mobile must be a 10-digit mobile number");
  const parent2Raw = text(body?.parent2Mobile, 20);
  const parent2Mobile = parent2Raw ? normalizeMobile(parent2Raw) : "";
  if (parent2Raw && !parent2Mobile) throw new ValidationError("Parent 2 mobile must be a 10-digit mobile number, or empty");
  if (parent2Mobile && parent2Mobile === parentsMobile) throw new ValidationError("Parent 2 mobile is the same as parent 1");
  const dob = text(body?.dob, 10);
  if (dob && !isIsoDate(dob)) throw new ValidationError("Choose a valid date of birth");
  const gender = text(body?.gender, 10);
  if (!GENDERS.includes(gender)) throw new ValidationError("Gender must be Male, Female or Other");
  const details = {
    name,
    className,
    rollNumber: text(body?.rollNumber, 40),
    parentsMobile,
    dob,
    gender,
    parentName: text(body?.parentName, 140),
    parentEmail: text(body?.parentEmail, 200),
    parent2Name: text(body?.parent2Name, 140),
    parent2Mobile: parent2Mobile || "",
    parent2Email: text(body?.parent2Email, 200),
  };
  if (body?.age !== undefined && body.age !== "") details.age = text(body.age, 20);

  let record;
  if (body?.id) {
    const existing = await students.getStudent(pool, String(body.id));
    if (!existing) throw new NotFoundError("Student not found");
    const { parentMobileNormalized, parentMobiles, ...stored } = existing;
    record = withTotals({ ...stored, ...details });
  } else {
    record = withTotals({ id: portalId("stu"), ...details, feeSlots: feeSlotsFor(className) });
  }
  await students.applyBatch(pool, user, { upsert: [record] });
  return { student: record };
}

async function uniqueReceiptNumber(pool, year) {
  const taken = new Set((await records.all(pool, "receipts")).map((receipt) => receipt.receiptNumber));
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const number = `VEL-${year}-${1000 + crypto.randomInt(9000)}`;
    if (!taken.has(number)) return number;
  }
  return `VEL-${year}-${Date.now().toString().slice(-6)}`;
}

// Records a fee payment for one slot, as the portal's "Collect fee" does:
// the slot's paid amount grows; once it is paid in full it gets a receipt
// number and a receipt record. body: { studentId, slotKey, amount,
// paymentMode, transactionRef, remarks }.
async function recordPayment(pool, user, body, now = new Date()) {
  assertOffice(user);
  const student = await students.getStudent(pool, String(body?.studentId ?? ""));
  if (!student) throw new NotFoundError("Student not found");
  const slotKey = String(body?.slotKey ?? "");
  const slot = student.feeSlots?.[slotKey];
  if (!slot) throw new ValidationError("Choose a fee slot");
  const remaining = money(slot.amount) - money(slot.paidAmount);
  const amount = money(body?.amount);
  if (remaining <= 0) throw new ValidationError(`${slot.name} is already paid`);
  if (amount <= 0) throw new ValidationError("Enter the amount received");
  if (amount > remaining) throw new ValidationError(`At most ₹${remaining} is due for ${slot.name}`);
  const paymentMode = String(body?.paymentMode ?? "");
  if (!PAYMENT_MODES.includes(paymentMode)) throw new ValidationError(`Payment mode must be one of: ${PAYMENT_MODES.join(", ")}`);
  const transactionRef = text(body?.transactionRef, 80);
  const remarks = text(body?.remarks, 200);

  const today = staffApp.todayIso(now);
  const paid = money(slot.paidAmount) + amount;
  const full = paid >= money(slot.amount);
  const receiptNumber = full ? await uniqueReceiptNumber(pool, today.slice(0, 4)) : undefined;
  const feeSlots = {
    ...student.feeSlots,
    [slotKey]: {
      ...slot,
      paidAmount: Math.min(money(slot.amount), paid),
      status: full ? "Paid" : "Partial",
      paidDate: full ? today : slot.paidDate,
      receiptNumber: full ? receiptNumber : slot.receiptNumber,
      paymentMode,
      remarks: remarks || slot.remarks,
    },
  };
  const { parentMobileNormalized, parentMobiles, ...stored } = student;
  const updated = withTotals({ ...stored, feeSlots });
  await students.applyBatch(pool, user, { upsert: [updated] });
  let receipt = null;
  if (full) {
    receipt = {
      id: portalId("rec"),
      receiptNumber,
      studentId: student.id,
      studentName: student.name,
      className: student.className,
      rollNumber: student.rollNumber,
      parentsMobile: student.parentsMobile,
      slotKey,
      slotName: slot.name,
      amountPaid: money(slot.amount),
      paidDate: today,
      totalStudentFees: updated.totalFees,
      totalPaidSoFar: updated.totalPaid,
      remainingFees: updated.pendingFees,
      paymentMode,
      transactionRef: transactionRef || undefined,
      receivedBy: officeName(user),
      academicYear: academicYear(today),
    };
    await records.upsertRecord(pool, "receipts", receipt, user.id);
  }
  return { student: updated, fees: feeSummary(updated), receipt };
}

// Staff with their attendance for a day (default today) and approved leave.
async function staffDay(pool, user, date = null, now = new Date()) {
  assertOffice(user);
  const day = isIsoDate(date) ? date : staffApp.todayIso(now);
  const staff = await staffRecords(pool);
  const attendance = (await records.all(pool, "attendance")).filter((record) => record.date === day);
  const leaves = (await records.all(pool, "leaves")).filter((leave) => leave.status === "Approved" && covers(leave, day));
  return {
    date: day,
    statuses: ATTENDANCE_STATUSES,
    staff: staff.map((member) => {
      const record = attendance.find((item) => item.entityId === member.id) || null;
      return {
        id: member.id,
        name: member.name,
        empId: member.empId || "",
        designation: member.designation || "",
        assignedClass: member.assignedClass || null,
        mobile: member.mobile || "",
        photoUrl: member.photoUrl || null,
        status: member.status || "Active",
        attendance: record ? { status: record.status, checkInTime: record.checkInTime || null, checkOutTime: record.checkOutTime || null, markedBy: record.markedBy || "" } : null,
        onLeave: leaves.some((leave) => leave.entityId === member.id),
      };
    }),
  };
}

// Marks a staff member's attendance for a day, as the portal's admin does.
async function markAttendance(pool, user, body, now = new Date()) {
  assertOffice(user);
  const staffId = String(body?.staffId ?? "");
  const status = String(body?.status ?? "");
  const date = body?.date ? String(body.date) : staffApp.todayIso(now);
  if (!ATTENDANCE_STATUSES.includes(status)) throw new ValidationError(`Status must be one of: ${ATTENDANCE_STATUSES.join(", ")}`);
  if (!isIsoDate(date) || date > staffApp.todayIso(now)) throw new ValidationError("Choose today or an earlier date");
  const [rows] = await pool.query("SELECT id FROM portal_staff WHERE id = ? LIMIT 1", [staffId]);
  if (!rows[0]) throw new NotFoundError("Staff member not found");
  const id = `att_${staffId}_${date}`;
  const existing = await records.getRecord(pool, "attendance", id);
  const time = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const record = {
    ...(existing || {}),
    id,
    date,
    entityId: staffId,
    entityType: "Staff",
    status,
    checkInTime: status === "Present" ? existing?.checkInTime || time : undefined,
    markedBy: "Admin Principal",
  };
  if (record.checkInTime === undefined) {
    delete record.checkInTime;
    delete record.checkOutTime;
    delete record.checkInDistance;
    delete record.checkOutDistance;
  }
  await records.upsertRecord(pool, "attendance", record, user.id);
  return { record };
}

async function leaveList(pool, user) {
  assertOffice(user);
  const leaves = await records.all(pool, "leaves");
  const order = { Pending: 0, Approved: 1, Rejected: 2 };
  leaves.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || String(b.startDate).localeCompare(String(a.startDate)));
  return { leaves };
}

// Approves or rejects a leave request, as the portal does.
async function reviewLeave(pool, user, leaveId, body, now = new Date()) {
  assertOffice(user);
  const status = String(body?.status ?? "");
  if (!["Approved", "Rejected"].includes(status)) throw new ValidationError("status must be Approved or Rejected");
  const leave = await records.getRecord(pool, "leaves", String(leaveId));
  if (!leave) throw new NotFoundError("Leave request not found");
  const updated = { ...leave, status, reviewedBy: "Admin Principal", reviewDate: staffApp.todayIso(now) };
  await records.upsertRecord(pool, "leaves", updated, user.id);
  return { leave: updated };
}

async function addHoliday(pool, user, body) {
  assertOffice(user);
  const title = text(body?.title, 120);
  const date = String(body?.date ?? "");
  const endDate = body?.endDate ? String(body.endDate) : "";
  const type = String(body?.type ?? "Festival");
  const description = text(body?.description, 300);
  if (!title) throw new ValidationError("Please give the holiday a name");
  if (!isIsoDate(date)) throw new ValidationError("Choose a valid date");
  if (endDate && (!isIsoDate(endDate) || endDate < date)) throw new ValidationError("The end date must be on or after the start date");
  if (!HOLIDAY_TYPES.includes(type)) throw new ValidationError(`Type must be one of: ${HOLIDAY_TYPES.join(", ")}`);
  const holiday = { id: portalId("hol"), title, date, type };
  if (endDate && endDate !== date) holiday.endDate = endDate;
  if (description) holiday.description = description;
  await records.upsertRecord(pool, "holidays", holiday, user.id);
  return { holiday };
}

async function deleteHoliday(pool, user, holidayId) {
  assertOffice(user);
  const holiday = await records.getRecord(pool, "holidays", String(holidayId));
  if (!holiday) throw new NotFoundError("Holiday not found");
  await records.deleteRecord(pool, "holidays", holiday.id);
  return { deleted: true };
}

// A month's reports: fees by class, receipts issued, staff attendance and
// homework answers.
async function reports(pool, user, month = null, now = new Date()) {
  assertOffice(user);
  const chosen = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month)) ? month : staffApp.todayIso(now).slice(0, 7);
  const { students: studentSummary } = await summary(pool, user, now);
  const receipts = (await records.all(pool, "receipts")).filter((receipt) => String(receipt.paidDate || "").startsWith(chosen));
  const byMode = {};
  for (const receipt of receipts) byMode[receipt.paymentMode || "Other"] = (byMode[receipt.paymentMode || "Other"] || 0) + money(receipt.amountPaid);
  const staff = await staffRecords(pool);
  const attendance = (await records.all(pool, "attendance")).filter((record) => String(record.date || "").startsWith(chosen));
  const staffAttendance = staff.map((member) => {
    const mine = attendance.filter((record) => record.entityId === member.id);
    const count = (status) => mine.filter((record) => record.status === status).length;
    return { id: member.id, name: member.name, designation: member.designation || "", present: count("Present"), halfDay: count("Half-Day"), absent: count("Absent"), onLeave: count("On-Leave") };
  });
  const [homeworkRows] = await pool.query(
    "SELECT h.class_name, COUNT(DISTINCT h.id) AS posted, "
      + "SUM(CASE WHEN hs.status = 'done' THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN hs.status = 'not_yet' THEN 1 ELSE 0 END) AS not_yet "
      + "FROM homework h LEFT JOIN homework_status hs ON hs.homework_id = h.id "
      + "WHERE DATE_FORMAT(h.homework_date, '%Y-%m') = ? GROUP BY h.class_name ORDER BY h.class_name",
    [chosen]
  );
  return {
    month: chosen,
    fees: studentSummary,
    receipts: { count: receipts.length, amount: receipts.reduce((sum, receipt) => sum + money(receipt.amountPaid), 0), byMode },
    staffAttendance,
    homework: homeworkRows.map((row) => ({ className: row.class_name, posted: Number(row.posted), done: Number(row.done) || 0, notYet: Number(row.not_yet) || 0 })),
  };
}

// A receipt and its student, for the office's receipt PDF. The student may
// have been removed since; the receipt keeps the name, class and mobile.
async function receiptData(pool, user, receiptId) {
  assertOffice(user);
  const receipt = typeof receiptId === "string" ? await records.getRecord(pool, "receipts", receiptId) : null;
  if (!receipt) throw new NotFoundError("Receipt not found");
  const student = (receipt.studentId && await students.getStudent(pool, receipt.studentId)) || {};
  return { receipt, student };
}

module.exports = {
  OFFICE_ROLES,
  CLASS_FEES,
  CLASSES,
  PAYMENT_MODES,
  ATTENDANCE_STATUSES,
  HOLIDAY_TYPES,
  NotFoundError,
  feeSlotsFor,
  academicYear,
  summary,
  studentList,
  studentDetail,
  saveStudent,
  recordPayment,
  receiptData,
  staffDay,
  markAttendance,
  leaveList,
  reviewLeave,
  addHoliday,
  deleteHoliday,
  reports,
};
