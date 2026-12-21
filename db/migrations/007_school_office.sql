-- ============================================================================
-- 007: Student attendance, parent-teacher messages, certificates, admission
-- enquiries and inventory. (Staff punch in/out stays in portal_records;
-- backups are files.)
-- Run once, as a MySQL user allowed to change tables (e.g. root):
--   mysql vellora_db < db/migrations/007_school_office.sql
-- Safe to run again.
-- ============================================================================

-- One row per student per school day, marked by the class teacher.
CREATE TABLE IF NOT EXISTS class_attendance (
    student_id  VARCHAR(64)  NOT NULL,
    att_date    DATE         NOT NULL,
    class_name  VARCHAR(40)  NOT NULL,
    status      ENUM('present', 'absent', 'late', 'leave') NOT NULL,
    note        VARCHAR(200) NULL,
    marked_by   CHAR(36)     NULL,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, att_date),
    KEY idx_class_attendance_class (class_name, att_date),
    CONSTRAINT fk_class_attendance_marked_by FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Messages between a child's parents and the class teacher, one conversation
-- per child. The principal can read every conversation.
CREATE TABLE IF NOT EXISTS chat_messages (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    student_id  VARCHAR(64)  NOT NULL,
    sender_id   CHAR(36)     NULL,
    sender_role VARCHAR(30)  NOT NULL,
    body        TEXT         NOT NULL,
    created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_chat_messages_student (student_id, created_at),
    CONSTRAINT fk_chat_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS chat_reads (
    user_id     CHAR(36)     NOT NULL,
    student_id  VARCHAR(64)  NOT NULL,
    read_at     DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_id, student_id),
    CONSTRAINT fk_chat_reads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Register of issued certificates (bonafide, leaving). The number printed on
-- a certificate comes from id.
CREATE TABLE IF NOT EXISTS certificates (
    id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    kind        ENUM('bonafide', 'leaving') NOT NULL,
    student_id  VARCHAR(64)  NOT NULL,
    student_name VARCHAR(200) NOT NULL,
    data        JSON         NOT NULL,
    issued_by   CHAR(36)     NULL,
    issued_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_certificates_student (student_id),
    CONSTRAINT fk_certificates_issued_by FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Admission enquiries from the website form and the office.
CREATE TABLE IF NOT EXISTS admission_enquiries (
    id           CHAR(36)     NOT NULL PRIMARY KEY,
    child_name   VARCHAR(200) NOT NULL,
    dob          DATE         NULL,
    gender       VARCHAR(10)  NOT NULL DEFAULT '',
    class_wanted VARCHAR(40)  NOT NULL DEFAULT '',
    parent_name  VARCHAR(140) NOT NULL DEFAULT '',
    mobile       VARCHAR(15)  NOT NULL,
    email        VARCHAR(200) NOT NULL DEFAULT '',
    message      TEXT         NULL,
    source       ENUM('website', 'office') NOT NULL,
    status       ENUM('new', 'contacted', 'visited', 'admitted', 'not_joining') NOT NULL DEFAULT 'new',
    follow_up    DATE         NULL,
    notes        TEXT         NULL,
    student_id   VARCHAR(64)  NULL,
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    updated_by   CHAR(36)     NULL,
    KEY idx_admission_status (status, created_at),
    CONSTRAINT fk_admission_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Inventory: items with their stock, and every stock change.
CREATE TABLE IF NOT EXISTS inventory_items (
    id           CHAR(36)     NOT NULL PRIMARY KEY,
    name         VARCHAR(140) NOT NULL,
    category     VARCHAR(60)  NOT NULL DEFAULT '',
    unit         VARCHAR(20)  NOT NULL DEFAULT 'pcs',
    quantity     INT          NOT NULL DEFAULT 0,
    min_quantity INT          NOT NULL DEFAULT 0,
    location     VARCHAR(100) NOT NULL DEFAULT '',
    notes        VARCHAR(300) NOT NULL DEFAULT '',
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_inventory_name (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_movements (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    item_id     CHAR(36)     NOT NULL,
    kind        ENUM('in', 'out', 'adjust') NOT NULL,
    quantity    INT          NOT NULL,
    balance     INT          NOT NULL,
    issued_to   VARCHAR(200) NOT NULL DEFAULT '',
    student_id  VARCHAR(64)  NULL,
    note        VARCHAR(300) NOT NULL DEFAULT '',
    created_by  CHAR(36)     NULL,
    created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_inventory_movements_item (item_id, created_at),
    CONSTRAINT fk_inventory_movements_item FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
    CONSTRAINT fk_inventory_movements_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
