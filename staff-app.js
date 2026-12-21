// What a signed-in staff member (teacher, assistant teacher, other staff)
// does in the mobile app: their profile, daily check-in, attendance history,
// leave requests, school holidays and their documents (offer letter,
// payslips). Records are the staff portal's own, so the office sees them.
const crypto = require("node:crypto");
const records = require("./records");
const { ValidationError } = require("./students");

const STAFF_ROLES = ["principal", "teacher", "assistant_teacher", "staff"];
const LEAVE_TYPES = ["Casual", "Sick", "Emergency", "Other"];
const WORKING_DAYS = 26; // As in the staff portal's payroll.
const TIME_ZONE = "Asia/Kolkata";

class NotFoundError extends Error {}

const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);
const todayIso = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
const timeNow = (now = new Date()) => now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });
const portalId = (prefix) => `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex").slice(0, 5)}`;
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const isMonth = (value) => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
// "2026-11" -> "2026-11-30"
const monthEnd = (month) => {
  const [year, number] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, "0")}`;
};

// The portal staff record linked to a user's login, or NotFoundError.
async function staffRecordFor(pool, user) {
  const [rows] = await pool.query("SELECT id, data FROM portal_staff WHERE user_id = ? LIMIT 1", [user.id]);
  if (!rows[0]) throw new NotFoundError("Your staff record was not found. Please contact the school office.");
  return { ...parseData(rows[0].data), id: rows[0].id };
}

const profileView = (staff) => ({
  id: staff.id,
  name: staff.name,
  empId: staff.empId || "",
  designation: staff.designation || "",
  assignedClass: staff.assignedClass || null,
  mobile: staff.mobile || "",
  email: staff.email || "",
  dob: staff.dob || "",
  joiningDate: staff.joiningDate || "",
  address: staff.address || "",
  photoUrl: staff.photoUrl || null,
});

async function profile(pool, user) {
  return { staff: profileView(await staffRecordFor(pool, user)) };
}

// Attendance for a month (default: this month) plus today's record.
async function attendance(pool, user, month, now = new Date()) {
  const staff = await staffRecordFor(pool, user);
  const today = todayIso(now);
  const chosen = isMonth(month) ? month : today.slice(0, 7);
  const list = await records.forStaff(pool, "attendance", staff.id, { from: `${chosen}-01`, to: monthEnd(chosen) });
  const [todayRecord] = await records.forStaff(pool, "attendance", staff.id, { from: today, to: today });
  const summary = { Present: 0, "Half-Day": 0, Absent: 0, "On-Leave": 0 };
  for (const record of list) if (record.status in summary) summary[record.status] += 1;
  return { month: chosen, today, todayRecord: todayRecord || null, records: list, summary, school: schoolLocation() };
}

// The school's location for punching in and out (plus code 7JCMFWGJ+FM,
// Handewadi Rd, Hadapsar), and how close the phone must be. .env can change
// them: SCHOOL_LAT, SCHOOL_LNG, SCHOOL_RADIUS_M.
function schoolLocation(env = process.env) {
  const lat = Number(env.SCHOOL_LAT);
  const lng = Number(env.SCHOOL_LNG);
  const radius = Number(env.SCHOOL_RADIUS_M);
  return {
    lat: Number.isFinite(lat) && env.SCHOOL_LAT ? lat : 18.4761875,
    lng: Number.isFinite(lng) && env.SCHOOL_LNG ? lng : 73.9316875,
    radius: Number.isFinite(radius) && radius > 0 ? radius : 150,
  };
}

// Metres between two points (haversine).
function distanceMeters(a, b) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

// The phone's position from the app ({ latitude, longitude, accuracy, mocked })
// if it is at school, else ValidationError. Returns { distance, accuracy }.
function atSchool(body, env = process.env) {
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  if (body?.latitude === undefined || body?.longitude === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new ValidationError("Your location is needed to punch in or out. Please update the Vellora app and allow location.");
  }
  if (body?.mocked === true) throw new ValidationError("A fake-location app is on. Turn it off to punch in or out.");
  const school = schoolLocation(env);
  const distance = Math.round(distanceMeters(school, { lat: latitude, lng: longitude }));
  const accuracy = Number.isFinite(Number(body?.accuracy)) ? Math.round(Number(body.accuracy)) : null;
  if (distance > school.radius) {
    const weak = accuracy !== null && accuracy > 50 ? ` Your phone's location is only accurate to about ${accuracy} m: wait a few seconds in the open and try again.` : "";
    throw new ValidationError(`You are about ${distance} m from school. You can punch in or out only at school (within ${school.radius} m).${weak}`);
  }
  return { distance, accuracy };
}

