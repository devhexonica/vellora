// The nightly homework reminder: at 8 PM (India time) each parent whose child
// has homework posted today or due tomorrow, not yet marked done, gets
// "Is Parth's homework done?" in the app and on their phone. Runs once a day:
// the day is recorded in scheduled_runs before sending, so a restart or a
// second server process never sends it twice. If the server is down at 8 PM
// it still sends when it comes back before 11 PM.
// The fee reminder (fees.js) runs the same way each morning from 10 AM.
const homework = require("./homework");
const notifications = require("./notifications");
const fees = require("./fees");

const TIME_ZONE = "Asia/Kolkata";
const JOB = "homework-reminder";
const FROM_HOUR = 20;
const UNTIL_HOUR = 23;
const FEE_JOB = "fee-reminder";
const FEE_FROM_HOUR = 10;
const FEE_UNTIL_HOUR = 20;

// { date: "2026-12-21", hour: 20 } in India time.
function indiaClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "your child";

function reminderFor(child) {
  const titles = child.homework.map((item) => item.title);
  const list = titles.length > 3 ? `${titles.slice(0, 3).join(", ")} and ${titles.length - 3} more` : titles.join(", ");
  return {
    title: `Is ${firstName(child.name)}'s homework done?`,
    body: `${list}. Tap to mark it Done or Not yet.`,
  };
}

// Sends tonight's reminders. Returns { children, notified }.
async function sendHomeworkReminders(pool, today, options) {
  const children = await homework.pendingForTonight(pool, today);
  let notified = 0;
  for (const child of children) {
    const [parents] = await pool.query(
      "SELECT id FROM users WHERE mobile IN (?) AND is_active = TRUE AND role IN ('parent', 'principal', 'teacher', 'assistant_teacher', 'staff')",
      [child.parentMobiles]
    );
    const text = reminderFor(child);
    for (const parent of parents) {
      await notifications.deliver(pool, {
        audience: "user",
        userId: parent.id,
        kind: "homework",
        title: text.title,
        body: text.body,
        data: { studentId: child.studentId, homeworkIds: child.homework.map((item) => item.id) },
      }, options);
      notified += 1;
    }
  }
  return { children: children.length, notified };
}

// Runs the reminder if it is time and it has not run today. Returns the
// result, or null when there was nothing to do.
async function tick(pool, now = new Date(), options) {
  const { date, hour } = indiaClock(now);
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return null;
  const [claim] = await pool.query("INSERT IGNORE INTO scheduled_runs (job, run_date) VALUES (?, ?)", [JOB, date]);
  if (claim.affectedRows !== 1) return null;
  const result = await sendHomeworkReminders(pool, date, options);
  console.log(`Homework reminder ${date}: ${result.notified} parents for ${result.children} children`);
  return result;
}

// The fee reminder, from 10 AM to 8 PM, once a day.
async function feeTick(pool, now = new Date(), options) {
  const { date, hour } = indiaClock(now);
  if (hour < FEE_FROM_HOUR || hour >= FEE_UNTIL_HOUR) return null;
  const [claim] = await pool.query("INSERT IGNORE INTO scheduled_runs (job, run_date) VALUES (?, ?)", [FEE_JOB, date]);
  if (claim.affectedRows !== 1) return null;
  const result = await fees.sendFeeReminders(pool, date, options);
  console.log(`Fee reminder ${date}: ${result.notified} parents for ${result.students} students`);
  return result;
}

function start(getPool, { intervalMs = 60_000 } = {}) {
  const run = () => {
    const pool = getPool();
    if (!pool) return;
    tick(pool).catch((error) => console.error("Homework reminder failed:", error.message));
    feeTick(pool).catch((error) => console.error("Fee reminder failed:", error.message));
  };
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  setTimeout(run, 5_000).unref?.();
  return timer;
}

module.exports = { JOB, FEE_JOB, indiaClock, reminderFor, sendHomeworkReminders, tick, feeTick, start };
