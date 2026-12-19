-- ============================================================================
-- Vellora Preschool - Staff, Admin & Teacher Dashboard Database Schema (MySQL 8+)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS vellora_staff
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE vellora_staff;

-- ============================================================================
-- 1. USERS, ROLES & STAFF PROFILES
-- ============================================================================

CREATE TABLE users (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    role            ENUM('superadmin', 'admin', 'teacher', 'assistant_teacher', 'staff') NOT NULL,
    full_name       VARCHAR(150) NOT NULL,
    phone           VARCHAR(30),
    avatar_url      TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at   DATETIME NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE staff_profiles (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    user_id         CHAR(36) NOT NULL UNIQUE,
    employee_code   VARCHAR(40) NOT NULL UNIQUE,
    designation     VARCHAR(100) NOT NULL,
    qualification   VARCHAR(150),
    joining_date    DATE NOT NULL,
    emergency_name  VARCHAR(150),
    emergency_phone VARCHAR(30),
    address         TEXT,
    salary_monthly  DECIMAL(10, 2),
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE sessions (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    user_id         CHAR(36) NOT NULL,
    token_hash      VARCHAR(255) NOT NULL UNIQUE,
    expires_at      DATETIME NOT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================================
-- 2. PROGRAMS & CLASSROOMS
-- ============================================================================

CREATE TABLE programs (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    slug            VARCHAR(50) NOT NULL UNIQUE,
    name            VARCHAR(100) NOT NULL,
    age_min_months  INT NOT NULL,
    age_max_months  INT NOT NULL,
    description     TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE classrooms (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    program_id      CHAR(36) NOT NULL,
    name            VARCHAR(100) NOT NULL,
    academic_year   VARCHAR(20) NOT NULL,
    capacity        INT NOT NULL DEFAULT 20,
    room_number     VARCHAR(30),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_classroom_program FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE classroom_teachers (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    classroom_id    CHAR(36) NOT NULL,
    teacher_id      CHAR(36) NOT NULL,
    is_lead         BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_classroom_teacher (classroom_id, teacher_id),
    CONSTRAINT fk_ct_classroom FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_ct_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================================
-- 3. STUDENTS & PARENTS
-- ============================================================================

CREATE TABLE students (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    admission_no    VARCHAR(40) NOT NULL UNIQUE,
    first_name      VARCHAR(100) NOT NULL,
    last_name       VARCHAR(100) NOT NULL,
    date_of_birth   DATE NOT NULL,
    gender          VARCHAR(20),
    blood_group     VARCHAR(10),
    classroom_id    CHAR(36) NULL,
    program_id      CHAR(36) NOT NULL,
    status          ENUM('active', 'inactive', 'graduated', 'withdrawn') NOT NULL DEFAULT 'active',
    allergies       TEXT,
    medical_notes   TEXT,
    photo_url       TEXT,
    enrolled_at     DATE NOT NULL DEFAULT (CURRENT_DATE),
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_student_classroom FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE SET NULL,
    CONSTRAINT fk_student_program FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE parents (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    full_name       VARCHAR(150) NOT NULL,
    email           VARCHAR(255),
    phone           VARCHAR(30) NOT NULL,
    relation        VARCHAR(40) NOT NULL,
    occupation      VARCHAR(100),
    address         TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE student_parents (
    student_id      CHAR(36) NOT NULL,
    parent_id       CHAR(36) NOT NULL,
    is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (student_id, parent_id),
    CONSTRAINT fk_sp_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    CONSTRAINT fk_sp_parent FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================================
-- 4. ADMISSIONS & INQUIRIES
-- ============================================================================

CREATE TABLE inquiries (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    parent_name     VARCHAR(150) NOT NULL,
    phone           VARCHAR(30) NOT NULL,
    email           VARCHAR(255),
    child_name      VARCHAR(150),
    child_age_months INT,
    program_id      CHAR(36) NULL,
    source          VARCHAR(50) DEFAULT 'website',
    status          ENUM('new', 'contacted', 'tour_scheduled', 'enrolled', 'closed') NOT NULL DEFAULT 'new',
    notes           TEXT,
    assigned_to     CHAR(36) NULL,
    follow_up_at    DATETIME NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_inq_program FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE SET NULL,
    CONSTRAINT fk_inq_assigned FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================================================================
-- 5. ATTENDANCE (Student & Staff)
-- ============================================================================

CREATE TABLE student_attendance (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    student_id      CHAR(36) NOT NULL,
    classroom_id    CHAR(36) NOT NULL,
    attendance_date DATE NOT NULL,
    status          ENUM('present', 'absent', 'late', 'excused') NOT NULL,
    check_in_at     DATETIME NULL,
    check_out_at    DATETIME NULL,
    remarks         TEXT,
    marked_by       CHAR(36) NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_student_att_date (student_id, attendance_date),
    CONSTRAINT fk_sa_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    CONSTRAINT fk_sa_classroom FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_sa_marked_by FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE staff_attendance (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    staff_id        CHAR(36) NOT NULL,
    attendance_date DATE NOT NULL,
    status          ENUM('present', 'absent', 'half_day', 'leave') NOT NULL,
    check_in_at     DATETIME NULL,
    check_out_at    DATETIME NULL,
    remarks         TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_staff_att_date (staff_id, attendance_date),
    CONSTRAINT fk_sta_staff FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================================================
-- 6. TEACHER DASHBOARD: DAILY LOGS, LESSON PLANS & ASSESSMENTS
-- ============================================================================

CREATE TABLE daily_logs (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    student_id      CHAR(36) NOT NULL,
    teacher_id      CHAR(36) NULL,
    log_date        DATE NOT NULL DEFAULT (CURRENT_DATE),
    mood            VARCHAR(30),
    meal_status     VARCHAR(50),
    nap_minutes     INT,
    activities      TEXT,
    teacher_notes   TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_dl_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    CONSTRAINT fk_dl_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE lesson_plans (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    classroom_id    CHAR(36) NOT NULL,
    teacher_id      CHAR(36) NULL,
    title           VARCHAR(200) NOT NULL,
    plan_date       DATE NOT NULL,
    objectives      TEXT,
    materials       TEXT,
    activities      TEXT,
    status          ENUM('planned', 'completed', 'cancelled') NOT NULL DEFAULT 'planned',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_lp_classroom FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_lp_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE assessments (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    student_id      CHAR(36) NOT NULL,
    teacher_id      CHAR(36) NULL,
    term            VARCHAR(50) NOT NULL,
    domain          VARCHAR(80) NOT NULL,
    rating          VARCHAR(30) NOT NULL,
    observations    TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_as_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    CONSTRAINT fk_as_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================================================================
-- 7. FEES & PAYMENTS
-- ============================================================================

CREATE TABLE fee_structures (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    program_id      CHAR(36) NOT NULL,
    name            VARCHAR(120) NOT NULL,
    amount          DECIMAL(10, 2) NOT NULL,
    frequency       ENUM('monthly', 'quarterly', 'annual', 'one_time') NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_fs_program FOREIGN KEY (program_id) REFERENCES programs(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE invoices (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    invoice_no      VARCHAR(50) NOT NULL UNIQUE,
    student_id      CHAR(36) NOT NULL,
    amount_due      DECIMAL(10, 2) NOT NULL,
    due_date        DATE NOT NULL,
    status          ENUM('pending', 'partial', 'paid', 'overdue', 'cancelled') NOT NULL DEFAULT 'pending',
    notes           TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_inv_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE payments (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    invoice_id      CHAR(36) NOT NULL,
    amount_paid     DECIMAL(10, 2) NOT NULL,
    payment_method  ENUM('cash', 'upi', 'card', 'bank_transfer', 'cheque') NOT NULL,
    reference_no    VARCHAR(100),
    paid_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_by     CHAR(36) NULL,
    CONSTRAINT fk_pay_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
    CONSTRAINT fk_pay_recorded_by FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================================================================
-- 8. ANNOUNCEMENTS, MESSAGING & AUDIT LOGS
-- ============================================================================

CREATE TABLE announcements (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    title           VARCHAR(200) NOT NULL,
    body            TEXT NOT NULL,
    audience        ENUM('all', 'staff', 'parents', 'classroom') NOT NULL,
    classroom_id    CHAR(36) NULL,
    published_by    CHAR(36) NULL,
    published_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ann_classroom FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_ann_published_by FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE messages (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    sender_id       CHAR(36) NOT NULL,
    recipient_id    CHAR(36) NOT NULL,
    subject         VARCHAR(200),
    body            TEXT NOT NULL,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_msg_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
    id              CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    actor_id        CHAR(36) NULL,
    action          VARCHAR(100) NOT NULL,
    entity_type     VARCHAR(80) NOT NULL,
    entity_id       CHAR(36),
    details         JSON,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================================================================
-- INDEXES
-- ============================================================================

CREATE INDEX idx_students_classroom ON students(classroom_id);
CREATE INDEX idx_students_program ON students(program_id);
CREATE INDEX idx_student_attendance_date ON student_attendance(attendance_date, classroom_id);
CREATE INDEX idx_staff_attendance_date ON staff_attendance(attendance_date);
CREATE INDEX idx_daily_logs_student_date ON daily_logs(student_id, log_date);
CREATE INDEX idx_invoices_student_status ON invoices(student_id, status);
CREATE INDEX idx_inquiries_status ON inquiries(status);
CREATE INDEX idx_messages_recipient_unread ON messages(recipient_id, is_read);

-- ============================================================================
-- TEMPORARY / SEED DATA (Superadmin, Admin, Teacher, Assistant Teacher, Staff)
-- Note: Replace password_hash values with real bcrypt/argon2 hashes in production!
-- ============================================================================

SET @superadmin_id = '11111111-1111-1111-1111-111111111101';
SET @admin_id      = '11111111-1111-1111-1111-111111111102';
SET @teacher_id    = '11111111-1111-1111-1111-111111111103';
SET @asst_id       = '11111111-1111-1111-1111-111111111104';
SET @staff_id      = '11111111-1111-1111-1111-111111111105';

INSERT INTO users (id, email, password_hash, role, full_name, phone, is_active) VALUES
(@superadmin_id, 'superadmin@vellorapreschool.in', '$2b$10$TEMP_HASH_CHANGE_ME_SUPERADMIN', 'superadmin', 'Vellora Super Admin', '+91-9000000001', TRUE),
(@admin_id,      'admin@vellorapreschool.in',      '$2b$10$TEMP_HASH_CHANGE_ME_ADMIN',      'admin',      'Center Admin',        '+91-9000000002', TRUE),
(@teacher_id,    'teacher@vellorapreschool.in',    '$2b$10$TEMP_HASH_CHANGE_ME_TEACHER',    'teacher',    'Lead Teacher',        '+91-9000000003', TRUE),
(@asst_id,       'assistant@vellorapreschool.in',  '$2b$10$TEMP_HASH_CHANGE_ME_ASST',       'assistant_teacher', 'Assistant Teacher', '+91-9000000004', TRUE),
(@staff_id,      'staff@vellorapreschool.in',      '$2b$10$TEMP_HASH_CHANGE_ME_STAFF',      'staff',      'Front Desk Staff',    '+91-9000000005', TRUE);

INSERT INTO staff_profiles (user_id, employee_code, designation, qualification, joining_date, salary_monthly) VALUES
(@superadmin_id, 'VEL-001', 'Director / Super Admin', 'M.Ed',       '2026-01-01', 0.00),
(@admin_id,      'VEL-002', 'Center Administrator',   'MBA',        '2026-01-15', 45000.00),
(@teacher_id,    'VEL-003', 'Lead Preschool Teacher', 'B.Ed / ECCE','2026-02-01', 32000.00),
(@asst_id,       'VEL-004', 'Assistant Teacher',      'ECCE Diploma','2026-02-01', 20000.00),
(@staff_id,      'VEL-005', 'Front Desk Coordinator', 'B.Com',      '2026-02-10', 18000.00);

INSERT INTO programs (id, slug, name, age_min_months, age_max_months, description) VALUES
(UUID(), 'daycare',   'Daycare',   12, 72, 'Full-day care and supervised activities'),
(UUID(), 'playgroup', 'Playgroup', 18, 30, 'Early socialization and sensory play'),
(UUID(), 'nursery',   'Nursery',   30, 42, 'Foundational literacy, numeracy, and motor skills'),
(UUID(), 'junior-kg', 'Junior KG', 42, 54, 'Pre-primary readiness and creative learning'),
(UUID(), 'senior-kg', 'Senior KG', 54, 72, 'Primary school preparation');
