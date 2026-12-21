// Fee due dates and the fee reminder. The office sets one due date per fee
// slot for the whole school (Kit, the three installments, Sports / Annual
// Day), on the website or in the principal's app. Each morning (from 10 AM
// India time, see reminders.js) every parent whose child's next unpaid slot is
// due gets a reminder in the app and on their phone: 3 days before the due
// date, on the due date, and every 7 days after it while it stays unpaid.
const notifications = require("./notifications");
const { ValidationError } = require("./students");

const OFFICE_ROLES = ["superadmin", "admin", "principal"];
// The staff portal's fee slots, in the order they are paid.
const SLOT_NAMES = {
  kit: "1. Kit",
  installment1: "2. 1st Installment",
  installment2: "3. 2nd Installment",
  installment3: "4. 3rd Installment",
  sportsAnnual: "5. Sports / Annual Day Charges",
};
const SLOT_KEYS = Object.keys(SLOT_NAMES);
const REMIND_DAYS_BEFORE = 3;
const REPEAT_EVERY_DAYS = 7;
const DAY_MS = 86_400_000;

const money = (value) => Math.round(Number(value) || 0);
const shortName = (name) => String(name || "").replace(/^\d+\.\s*/, "");
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
// DATE columns arrive as local-midnight Date objects.
const dateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
};
const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can do this");
};

// { kit: "2026-06-15", installment1: "2026-07-10", ... } (slots without a date left out).
async function dueDates(pool) {
  const [rows] = await pool.query("SELECT slot_key, due_date FROM fee_due_dates");
  return Object.fromEntries(rows.filter((row) => SLOT_KEYS.includes(row.slot_key)).map((row) => [row.slot_key, dateText(row.due_date)]));
}

async function getDueDates(pool, user) {
  assertOffice(user);
  const dates = await dueDates(pool);
  return {
    slots: SLOT_KEYS.map((key) => ({ key, name: shortName(SLOT_NAMES[key]), dueDate: dates[key] || null })),
    remindDaysBefore: REMIND_DAYS_BEFORE,
    repeatEveryDays: REPEAT_EVERY_DAYS,
  };
}

// body: { dueDates: { kit: "2026-06-15", installment2: "" } }. An empty date
// removes the slot's due date (no reminders for it).
async function saveDueDates(pool, user, body) {
  assertOffice(user);
  const input = body?.dueDates;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("Send the due dates to save");
  const changes = [];
  for (const [key, value] of Object.entries(input)) {
    if (!SLOT_KEYS.includes(key)) throw new ValidationError(`Unknown fee slot: ${key}`);
    const date = String(value ?? "").trim();
    if (date && !isIsoDate(date)) throw new ValidationError(`Choose a valid due date for ${shortName(SLOT_NAMES[key])}`);
    changes.push([key, date]);
  }
  for (const [key, date] of changes) {
    if (date) {
      await pool.query(
        "INSERT INTO fee_due_dates (slot_key, due_date, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE due_date = VALUES(due_date), updated_by = VALUES(updated_by)",
        [key, date, user.id]
      );
    } else {
      await pool.query("DELETE FROM fee_due_dates WHERE slot_key = ?", [key]);
    }
  }
  return getDueDates(pool, user);
}

// The first slot, in paying order, that is not paid in full:
// { key, name, due } or null.
function nextUnpaid(student) {
  for (const key of SLOT_KEYS) {
    const slot = student?.feeSlots?.[key];
    if (!slot) continue;
    const due = money(slot.amount) - money(slot.paidAmount);
    if (money(slot.amount) > 0 && due > 0) return { key, name: shortName(slot.name || SLOT_NAMES[key]), due };
  }
  return null;
}

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

// "soon" (3 days before), "today", "overdue" (every 7 days after) or null.
function reminderStage(dueDate, today) {
  if (!isIsoDate(dueDate) || !isIsoDate(today)) return null;
  const late = daysBetween(dueDate, today);
  if (late === -REMIND_DAYS_BEFORE) return "soon";
  if (late === 0) return "today";
  if (late > 0 && late % REPEAT_EVERY_DAYS === 0) return "overdue";
  return null;
}

const rupees = (amount) => `₹${money(amount).toLocaleString("en-IN")}`;
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "your child";

function reminderFor(student, slot, dueDate, stage) {
  const child = firstName(student.name);
  const amount = `${slot.name}: ${rupees(slot.due)}`;
  if (stage === "soon") return { title: `Fees due soon for ${child}`, body: `${amount} is due on ${dayLabel(dueDate)}. Tap to pay.` };
  if (stage === "today") return { title: `Fees due today for ${child}`, body: `${amount} is due today. Tap to pay.` };
  return { title: `Fees overdue for ${child}`, body: `${amount} was due on ${dayLabel(dueDate)}. Please pay at the earliest. Tap to pay.` };
}

// Today's reminders: { students, notified }.
async function sendFeeReminders(pool, today, options) {
  const dates = await dueDates(pool);
  if (!Object.keys(dates).length) return { students: 0, notified: 0 };
  const [rows] = await pool.query("SELECT id, data, parent_mobile, parent_mobile_2 FROM portal_students");
  let studentCount = 0;
  let notified = 0;
  for (const row of rows) {
    const student = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
    const mobiles = [row.parent_mobile, row.parent_mobile_2].filter(Boolean);
    const slot = nextUnpaid(student);
    if (!slot || !mobiles.length || !dates[slot.key]) continue;
    const stage = reminderStage(dates[slot.key], today);
    if (!stage) continue;
    const [parents] = await pool.query(
      "SELECT id FROM users WHERE mobile IN (?) AND is_active = TRUE AND role IN ('parent', 'principal', 'teacher', 'assistant_teacher', 'staff')",
      [mobiles]
    );
    if (!parents.length) continue;
    studentCount += 1;
    const text = reminderFor(student, slot, dates[slot.key], stage);
    for (const parent of parents) {
      await notifications.deliver(pool, {
        audience: "user",
        userId: parent.id,
        kind: "fees",
        title: text.title,
        body: text.body,
        data: { studentId: row.id, slotKey: slot.key },
      }, options);
      notified += 1;
    }
  }
  return { students: studentCount, notified };
}

module.exports = {
  SLOT_NAMES,
  SLOT_KEYS,
  dueDates,
  getDueDates,
  saveDueDates,
  nextUnpaid,
  reminderStage,
  reminderFor,
  sendFeeReminders,
};
