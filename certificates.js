// Certificates and ID cards for students, for the office (website) and the
// principal (app): bonafide and leaving certificates, numbered in a register
// (table certificates), and ID cards for one student or a whole class on A4.
const path = require("node:path");
const fs = require("node:fs");
const PDFDocument = require("pdfkit");
const students = require("./students");

const { ValidationError } = students;
const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const KINDS = { bonafide: { code: "BC", title: "BONAFIDE CERTIFICATE" }, leaving: { code: "LC", title: "SCHOOL LEAVING CERTIFICATE" } };
const SCHOOL = "Vellora English Medium Preschool";
const ADDRESS = "Handewadi Rd, Autadwadi Handewadi, Satav Nagar, Hadapsar, Pune, Maharashtra 411028";
const LOGO = path.join(__dirname, "assets", "vellora-elephant-logo.png");
const PURPLE = "#4B2FB8";
const INK = "#1E1B2E";
const MUTED = "#6B6880";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TIME_ZONE = "Asia/Kolkata";

class NotFoundError extends Error {}

const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can issue certificates");
};
const todayIso = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const longDate = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "-";
};
const academicYear = (date) => {
  const [year, month] = date.split("-").map(Number);
  return month >= 6 ? `${year}-${String(year + 1).slice(2)}` : `${year - 1}-${String(year).slice(2)}`;
};
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const dateText = (value) => {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value || "").slice(0, 10);
};
const numberOf = (row) => `VEL/${KINDS[row.kind].code}/${dateText(row.issued_at).slice(0, 4)}/${String(row.id).padStart(4, "0")}`;
const parents = (student) => [student.parentName, student.parent2Name].map((name) => String(name || "").trim()).filter(Boolean).join(" & ");
const childOf = (gender) => (gender === "Male" ? "son" : gender === "Female" ? "daughter" : "child");
const pronoun = (gender) => (gender === "Male" ? "He" : gender === "Female" ? "She" : "The student");

async function studentOrThrow(pool, studentId) {
  const student = typeof studentId === "string" ? await students.getStudent(pool, studentId) : null;
  if (!student) throw new NotFoundError("Student not found");
  return student;
}

// Issues a certificate. body: { kind: "bonafide" | "leaving", studentId,
// purpose?, leavingDate, reason, conduct, admissionDate?, remarks? }.
async function issue(pool, user, body, now = new Date()) {
  assertOffice(user);
  const kind = String(body?.kind ?? "");
  if (!KINDS[kind]) throw new ValidationError("Choose bonafide or leaving certificate");
  const student = await studentOrThrow(pool, String(body?.studentId ?? ""));
  const today = todayIso(now);
  const data = {
    name: student.name,
    className: student.className || "",
    rollNumber: student.rollNumber || "",
    dob: student.dob || "",
    gender: student.gender || "",
    parents: parents(student),
    academicYear: academicYear(today),
    issuedOn: today,
  };
  if (kind === "bonafide") {
    data.purpose = text(body?.purpose, 120);
  } else {
    const leavingDate = String(body?.leavingDate ?? "");
    if (!isIsoDate(leavingDate)) throw new ValidationError("Choose the date of leaving");
    const admissionDate = String(body?.admissionDate ?? "");
    if (admissionDate && !isIsoDate(admissionDate)) throw new ValidationError("The date of admission is not a valid date");
    const reason = text(body?.reason, 200);
    if (!reason) throw new ValidationError("Write the reason for leaving");
    Object.assign(data, {
      leavingDate,
      admissionDate,
      reason,
      conduct: text(body?.conduct, 60) || "Good",
      remarks: text(body?.remarks, 300),
    });
  }
  const [result] = await pool.query(
    "INSERT INTO certificates (kind, student_id, student_name, data, issued_by) VALUES (?, ?, ?, ?, ?)",
    [kind, student.id, student.name, JSON.stringify(data), user.id]
  );
  const row = { id: result.insertId, kind, issued_at: now };
  return { certificate: { id: result.insertId, kind, number: numberOf(row), studentId: student.id, studentName: student.name, issuedOn: today } };
}

// The register, newest first (optionally for one student).
async function list(pool, user, studentId = null) {
  assertOffice(user);
  const [rows] = await pool.query(
    `SELECT c.id, c.kind, c.student_id, c.student_name, c.issued_at, u.full_name AS issued_by FROM certificates c LEFT JOIN users u ON u.id = c.issued_by ${studentId ? "WHERE c.student_id = ?" : ""} ORDER BY c.id DESC LIMIT 300`,
    studentId ? [studentId] : []
  );
  return {
    certificates: rows.map((row) => ({ id: row.id, kind: row.kind, number: numberOf(row), studentId: row.student_id, studentName: row.student_name, issuedAt: row.issued_at, issuedBy: row.issued_by || "" })),
  };
}

function render(title, draw) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: title, Author: SCHOOL } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    draw(doc);
    doc.end();
  });
}

