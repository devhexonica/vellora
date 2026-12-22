// Admission enquiries: from the website's enquiry form and entered by the
// office (walk-ins, calls). The office follows them up (New -> Contacted ->
// Visited -> Admitted / Not joining); "Admit" creates the student with the
// class's fees. A website enquiry notifies the principal and office in the app.
// An enquiry may carry the marketing campaign it came from.
const crypto = require("node:crypto");
const marketing = require("./marketing");
const notifications = require("./notifications");
const office = require("./office");
const { normalizeMobile } = require("./staff");
const { ValidationError } = require("./students");

const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const STATUSES = ["new", "contacted", "visited", "admitted", "not_joining"];
const PROGRAMS = { "Junior KG": "Jr.KG", "Senior KG": "Sr.KG", "Daycare & childcare": "Daycare", "I'd like some guidance": "" };

class NotFoundError extends Error {}

const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can see admissions");
};
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const dateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
};

// The enquiry fields from a form, validated.
function fields(body, { requireChild }) {
  const childName = text(body?.childName, 200);
  if (requireChild && !childName) throw new ValidationError("Please give the child's name");
  const parentName = text(body?.parentName, 140);
  if (!parentName) throw new ValidationError("Please give the parent's name");
  const mobile = normalizeMobile(body?.mobile ?? body?.phone);
  if (!mobile) throw new ValidationError("Please give a valid 10-digit mobile number");
  const dob = text(body?.dob, 10);
  if (dob && !isIsoDate(dob)) throw new ValidationError("The date of birth is not a valid date");
  const email = text(body?.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError("The email address is not valid");
  const program = text(body?.classWanted ?? body?.program, 40);
  return {
    child_name: childName,
    dob: dob || null,
    gender: ["Male", "Female", "Other"].includes(body?.gender) ? body.gender : "",
    class_wanted: program in PROGRAMS ? PROGRAMS[program] : program,
    parent_name: parentName,
    mobile,
    email,
    message: text(body?.message, 1000) || null,
  };
}

const view = (row) => ({
  id: row.id,
  childName: row.child_name,
  dob: dateText(row.dob),
  gender: row.gender,
  classWanted: row.class_wanted,
  parentName: row.parent_name,
  mobile: row.mobile,
  email: row.email,
  message: row.message || "",
  source: row.source,
  campaignId: row.campaign_id || null,
  campaignName: row.campaign_name || null,
  status: row.status,
  followUp: dateText(row.follow_up),
  notes: row.notes || "",
  studentId: row.student_id || null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

async function insert(pool, data, source, userId = null, campaignId = null) {
  const id = crypto.randomUUID();
  await pool.query(
    "INSERT INTO admission_enquiries (id, child_name, dob, gender, class_wanted, parent_name, mobile, email, message, source, campaign_id, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [id, data.child_name, data.dob, data.gender, data.class_wanted, data.parent_name, data.mobile, data.email, data.message, source, campaignId, userId]
  );
  return id;
}

// The website's enquiry form (no sign-in). A filled "website" field is a bot.
// body.campaign: the code of the campaign link the visitor came from.
async function submitPublic(pool, body, options) {
  if (text(body?.website, 200)) return { received: true };
  const data = fields(body, { requireChild: false });
  const id = await insert(pool, data, "website", null, await marketing.idForCode(pool, body?.campaign));
  try {
    const [people] = await pool.query("SELECT id FROM users WHERE is_active = TRUE AND role IN (?)", [OFFICE_ROLES]);
    const about = [data.child_name || "A child", data.class_wanted ? `(${data.class_wanted})` : ""].filter(Boolean).join(" ");
    for (const person of people) {
      await notifications.deliver(pool, {
        audience: "user",
        userId: person.id,
        kind: "admission",
        title: "New admission enquiry",
        body: `${about} · ${data.parent_name}, ${data.mobile}`,
        data: { enquiryId: id },
      }, options);
    }
  } catch (error) {
    console.error("Admission enquiry notification failed:", error.message);
  }
  return { received: true };
}

async function list(pool, user, status = null) {
  assertOffice(user);
  const filter = STATUSES.includes(status) ? status : null;
  const [rows] = await pool.query(
    `${SELECT} ${filter ? "WHERE e.status = ?" : ""} ORDER BY FIELD(e.status, 'new', 'contacted', 'visited', 'admitted', 'not_joining'), e.created_at DESC LIMIT 500`,
    filter ? [filter] : []
  );
  const [counts] = await pool.query("SELECT status, COUNT(*) AS n FROM admission_enquiries GROUP BY status");
  const [campaigns] = await pool.query("SELECT id, name FROM marketing_campaigns WHERE archived = FALSE ORDER BY name");
  return {
    enquiries: rows.map(view),
    counts: Object.fromEntries(STATUSES.map((name) => [name, Number(counts.find((row) => row.status === name)?.n) || 0])),
    statuses: STATUSES,
    classes: office.CLASSES,
    campaigns,
  };
}

const SELECT = "SELECT e.*, c.name AS campaign_name FROM admission_enquiries e LEFT JOIN marketing_campaigns c ON c.id = e.campaign_id";

async function getRow(pool, id) {
  const [rows] = await pool.query(`${SELECT} WHERE e.id = ? LIMIT 1`, [String(id)]);
  if (!rows[0]) throw new NotFoundError("Enquiry not found");
  return rows[0];
}

// A walk-in or phone enquiry entered by the office.
async function create(pool, user, body) {
  assertOffice(user);
  const campaignId = await marketing.checkedId(pool, body?.campaignId);
  const id = await insert(pool, fields(body, { requireChild: true }), "office", user.id, campaignId || null);
  return { enquiry: view(await getRow(pool, id)) };
}

// Changes an enquiry: status, follow-up date, notes, and its details.
async function update(pool, user, id, body) {
  assertOffice(user);
  const row = await getRow(pool, id);
  const changes = {};
  if (body?.status !== undefined) {
    if (!STATUSES.includes(body.status) || body.status === "admitted") throw new ValidationError("Choose a valid status (use Admit to admit a child)");
    if (row.status === "admitted") throw new ValidationError("This child is already admitted");
    changes.status = body.status;
  }
  if (body?.followUp !== undefined) {
    const followUp = text(body.followUp, 10);
    if (followUp && !isIsoDate(followUp)) throw new ValidationError("The follow-up date is not a valid date");
    changes.follow_up = followUp || null;
  }
  if (body?.notes !== undefined) changes.notes = text(body.notes, 2000) || null;
  if (body?.campaignId !== undefined) changes.campaign_id = await marketing.checkedId(pool, body.campaignId);
  if (body?.details) Object.assign(changes, fields({ ...view(row), ...body.details }, { requireChild: false }));
  if (!Object.keys(changes).length) return { enquiry: view(row) };
  changes.updated_by = user.id;
  await pool.query(`UPDATE admission_enquiries SET ${Object.keys(changes).map((key) => `\`${key}\` = ?`).join(", ")} WHERE id = ?`, [...Object.values(changes), row.id]);
  return { enquiry: view(await getRow(pool, row.id)) };
}

// Admits the child: creates the student (with the class's fees) from the
// enquiry. body: { className, rollNumber?, childName? }.
async function admit(pool, user, id, body) {
  assertOffice(user);
  const row = await getRow(pool, id);
  if (row.status === "admitted") throw new ValidationError("This child is already admitted");
  const childName = text(body?.childName, 200) || row.child_name;
  if (!childName) throw new ValidationError("Please give the child's name first");
  const { student } = await office.saveStudent(pool, user, {
    name: childName,
    className: text(body?.className, 40) || row.class_wanted,
    rollNumber: text(body?.rollNumber, 40),
    parentsMobile: row.mobile,
    dob: dateText(row.dob) || "",
    gender: row.gender || "",
    parentName: row.parent_name,
    parentEmail: row.email,
  });
  await pool.query(
    "UPDATE admission_enquiries SET status = 'admitted', student_id = ?, child_name = ?, updated_by = ? WHERE id = ?",
    [student.id, childName, user.id, row.id]
  );
  return { enquiry: view(await getRow(pool, row.id)), student };
}

module.exports = { STATUSES, NotFoundError, fields, submitPublic, list, create, update, admit };
