-- ============================================================================
-- 008: Marketing Studio. Campaigns (posters and post text) saved on the
-- server, the school's photo library for posters, and which campaign an
-- admission enquiry came from (tracking link / QR code, or asked at the desk).
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/008_marketing.sql
-- Safe to run again.
-- ============================================================================

-- Photos uploaded for posters. The files are in UPLOADS_DIR/marketing.
CREATE TABLE IF NOT EXISTS marketing_photos (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    title       VARCHAR(140) NOT NULL DEFAULT '',
    width       INT UNSIGNED NOT NULL,
    height      INT UNSIGNED NOT NULL,
    bytes       INT UNSIGNED NOT NULL,
    uploaded_by CHAR(36)     NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_marketing_photos_uploaded_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- One campaign: what the poster says, its design, and its tracking code
-- (the link www.../go/<code> and the QR code on the poster).
CREATE TABLE IF NOT EXISTS marketing_campaigns (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    code        VARCHAR(12)  NOT NULL,
    name        VARCHAR(140) NOT NULL,
    template    VARCHAR(40)  NOT NULL DEFAULT 'custom',
    language    VARCHAR(5)   NOT NULL DEFAULT 'en',
    theme       VARCHAR(20)  NOT NULL DEFAULT 'sky',
    headline    VARCHAR(160) NOT NULL DEFAULT '',
    tagline     VARCHAR(240) NOT NULL DEFAULT '',
    points      TEXT         NULL,
    cta         VARCHAR(80)  NOT NULL DEFAULT '',
    caption     TEXT         NULL,
    photo       VARCHAR(80)  NULL,
    show_qr     BOOLEAN      NOT NULL DEFAULT TRUE,
    archived    BOOLEAN      NOT NULL DEFAULT FALSE,
    visits      INT UNSIGNED NOT NULL DEFAULT 0,
    poster_at   DATETIME     NULL,
    created_by  CHAR(36)     NULL,
    updated_by  CHAR(36)     NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_marketing_campaigns_code (code),
    CONSTRAINT fk_marketing_campaigns_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_marketing_campaigns_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- The campaign an enquiry came from (NULL: not known).
SET @has_column = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'admission_enquiries' AND column_name = 'campaign_id'
);
SET @ddl = IF(@has_column = 0,
    'ALTER TABLE admission_enquiries ADD COLUMN campaign_id CHAR(36) NULL AFTER source, ADD KEY idx_admission_campaign (campaign_id), ADD CONSTRAINT fk_admission_campaign FOREIGN KEY (campaign_id) REFERENCES marketing_campaigns(id) ON DELETE SET NULL',
    'SELECT 1');
PREPARE statement FROM @ddl;
EXECUTE statement;
DEALLOCATE PREPARE statement;
