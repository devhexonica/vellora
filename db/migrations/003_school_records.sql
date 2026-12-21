-- ============================================================================
-- 003: The rest of the staff portal's data on the server (attendance, leave,
-- holidays, fee receipts and accounts), homework with photos, exam marks, and
-- parent sign-in by the mobile number on a student's record.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/003_school_records.sql
-- Safe to run again.
-- ============================================================================

DROP PROCEDURE IF EXISTS vellora_add_column;
DELIMITER //
CREATE PROCEDURE vellora_add_column(IN tbl VARCHAR(64), IN col VARCHAR(64), IN ddl TEXT)
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = tbl AND column_name = col
    ) THEN
        SET @sql = ddl;
        PREPARE statement FROM @sql;
        EXECUTE statement;
        DEALLOCATE PREPARE statement;
    END IF;
END //
DELIMITER ;

-- The parent's mobile number from the student record, as 10 digits, so a
-- parent signing in on the app finds their children. Filled in by the server.
CALL vellora_add_column('portal_students', 'parent_mobile',
    'ALTER TABLE portal_students ADD COLUMN parent_mobile VARCHAR(10) NULL AFTER roll_number, ADD KEY idx_portal_students_parent_mobile (parent_mobile)');
DROP PROCEDURE vellora_add_column;

-- Staff portal records by collection: attendance, leaves, holidays, receipts,
-- expenses, rents, otherAccounts. Each row holds the portal's record as JSON;
-- staff_id, student_id and record_date are copied out of it for lookups.
CREATE TABLE IF NOT EXISTS portal_records (
    collection  VARCHAR(32)  NOT NULL,
    id          VARCHAR(80)  NOT NULL,
    staff_id    VARCHAR(64)  NULL,
    student_id  VARCHAR(64)  NULL,
    record_date DATE         NULL,
    data        JSON         NOT NULL,
    updated_by  CHAR(36)     NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (collection, id),
    KEY idx_portal_records_staff (collection, staff_id, record_date),
    KEY idx_portal_records_student (collection, student_id),
    CONSTRAINT fk_portal_records_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Homework a teacher posts for their class, with photos stored on the
-- server's disk (UPLOADS_DIR/homework/<file_name>).
CREATE TABLE IF NOT EXISTS homework (
    id            CHAR(36)     NOT NULL PRIMARY KEY,
    class_name    VARCHAR(40)  NOT NULL,
    title         VARCHAR(150) NOT NULL,
    description   TEXT         NULL,
    homework_date DATE         NOT NULL,
    created_by    CHAR(36)     NULL,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_homework_class_date (class_name, homework_date),
    CONSTRAINT fk_homework_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS homework_files (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    homework_id CHAR(36)     NOT NULL,
    file_name   VARCHAR(80)  NOT NULL,
    width       INT          NOT NULL,
    height      INT          NOT NULL,
    bytes       INT          NOT NULL,
    position    TINYINT      NOT NULL DEFAULT 0,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_homework_files_homework (homework_id),
    CONSTRAINT fk_homework_files_homework FOREIGN KEY (homework_id) REFERENCES homework(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Exam marks: one row per student, exam and subject.
CREATE TABLE IF NOT EXISTS student_marks (
    student_id  VARCHAR(64)  NOT NULL,
    exam        VARCHAR(60)  NOT NULL,
    subject     VARCHAR(40)  NOT NULL,
    class_name  VARCHAR(40)  NOT NULL,
    marks       DECIMAL(6,1) NULL,
    max_marks   DECIMAL(6,1) NULL,
    remarks     VARCHAR(200) NULL,
    updated_by  CHAR(36)     NULL,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, exam, subject),
    KEY idx_student_marks_class (class_name, exam),
    CONSTRAINT fk_student_marks_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
