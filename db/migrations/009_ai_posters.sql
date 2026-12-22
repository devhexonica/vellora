-- ============================================================================
-- 009: The daily AI poster. Each day the server asks Claude to design a
-- poster from that day's prompt in the poster planner (10 options a day);
-- Refresh designs the next option. One row per date, slot and option.
-- Also: staff members the principal allows to use Marketing in the app.
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/009_ai_posters.sql
-- Safe to run again.
-- ============================================================================

-- slot: 'main' is the day's poster, 'extra' a second occasion on the same day.
-- status: 'working' while Claude designs it, then 'ready' or 'failed'.
-- The poster image is UPLOADS_DIR/marketing/daily/<id>.jpg.
CREATE TABLE IF NOT EXISTS marketing_ai_posters (
    id            CHAR(36)     NOT NULL PRIMARY KEY,
    poster_date   DATE         NOT NULL,
    slot          VARCHAR(8)   NOT NULL DEFAULT 'main',
    option_no     TINYINT UNSIGNED NOT NULL,
    status        VARCHAR(10)  NOT NULL DEFAULT 'working',
    headline      VARCHAR(240) NOT NULL DEFAULT '',
    occasion      VARCHAR(240) NOT NULL DEFAULT '',
    caption       TEXT         NULL,
    error         VARCHAR(400) NULL,
    model         VARCHAR(60)  NULL,
    input_tokens  INT UNSIGNED NULL,
    output_tokens INT UNSIGNED NULL,
    requested_by  CHAR(36)     NULL,
    picked_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ai_poster_option (poster_date, slot, option_no),
    KEY idx_ai_poster_date (poster_date),
    CONSTRAINT fk_ai_poster_requested_by FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- A staff member (e.g. the marketing teacher) allowed to use Marketing in the app.
SET @has_column = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'marketing_access'
);
SET @ddl = IF(@has_column = 0,
    'ALTER TABLE users ADD COLUMN marketing_access BOOLEAN NOT NULL DEFAULT FALSE',
    'SELECT 1');
PREPARE statement FROM @ddl;
EXECUTE statement;
DEALLOCATE PREPARE statement;