async function todayRecord(pool, staff, today) {
  const [existing] = await records.forStaff(pool, "attendance", staff.id, { from: today, to: today });
  return existing || null;
}

// Punch in: marks the staff member present today with the time, once. The
// phone must be at school (body: the phone's location).
async function checkIn(pool, user, body, now = new Date()) {
  const staff = await staffRecordFor(pool, user);
  const today = todayIso(now);
  const existing = await todayRecord(pool, staff, today);
  if (existing?.checkInTime) return { record: existing, alreadyMarked: true };
  if (existing?.status === "On-Leave") throw new ValidationError("You are marked on leave today. Please contact the school office.");
  const place = atSchool(body);
  const record = {
    ...(existing || {}),
    id: existing?.id || `att_${staff.id}_${today}`,
    date: today,
    entityId: staff.id,
    entityType: "Staff",
    status: "Present",
    checkInTime: timeNow(now),
    checkInDistance: place.distance,
    markedBy: "Self Check-in (app)",
  };
  await records.upsertRecord(pool, "attendance", record, user.id);
  return { record, alreadyMarked: false };
}

// Punch out: records the time the staff member leaves, after punching in.
async function checkOut(pool, user, body, now = new Date()) {
  const staff = await staffRecordFor(pool, user);
  const today = todayIso(now);
  const existing = await todayRecord(pool, staff, today);
  if (!existing?.checkInTime) throw new ValidationError("Punch in first. You have not punched in today.");
  if (existing.checkOutTime) return { record: existing, alreadyMarked: true };
  const place = atSchool(body);
  const record = { ...existing, checkOutTime: timeNow(now), checkOutDistance: place.distance };
  await records.upsertRecord(pool, "attendance", record, user.id);
  return { record, alreadyMarked: false };
}

async function leaves(pool, user) {
  const staff = await staffRecordFor(pool, user);
  return { leaves: await records.forStaff(pool, "leaves", staff.id), types: LEAVE_TYPES };
}

async function requestLeave(pool, user, body, now = new Date()) {
  const staff = await staffRecordFor(pool, user);
  const type = String(body?.type ?? "");
  const startDate = String(body?.startDate ?? "");
  const endDate = String(body?.endDate ?? body?.startDate ?? "");
  const reason = String(body?.reason ?? "").trim();
  if (!LEAVE_TYPES.includes(type)) throw new ValidationError(`Leave type must be one of: ${LEAVE_TYPES.join(", ")}`);
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new ValidationError("Choose valid start and end dates");
  const days = daysBetween(startDate, endDate) + 1;
  if (days < 1) throw new ValidationError("The end date is before the start date");
  if (days > 60) throw new ValidationError("A leave request can cover at most 60 days");
  if (daysBetween(startDate, todayIso(now)) > 30) throw new ValidationError("The start date is more than 30 days ago");
  if (!reason) throw new ValidationError("Please give a reason");
  if (reason.length > 500) throw new ValidationError("The reason can be at most 500 characters");
  const record = {
    id: portalId("leave"),
    entityId: staff.id,
    entityName: staff.name,
    entityType: "Staff",
    startDate,
    endDate,
    days,
    reason,
    type,
    status: "Pending",
    appliedOn: todayIso(now),
  };
  await records.upsertRecord(pool, "leaves", record, user.id);
  return { leave: record };
}

// Withdraws one of the staff member's own pending requests.
async function cancelLeave(pool, user, leaveId) {
  const staff = await staffRecordFor(pool, user);
  const leave = typeof leaveId === "string" ? await records.getRecord(pool, "leaves", leaveId) : null;
  if (!leave || leave.entityId !== staff.id) throw new NotFoundError("Leave request not found");
  if (leave.status !== "Pending") throw new ValidationError("Only a pending request can be withdrawn");
  await records.deleteRecord(pool, "leaves", leave.id);
  return { cancelled: true };
}

