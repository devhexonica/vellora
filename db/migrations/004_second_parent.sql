-- ============================================================================
-- 004: A second parent per student. Both parents' mobile numbers sign in to
-- the Vellora app and see the child (parent_mobile and parent_mobile_2).
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/004_second_parent.sql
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

-- The second parent's mobile number from the student record (parent2Mobile),
-- as 10 digits. Filled in by the server.
CALL vellora_add_column('portal_students', 'parent_mobile_2',
    'ALTER TABLE portal_students ADD COLUMN parent_mobile_2 VARCHAR(10) NULL AFTER parent_mobile, ADD KEY idx_portal_students_parent_mobile_2 (parent_mobile_2)');
DROP PROCEDURE vellora_add_column;