function letterhead(doc) {
  const width = doc.page.width;
  doc.rect(24, 24, width - 48, doc.page.height - 48).lineWidth(2).strokeColor(PURPLE).stroke();
  doc.rect(30, 30, width - 60, doc.page.height - 60).lineWidth(0.6).strokeColor("#B9AEF0").stroke();
  if (fs.existsSync(LOGO)) doc.image(LOGO, 60, 52, { height: 70 });
  doc.fillColor(PURPLE).font("Helvetica-Bold").fontSize(20).text(SCHOOL, 140, 62, { width: width - 200 });
  doc.fillColor(MUTED).font("Helvetica").fontSize(9.5).text(ADDRESS, 140, doc.y + 4, { width: width - 200 });
  doc.moveTo(56, 140).lineTo(width - 56, 140).lineWidth(1).strokeColor("#D9D3F7").stroke();
}

function signature(doc) {
  const y = doc.page.height - 170;
  doc.fillColor(INK).font("Helvetica").fontSize(11);
  doc.text("Place: Pune", 70, y);
  doc.moveTo(doc.page.width - 230, y + 40).lineTo(doc.page.width - 70, y + 40).lineWidth(0.8).strokeColor(INK).stroke();
  doc.font("Helvetica-Bold").text("Principal", doc.page.width - 230, y + 46, { width: 160, align: "center" });
  doc.font("Helvetica").fillColor(MUTED).fontSize(9).text("(Signature and school seal)", doc.page.width - 230, doc.y + 2, { width: 160, align: "center" });
}

function certificatePdf(row) {
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
  const number = numberOf(row);
  return render(`${KINDS[row.kind].title} ${number}`, (doc) => {
    letterhead(doc);
    doc.fillColor(INK).font("Helvetica").fontSize(10.5);
    doc.text(`No.: ${number}`, 70, 160);
    doc.text(`Date: ${longDate(data.issuedOn)}`, 70, 160, { width: doc.page.width - 140, align: "right" });
    doc.fillColor(PURPLE).font("Helvetica-Bold").fontSize(17).text(KINDS[row.kind].title, 56, 205, { width: doc.page.width - 112, align: "center", characterSpacing: 1.5 });
    doc.fillColor(INK).font("Helvetica").fontSize(12.5);
    doc.x = 70;
    doc.y = 255;
    const width = doc.page.width - 140;
    const parentsPart = data.parents ? `, ${childOf(data.gender)} of ${data.parents},` : "";
    if (row.kind === "bonafide") {
      doc.text(`This is to certify that ${data.name}${parentsPart} is a bonafide student of ${SCHOOL}, studying in ${data.className || "-"} in the academic year ${data.academicYear}.`, { width, align: "justify", lineGap: 6 });
      doc.moveDown(0.8);
      const possessive = data.gender === "Male" ? "his" : data.gender === "Female" ? "her" : "the student's";
      if (data.dob) doc.text(`As per our school records, ${possessive} date of birth is ${longDate(data.dob)}.`, { width, align: "justify", lineGap: 6 }).moveDown(0.8);
      doc.text(`${pronoun(data.gender)} bears a good moral character.`, { width, lineGap: 6 }).moveDown(0.8);
      doc.text(data.purpose ? `This certificate is issued on request for the purpose of ${data.purpose}.` : "This certificate is issued on request of the parent.", { width, lineGap: 6 });
    } else {
      const rows = [
        ["Name of the student", data.name],
        ["Parents' name", data.parents || "-"],
        ["Date of birth", data.dob ? longDate(data.dob) : "-"],
        ["Class last attended", data.className || "-"],
        ["Roll number", data.rollNumber || "-"],
        ["Date of admission", data.admissionDate ? longDate(data.admissionDate) : "-"],
        ["Date of leaving", longDate(data.leavingDate)],
        ["Reason for leaving", data.reason],
        ["Conduct", data.conduct],
        ["Remarks", data.remarks || "-"],
      ];
      doc.fontSize(11.5);
      for (const [label, value] of rows) {
        const y = doc.y;
        doc.fillColor(MUTED).font("Helvetica").text(label, 70, y, { width: 170 });
        doc.fillColor(INK).font("Helvetica-Bold").text(String(value), 250, y, { width: width - 180 });
        const bottom = Math.max(doc.y, y + 16) + 8;
        doc.moveTo(70, bottom - 4).lineTo(70 + width, bottom - 4).lineWidth(0.4).strokeColor("#E6E2F5").stroke();
        doc.y = bottom;
      }
      doc.moveDown(1).font("Helvetica").fillColor(INK).fontSize(11.5)
        .text("Certified that the above information is in accordance with the school records.", 70, doc.y, { width });
    }
    signature(doc);
  });
}

async function pdf(pool, user, certificateId) {
  assertOffice(user);
  const [rows] = await pool.query("SELECT id, kind, data, issued_at FROM certificates WHERE id = ? LIMIT 1", [Number(certificateId) || 0]);
  if (!rows[0]) throw new NotFoundError("Certificate not found");
  const data = typeof rows[0].data === "string" ? JSON.parse(rows[0].data) : rows[0].data;
  return { buffer: await certificatePdf(rows[0]), fileName: `${rows[0].kind}-certificate-${data.name}-${rows[0].id}.pdf` };
}

