-- ============================================================================
-- 002: Staff accounts in MySQL, and mobile-number login for the mobile app.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/002_staff_accounts.sql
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

-- Teachers, staff and parents sign in on the mobile app with their mobile
-- number (10 digits, no country code); administrators keep signing in on the
-- website with their email.
CALL vellora_add_column('users', 'mobile',
    'ALTER TABLE users ADD COLUMN mobile VARCHAR(15) NULL AFTER phone, ADD UNIQUE KEY uq_users_mobile (mobile)');
CALL vellora_add_column('users', 'must_change_password',
    'ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE AFTER password_hash');
DROP PROCEDURE vellora_add_column;

-- Email is only needed for website (administrator) accounts.
ALTER TABLE users MODIFY COLUMN email VARCHAR(255) NULL;

-- Parents get their own role. 'principal' comes from migration 005; it is
-- listed here too so that running this file again after 005 keeps it.
ALTER TABLE users MODIFY COLUMN role
    ENUM('superadmin', 'admin', 'principal', 'teacher', 'assistant_teacher', 'staff', 'parent') NOT NULL;

-- One row per staff member, holding the staff portal's record (name, Emp ID,
-- designation, salary, dates, ...) as JSON, without any password. user_id is
-- the staff member's mobile-app login account.
CREATE TABLE IF NOT EXISTS portal_staff (
    id          VARCHAR(64)  NOT NULL PRIMARY KEY,
    user_id     CHAR(36)     NULL UNIQUE,
    name        VARCHAR(200) NOT NULL DEFAULT '',
    emp_id      VARCHAR(40)  NOT NULL DEFAULT '',
    data        JSON         NOT NULL,
    updated_by  CHAR(36)     NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_portal_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_portal_staff_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
