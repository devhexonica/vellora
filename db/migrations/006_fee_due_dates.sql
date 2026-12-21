-- ============================================================================
-- 006: Fee due dates, one per fee slot for the whole school (Kit, the three
-- installments, Sports / Annual Day). The server reminds parents in the app
-- before and on a slot's due date, and weekly while it is unpaid.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/006_fee_due_dates.sql
-- Safe to run again.
-- ============================================================================

CREATE TABLE IF NOT EXISTS fee_due_dates (
    slot_key    VARCHAR(40) NOT NULL PRIMARY KEY,
    due_date    DATE        NOT NULL,
    updated_by  CHAR(36)    NULL,
    updated_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_fee_due_dates_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