async function holidays(pool, now = new Date()) {
  const from = `${todayIso(now).slice(0, 4)}-01-01`;
  const list = (await records.all(pool, "holidays")).filter((h) => String(h.endDate || h.date || "") >= from);
  return { holidays: list };
}

// The staff portal's payroll for one month (same formula as the portal).
async function payroll(pool, staff, month) {
  const attendanceList = await records.forStaff(pool, "attendance", staff.id, { from: `${month}-01`, to: monthEnd(month) });
  const leaveList = await records.forStaff(pool, "leaves", staff.id);
  const present = attendanceList.filter((a) => a.status === "Present").length
    + attendanceList.filter((a) => a.status === "Half-Day").length * 0.5;
  const paidLeaves = leaveList
    .filter((l) => l.status === "Approved" && String(l.startDate || "").startsWith(month))
    .reduce((sum, l) => sum + (Number(l.days) || 0), 0);
  const baseSalary = Number(staff.baseSalary) || 0;
  const perDay = Math.round(baseSalary / WORKING_DAYS);
  const presentDays = Math.min(WORKING_DAYS, Math.round(present));
  const unpaidAbsents = Math.max(0, WORKING_DAYS - presentDays);
  const calculatedSalary = Math.round(presentDays * perDay);
  return {
    month,
    baseSalary,
    workingDaysInMonth: WORKING_DAYS,
    presentDays,
    paidLeaves,
    unpaidAbsents,
    calculatedSalary,
    deductions: Math.round(unpaidAbsents * perDay),
    netPayable: Math.max(0, calculatedSalary),
  };
}

// Salary payments the office recorded for this staff member, by month.
// The portal records each as an expense; newer ones carry staffId and month,
// older ones only the title "Staff Salary: <name> (<empId>) - <YYYY-MM>".
async function salaryPayments(pool, staff) {
  const prefix = `Staff Salary: ${staff.name} (${staff.empId}) - `;
  const payments = new Map();
  for (const expense of await records.all(pool, "expenses")) {
    let month = null;
    if (expense.staffId === staff.id && isMonth(expense.month)) month = expense.month;
    else if (typeof expense.title === "string" && expense.title.startsWith(prefix) && isMonth(expense.title.slice(prefix.length))) month = expense.title.slice(prefix.length);
    if (month) payments.set(month, expense);
  }
  return payments;
}

async function documents(pool, user) {
  const staff = await staffRecordFor(pool, user);
  const payments = await salaryPayments(pool, staff);
  const list = [{ id: "offer-letter", kind: "offer-letter", title: "Letter of appointment", date: staff.joiningDate || null }];
  for (const [month, payment] of [...payments].sort(([a], [b]) => b.localeCompare(a))) {
    list.push({ id: `payslip-${month}`, kind: "payslip", month, title: `Salary slip ${month}`, date: payment.date || null, amount: Number(payment.amount) || 0 });
  }
  return { documents: list };
}

// Data for one document: { kind: "offer-letter", staff } or
// { kind: "payslip", staff, payroll, payment }.
async function documentData(pool, user, documentId) {
  const staff = await staffRecordFor(pool, user);
  if (documentId === "offer-letter") return { kind: "offer-letter", staff };
  const match = /^payslip-(\d{4}-\d{2})$/.exec(String(documentId || ""));
  if (!match) throw new NotFoundError("Document not found");
  const payment = (await salaryPayments(pool, staff)).get(match[1]);
  if (!payment) throw new NotFoundError("No salary payment is recorded for that month");
  return { kind: "payslip", staff, payroll: await payroll(pool, staff, match[1]), payment };
}

module.exports = {
  STAFF_ROLES,
  LEAVE_TYPES,
  NotFoundError,
  todayIso,
  staffRecordFor,
  profile,
  attendance,
  schoolLocation,
  distanceMeters,
  atSchool,
  checkIn,
  checkOut,
  leaves,
  requestLeave,
  cancelLeave,
  holidays,
  payroll,
  salaryPayments,
  documents,
  documentData,
};