// ---- ID cards (85.6 x 54 mm, like a bank card)

const CARD_W = 242.6;
const CARD_H = 153;

function photoBuffer(photoUrl) {
  const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(String(photoUrl || ""));
  return match ? Buffer.from(match[2], "base64") : null;
}

function drawCard(doc, student, x, y, year) {
  doc.save();
  doc.roundedRect(x, y, CARD_W, CARD_H, 9).lineWidth(0.8).strokeColor("#C9C1F2").fillAndStroke("#FFFFFF", "#C9C1F2");
  doc.save().roundedRect(x, y, CARD_W, 38, 9).clip().rect(x, y, CARD_W, 38).fill(PURPLE).restore();
  doc.rect(x, y + 30, CARD_W, 8).fill(PURPLE);
  if (fs.existsSync(LOGO)) doc.image(LOGO, x + 8, y + 4, { height: 30 });
  doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(9.5).text("Vellora English Medium Preschool", x + 40, y + 8, { width: CARD_W - 48, lineBreak: false });
  doc.font("Helvetica").fontSize(6.3).fillColor("#E5E0FF").text(`STUDENT IDENTITY CARD  ·  ${year}`, x + 40, y + 22, { width: CARD_W - 48, lineBreak: false });
  const photoX = x + 10;
  const photoY = y + 46;
  const photo = photoBuffer(student.photoUrl);
  doc.roundedRect(photoX, photoY, 58, 72, 6).lineWidth(0.8).strokeColor("#B9AEF0").fillAndStroke("#F3F0FF", "#B9AEF0");
  if (photo) {
    try {
      doc.save().roundedRect(photoX, photoY, 58, 72, 6).clip().image(photo, photoX, photoY, { width: 58, height: 72, cover: [58, 72] }).restore();
    } catch {
      // An unreadable photo leaves the box empty.
    }
  } else {
    const initials = String(student.name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");
    doc.fillColor(PURPLE).font("Helvetica-Bold").fontSize(20).text(initials, photoX, photoY + 18, { width: 58, align: "center" });
    doc.fillColor(MUTED).font("Helvetica").fontSize(5.5).text("Paste photo", photoX, photoY + 52, { width: 58, align: "center" });
  }
  const left = x + 76;
  const width = CARD_W - 84;
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(10.5).text(student.name || "-", left, y + 46, { width, height: 13, ellipsis: true });
  const field = (label, value, line) => {
    doc.fillColor(MUTED).font("Helvetica").fontSize(6.3).text(label, left, y + 62 + line * 13, { width: 44, lineBreak: false });
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(7.3).text(value || "-", left + 44, y + 61.5 + line * 13, { width: width - 44, height: 9, ellipsis: true });
  };
  field("Class", `${student.className || "-"}${student.rollNumber ? `   Roll ${student.rollNumber}` : ""}`, 0);
  field("Born", student.dob ? longDate(student.dob) : "-", 1);
  field("Parent", parents(student) || "-", 2);
  field("Mobile", [student.parentsMobile, student.parent2Mobile].filter(Boolean).join(" / "), 3);
  doc.rect(x, y + CARD_H - 15, CARD_W, 15).fill("#F3F0FF");
  doc.fillColor(MUTED).font("Helvetica").fontSize(5.2).text(ADDRESS, x + 8, y + CARD_H - 11, { width: CARD_W - 16, align: "center", lineBreak: false, ellipsis: true });
  doc.restore();
}

function idCardsPdf(list, now = new Date()) {
  const year = academicYear(todayIso(now));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: "Student ID cards", Author: SCHOOL } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    // 2 x 5 cards per A4 page, cut along the light borders.
    const gapX = 20;
    const gapY = 10;
    const left = (doc.page.width - (2 * CARD_W + gapX)) / 2;
    const top = (doc.page.height - (5 * CARD_H + 4 * gapY)) / 2;
    list.forEach((student, index) => {
      const slot = index % 10;
      if (index > 0 && slot === 0) doc.addPage({ size: "A4", margin: 0 });
      drawCard(doc, student, left + (slot % 2) * (CARD_W + gapX), top + Math.floor(slot / 2) * (CARD_H + gapY), year);
    });
    doc.end();
  });
}

async function idCards(pool, user, { studentId = null, className = null } = {}) {
  assertOffice(user);
  let list;
  if (studentId) {
    list = [await studentOrThrow(pool, studentId)];
  } else {
    const chosen = text(className, 40);
    if (!chosen) throw new ValidationError("Choose a class or a student");
    const [rows] = await pool.query("SELECT data FROM portal_students WHERE class_name = ? ORDER BY roll_number + 0, roll_number, name", [chosen]);
    list = rows.map((row) => (typeof row.data === "string" ? JSON.parse(row.data) : row.data));
    if (!list.length) throw new ValidationError(`There are no students in ${chosen}`);
  }
  const name = studentId ? list[0].name : className;
  return { buffer: await idCardsPdf(list), fileName: `id-cards-${name}.pdf` };
}

module.exports = { KINDS, NotFoundError, academicYear, issue, list, pdf, idCards, idCardsPdf, certificatePdf };
