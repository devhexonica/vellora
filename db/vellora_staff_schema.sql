-- ============================================================================
-- Vellora Preschool - Staff, Admin & Teacher Dashboard Database Schema
-- Target: PostgreSQL 15+ (uses standard SQL types + UUID/TIMESTAMPTZ)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. USERS, ROLES & STAFF PROFILES
-- ============================================================================

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    role            VARCHAR(32) NOT NULL CHECK (role IN ('admin', 'teacher', 'assistant_teacher', 'staff')),
    full_name       VARCHAR(150) NOT NULL,
    phone           VARCHAR(30),
    avatar_url      TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE staff_profiles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    employee_code   VARCHAR(40) NOT NULL UNIQUE,
    designation     VARCHAR(100) NOT NULL,
    qualification   VARCHAR(150),
    joining_date    DATE NOT NULL,
    emergency_name  VARCHAR(150),
    emergency_phone VARCHAR(30),
    address         TEXT,
    salary_monthly  NUMERIC(10, 2),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash      TEXT NOT NULL UNIQUE,
    expires_at      TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. PROGRAMS & CLASSROOMS
-- ============================================================================

CREATE TABLE programs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug            VARCHAR(50) NOT NULL UNIQUE, -- e.g. daycare, playgroup, nursery, junior-kg, senior-kg
    name            VARCHAR(100) NOT NULL,
    age_min_months  INT NOT NULL,
    age_max_months  INT NOT NULL,
    description     TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE classrooms (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id      UUID NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
    name            VARCHAR(100) NOT NULL, -- e.g. "Nursery - Sunshine"
    academic_year   VARCHAR(20) NOT NULL,  -- e.g. "2026-2027"
    capacity        INT NOT NULL DEFAULT 20,
    room_number     VARCHAR(30),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE classroom_teachers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    classroom_id    UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    teacher_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_lead         BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (classroom_id, teacher_id)
);

-- ============================================================================
-- 3. STUDENTS & PARENTS
-- ============================================================================

CREATE TABLE students (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admission_no    VARCHAR(40) NOT NULL UNIQUE,
    first_name      VARCHAR(100) NOT NULL,
    last_name       VARCHAR(100) NOT NULL,
    date_of_birth   DATE NOT NULL,
    gender          VARCHAR(20),
    blood_group     VARCHAR(10),
    classroom_id    UUID REFERENCES classrooms(id) ON DELETE SET NULL,
    program_id      UUID NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
    status          VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'graduated', 'withdrawn')),
    allergies       TEXT,
    medical_notes   TEXT,
    photo_url       TEXT,
    enrolled_at     DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE parents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name       VARCHAR(150) NOT NULL,
    email           VARCHAR(255),
    phone           VARCHAR(30) NOT NULL,
    relation        VARCHAR(40) NOT NULL, -- mother, father, guardian
    occupation      VARCHAR(100),
    address         TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE student_parents (
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    parent_id       UUID NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
    is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (student_id, parent_id)
);

-- ============================================================================
-- 4. ADMISSIONS & INQUIRIES (Admin Dashboard)
-- ============================================================================

CREATE TABLE inquiries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_name     VARCHAR(150) NOT NULL,
    phone           VARCHAR(30) NOT NULL,
    email           VARCHAR(255),
    child_name      VARCHAR(150),
    child_age_months INT,
    program_id      UUID REFERENCES programs(id) ON DELETE SET NULL,
    source          VARCHAR(50) DEFAULT 'website', -- website, walk_in, phone, referral
    status          VARCHAR(30) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'tour_scheduled', 'enrolled', 'closed')),
    notes           TEXT,
    assigned_to     UUID REFERENCES users(id) ON DELETE SET NULL,
    follow_up_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. ATTENDANCE (Student & Staff)
-- ============================================================================

CREATE TABLE student_attendance (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    classroom_id    UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    status          VARCHAR(20) NOT NULL CHECK (status IN ('present', 'absent', 'late', 'excused')),
    check_in_at     TIMESTAMPTZ,
    check_out_at    TIMESTAMPTZ,
    remarks         TEXT,
    marked_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, attendance_date)
);

CREATE TABLE staff_attendance (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    status          VARCHAR(20) NOT NULL CHECK (status IN ('present', 'absent', 'half_day', 'leave')),
    check_in_at     TIMESTAMPTZ,
    check_out_at    TIMESTAMPTZ,
    remarks         TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (staff_id, attendance_date)
);

-- ============================================================================
-- 6. TEACHER DASHBOARD: DAILY LOGS, LESSON PLANS & ASSESSMENTS
-- ============================================================================

CREATE TABLE daily_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    log_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    mood            VARCHAR(30), -- happy, calm, tired, fussy
    meal_status     VARCHAR(50), -- ate_well, partial, refused
    nap_minutes     INT,
    activities      TEXT,
    teacher_notes   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE lesson_plans (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    classroom_id    UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    title           VARCHAR(200) NOT NULL,
    plan_date       DATE NOT NULL,
    objectives      TEXT,
    materials       TEXT,
    activities      TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'completed', 'cancelled')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE assessments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    term            VARCHAR(50) NOT NULL, -- e.g. "Term 1 2026"
    domain          VARCHAR(80) NOT NULL, -- e.g. motor_skills, language, social, cognitive
    rating          VARCHAR(30) NOT NULL, -- emerging, developing, proficient
    observations    TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. FEES & PAYMENTS (Admin Dashboard)
-- ============================================================================

CREATE TABLE fee_structures (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id      UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL, -- e.g. "Monthly Tuition"
    amount          NUMERIC(10, 2) NOT NULL,
    frequency       VARCHAR(20) NOT NULL CHECK (frequency IN ('monthly', 'quarterly', 'annual', 'one_time')),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoices (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_no      VARCHAR(50) NOT NULL UNIQUE,
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    amount_due      NUMERIC(10, 2) NOT NULL,
    due_date        DATE NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue', 'cancelled')),
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id      UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    amount_paid     NUMERIC(10, 2) NOT NULL,
    payment_method  VARCHAR(30) NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque')),
    reference_no    VARCHAR(100),
    paid_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recorded_by     UUID REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================================
-- 8. ANNOUNCEMENTS, MESSAGING & AUDIT LOGS
-- ============================================================================

CREATE TABLE announcements (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title           VARCHAR(200) NOT NULL,
    body            TEXT NOT NULL,
    audience        VARCHAR(30) NOT NULL CHECK (audience IN ('all', 'staff', 'parents', 'classroom')),
    classroom_id    UUID REFERENCES classrooms(id) ON DELETE CASCADE,
    published_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject         VARCHAR(200),
    body            TEXT NOT NULL,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id        UUID REFERENCES users(id) ON DELETE SET NULL,
    action          VARCHAR(100) NOT NULL,
    entity_type     VARCHAR(80) NOT NULL,
    entity_id       UUID,
    details         JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- INDEXES FOR COMMON DASHBOARD QUERIES
-- ============================================================================

CREATE INDEX idx_students_classroom ON students(classroom_id);
CREATE INDEX idx_students_program ON students(program_id);
CREATE INDEX idx_student_attendance_date ON student_attendance(attendance_date, classroom_id);
CREATE INDEX idx_staff_attendance_date ON staff_attendance(attendance_date);
CREATE INDEX idx_daily_logs_student_date ON daily_logs(student_id, log_date);
CREATE INDEX idx_invoices_student_status ON invoices(student_id, status);
CREATE INDEX idx_inquiries_status ON inquiries(status);
CREATE INDEX idx_messages_recipient_unread ON messages(recipient_id, is_read);
