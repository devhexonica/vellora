-- ============================================================================
-- 001: Store staff-portal students in MySQL, and the class each teacher sees.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/001_portal_students.sql
-- Run it before deploying the server code that reads these columns.
-- ============================================================================

-- One row per student, holding the portal's student record (name, class,
-- roll number, parent mobile, fee slots, ...) as JSON. The columns beside it
-- are copies used for filtering and sorting.
CREATE TABLE IF NOT EXISTS portal_students (
    id           VARCHAR(64)  NOT NULL PRIMARY KEY,
    class_name   VARCHAR(40)  NOT NULL DEFAULT '',
    name         VARCHAR(200) NOT NULL DEFAULT '',
    roll_number  VARCHAR(40)  NOT NULL DEFAULT '',
    data         JSON         NOT NULL,
    updated_by   CHAR(36)     NULL,
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_portal_students_class (class_name),
    CONSTRAINT fk_portal_students_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- The class a teacher or assistant teacher may see (e.g. 'Nursery', 'Jr.KG').
-- NULL means no class: they see no students.
SET @has_column = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'assigned_class'
);
SET @ddl = IF(@has_column = 0, 'ALTER TABLE users ADD COLUMN assigned_class VARCHAR(40) NULL AFTER role', 'SELECT 1');
PREPARE statement FROM @ddl;
EXECUTE statement;
DEALLOCATE PREPARE statement;
