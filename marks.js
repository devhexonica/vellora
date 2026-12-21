// Exam marks. A teacher enters marks for the students of their own class;
// parents read their own children's marks as a progress card.
const { ValidationError } = require("./students");

const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const DEFAULT_SUBJECTS = ["English", "Maths", "EVS", "Oral"];
const DEFAULT_EXAMS = ["Unit Test 1", "Term 1", "Unit Test 2", "Term 2"];
const MAX_ENTRIES = 1000;

const isTeacher = (user) => TEACHER_ROLES.includes(user?.role);
const num = (value) => (value === null || value === undefined ? null : Number(value));
const cleanName = (value, max, what) => {
  const text = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!text) throw new ValidationError(`Choose ${what}`);
  if (text.length > max) throw new ValidationError(`The ${what} can be at most ${max} characters`);
  return text;
};

const assertTeacherWithClass = (user) => {
  if (!isTeacher(user)) throw new ValidationError("Only teachers can enter marks");
  if (!user.assigned_class) throw new ValidationError("You have no class assigned. Please contact the school office.");
};

// The class's students and its marks for one exam (or the exam list only).
async function forClass(pool, user, exam) {
  assertTeacherWithClass(user);
  const className = user.assigned_class;
  const [students] = await pool.query(
    "SELECT id, name, roll_number FROM portal_students WHERE class_name = ? ORDER BY roll_number, name",
    [className]
  );
  const [examRows] = await pool.query("SELECT DISTINCT exam FROM student_marks WHERE class_name = ? ORDER BY exam", [className]);
  const [subjectRows] = await pool.query("SELECT DISTINCT subject FROM student_marks WHERE class_name = ? ORDER BY subject", [className]);
  const exams = [...new Set([...DEFAULT_EXAMS, ...examRows.map((row) => row.exam)])];
  const subjects = [...new Set([...DEFAULT_SUBJECTS, ...subjectRows.map((row) => row.subject)])];
  let marks = [];
  if (exam) {
    const [rows] = await pool.query(
      "SELECT student_id, subject, marks, max_marks, remarks FROM student_marks WHERE class_name = ? AND exam = ?",
      [className, String(exam)]
    );
    marks = rows.map((row) => ({ studentId: row.student_id, subject: row.subject, marks: num(row.marks), maxMarks: num(row.max_marks), remarks: row.remarks || "" }));
  }
  return {
    className,
    exams,
    subjects,
    students: students.map((row) => ({ id: row.id, name: row.name, rollNumber: row.roll_number })),
    marks,
  };
}

// entries: [{ studentId, subject, marks, maxMarks, remarks }]. An entry with
// no marks and no remarks removes that mark.
async function save(pool, user, body) {
  assertTeacherWithClass(user);
  const exam = cleanName(body?.exam, 60, "exam");
  const entries = body?.entries;
  if (!Array.isArray(entries) || !entries.length) throw new ValidationError("There are no marks to save");
  if (entries.length > MAX_ENTRIES) throw new ValidationError(`At most ${MAX_ENTRIES} marks per save`);

  const clean = entries.map((entry) => {
    const subject = cleanName(entry?.subject, 40, "subject");
    const marks = entry?.marks === "" ? null : num(entry?.marks);
    const maxMarks = entry?.maxMarks === "" ? null : num(entry?.maxMarks);
    const remarks = String(entry?.remarks ?? "").trim();
    if (marks !== null && (!Number.isFinite(marks) || marks < 0 || marks > 1000)) throw new ValidationError(`Marks for ${subject} must be a number from 0 to 1000`);
    if (maxMarks !== null && (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 1000)) throw new ValidationError(`Maximum marks for ${subject} must be a number from 1 to 1000`);
    if (marks !== null && maxMarks !== null && marks > maxMarks) throw new ValidationError(`Marks for ${subject} are more than the maximum`);
    if (remarks.length > 200) throw new ValidationError("Remarks can be at most 200 characters");
    if (typeof entry?.studentId !== "string") throw new ValidationError("A mark has no student");
    return { studentId: entry.studentId, subject, marks, maxMarks, remarks };
  });

  const ids = [...new Set(clean.map((entry) => entry.studentId))];
  const [rows] = await pool.query("SELECT id FROM portal_students WHERE class_name = ? AND id IN (?)", [user.assigned_class, ids]);
  const inClass = new Set(rows.map((row) => row.id));
  if (ids.some((id) => !inClass.has(id))) throw new ValidationError("You can only enter marks for students of your own class");

  const connection = await pool.getConnection();
  let saved = 0;
  let removed = 0;
  try {
    await connection.beginTransaction();
    for (const entry of clean) {
      if (entry.marks === null && !entry.remarks) {
        await connection.query("DELETE FROM student_marks WHERE student_id = ? AND exam = ? AND subject = ?", [entry.studentId, exam, entry.subject]);
        removed += 1;
        continue;
      }
      await connection.query(
        "INSERT INTO student_marks (student_id, exam, subject, class_name, marks, max_marks, remarks, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
          + "ON DUPLICATE KEY UPDATE class_name = VALUES(class_name), marks = VALUES(marks), max_marks = VALUES(max_marks), remarks = VALUES(remarks), updated_by = VALUES(updated_by)",
        [entry.studentId, exam, entry.subject, user.assigned_class, entry.marks, entry.maxMarks, entry.remarks || null, user.id]
      );
      saved += 1;
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
  return { saved, removed };
}

// A child's marks grouped by exam: [{ exam, subjects: [{ subject, marks, maxMarks, remarks }] }].
async function progressCard(pool, studentId) {
  const [rows] = await pool.query(
    "SELECT exam, subject, marks, max_marks, remarks, updated_at FROM student_marks WHERE student_id = ? ORDER BY exam, subject",
    [studentId]
  );
  const exams = new Map();
  for (const row of rows) {
    if (!exams.has(row.exam)) exams.set(row.exam, []);
    exams.get(row.exam).push({ subject: row.subject, marks: num(row.marks), maxMarks: num(row.max_marks), remarks: row.remarks || "" });
  }
  const order = (name) => {
    const index = DEFAULT_EXAMS.indexOf(name);
    return index < 0 ? DEFAULT_EXAMS.length : index;
  };
  return [...exams].map(([exam, subjects]) => ({ exam, subjects })).sort((a, b) => order(a.exam) - order(b.exam) || a.exam.localeCompare(b.exam));
}

module.exports = { DEFAULT_SUBJECTS, DEFAULT_EXAMS, forClass, save, progressCard };
