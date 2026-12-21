-- ============================================================================
-- 005: The principal's account (office access in the mobile app), app
-- notifications with phone push, and homework done-tracking with a due date.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/005_principal_notifications.sql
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

-- The principal signs in on the mobile app and has the office's access there.
ALTER TABLE users MODIFY COLUMN role
    ENUM('superadmin', 'admin', 'principal', 'teacher', 'assistant_teacher', 'staff', 'parent') NOT NULL;

-- A staff member whose designation is Principal (or "Principle") gets the role.
-- The server keeps it so whenever the staff list is saved.
UPDATE users u JOIN portal_staff ps ON ps.user_id = u.id
SET u.role = 'principal'
WHERE LOWER(JSON_UNQUOTE(JSON_EXTRACT(ps.data, '$.designation'))) LIKE '%princip%';

-- When the user last opened their notifications (for the unread count).
CALL vellora_add_column('users', 'notifications_seen_at',
    'ALTER TABLE users ADD COLUMN notifications_seen_at DATETIME(3) NULL');

-- The date homework is due (NULL: the next day).
CALL vellora_add_column('homework', 'due_date',
    'ALTER TABLE homework ADD COLUMN due_date DATE NULL AFTER homework_date');
DROP PROCEDURE vellora_add_column;

-- A parent's answer per homework and child: done or not yet.
CREATE TABLE IF NOT EXISTS homework_status (
    homework_id CHAR(36)     NOT NULL,
    student_id  VARCHAR(64)  NOT NULL,
    status      ENUM('done', 'not_yet') NOT NULL,
    updated_by  CHAR(36)     NULL,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (homework_id, student_id),
    KEY idx_homework_status_student (student_id),
    CONSTRAINT fk_homework_status_homework FOREIGN KEY (homework_id) REFERENCES homework(id) ON DELETE CASCADE,
    CONSTRAINT fk_homework_status_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Notifications in the app's inbox. audience: all, parents, staff, class
-- (class_name) or user (user_id, e.g. the nightly homework reminder).
CREATE TABLE IF NOT EXISTS notifications (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    audience    ENUM('all', 'parents', 'staff', 'class', 'user') NOT NULL,
    class_name  VARCHAR(40)  NULL,
    user_id     CHAR(36)     NULL,
    kind        VARCHAR(20)  NOT NULL DEFAULT 'notice',
    title       VARCHAR(120) NOT NULL,
    body        TEXT         NOT NULL,
    data        JSON         NULL,
    created_by  CHAR(36)     NULL,
    created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_notifications_created (created_at),
    KEY idx_notifications_user (user_id, created_at),
    KEY idx_notifications_class (class_name, created_at),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_notifications_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Phones that receive push notifications (Firebase Cloud Messaging tokens).
CREATE TABLE IF NOT EXISTS push_tokens (
    token       VARCHAR(255) NOT NULL PRIMARY KEY,
    user_id     CHAR(36)     NOT NULL,
    platform    VARCHAR(10)  NOT NULL DEFAULT 'android',
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_push_tokens_user (user_id),
    CONSTRAINT fk_push_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Daily jobs already run (the 8 PM homework reminder), so a restart or a
-- second server process never sends them twice.
CREATE TABLE IF NOT EXISTS scheduled_runs (
    job         VARCHAR(40)  NOT NULL,
    run_date    DATE         NOT NULL,
    ran_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (job, run_date)
) ENGINE=InnoDB;
