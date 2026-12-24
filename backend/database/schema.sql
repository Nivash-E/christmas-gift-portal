CREATE DATABASE IF NOT EXISTS christmas_gift_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE christmas_gift_portal;

CREATE TABLE IF NOT EXISTS members (
  id CHAR(36) PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  mobile VARCHAR(20) NOT NULL,
  masked_mobile VARCHAR(30) NOT NULL,
  membership_id VARCHAR(100) NOT NULL UNIQUE,
  voting_location_name VARCHAR(150) NULL,
  district VARCHAR(100) NULL,
  is_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_members_mobile (mobile),
  INDEX idx_members_eligible (is_eligible)
) ENGINE=InnoDB;

SET @add_voting_location_name = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE members ADD COLUMN voting_location_name VARCHAR(150) NULL AFTER membership_id',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'members'
    AND column_name = 'voting_location_name'
);
PREPARE stmt FROM @add_voting_location_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

ALTER TABLE members MODIFY COLUMN district VARCHAR(100) NULL;

CREATE TABLE IF NOT EXISTS otp_verifications (
  id CHAR(36) PRIMARY KEY,
  member_id CHAR(36) NULL,
  mobile VARCHAR(20) NOT NULL,
  registration_name VARCHAR(150) NULL,
  registration_voting_location_name VARCHAR(150) NULL,
  otp_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  verified_at DATETIME NULL,
  attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
  resend_count INT UNSIGNED NOT NULL DEFAULT 0,
  request_window_start DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otp_mobile_expires (mobile, expires_at),
  CONSTRAINT fk_otp_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
) ENGINE=InnoDB;

SET @add_registration_name = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE otp_verifications ADD COLUMN registration_name VARCHAR(150) NULL AFTER mobile',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'otp_verifications'
    AND column_name = 'registration_name'
);
PREPARE stmt FROM @add_registration_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @add_registration_voting_location_name = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE otp_verifications ADD COLUMN registration_voting_location_name VARCHAR(150) NULL AFTER registration_name',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'otp_verifications'
    AND column_name = 'registration_voting_location_name'
);
PREPARE stmt FROM @add_registration_voting_location_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS gift_catalog (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255) NOT NULL,
  image_url VARCHAR(500) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Sweet Box','Traditional sweets packed for a joyful celebration','',TRUE,1
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name='Sweet Box');
INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Christmas Cake','A festive Christmas cake for every celebration','',TRUE,2
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name='Christmas Cake');
INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Dry Fruits Box','Premium assortment of nutritious dry fruits','',TRUE,3
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name='Dry Fruits Box');
INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Vesti & Shirt','Traditional veshti paired with a shirt for festive wear','/images/gifts/veshti-shirt.jpg',TRUE,4
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name IN ('Vesti & Shirt','Water Bottle'));
INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Chocolate Hamper','A selection of festive chocolates','',TRUE,5
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name='Chocolate Hamper');
INSERT INTO gift_catalog (id,name,description,image_url,is_active,sort_order)
SELECT UUID(),'Grocery Hamper','Essential grocery items for the festive season','',TRUE,6
WHERE NOT EXISTS (SELECT 1 FROM gift_catalog WHERE name='Grocery Hamper');

SET @has_vesti_shirt = (
  SELECT COUNT(*) FROM gift_catalog WHERE name='Vesti & Shirt'
);

UPDATE gift_catalog
SET name='Vesti & Shirt',
    description='Traditional veshti paired with a shirt for festive wear',
    sort_order=4,
    is_active=TRUE
WHERE name='Water Bottle'
  AND @has_vesti_shirt=0;

UPDATE gift_catalog
SET image_url = CASE name
  WHEN 'Vesti & Shirt' THEN '/images/gifts/veshti-shirt.jpg'
  WHEN 'Chocolate Hamper' THEN '/images/gifts/chocolate-hamper.jpg'
  WHEN 'Grocery Hamper' THEN '/images/gifts/grocery-hamper.jpg'
  ELSE image_url
END
WHERE name IN ('Vesti & Shirt','Water Bottle','Chocolate Hamper','Grocery Hamper');

CREATE TABLE IF NOT EXISTS gift_requests (
  id CHAR(36) PRIMARY KEY,
  member_id CHAR(36) NOT NULL,
  request_status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  gift_id VARCHAR(30) NULL UNIQUE,
  rejection_reason VARCHAR(255) NULL,
  approved_at DATETIME NULL,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gift_request_member (member_id),
  INDEX idx_request_status (request_status),
  CONSTRAINT fk_gift_request_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS gift_request_items (
  id CHAR(36) PRIMARY KEY,
  gift_request_id CHAR(36) NOT NULL,
  gift_catalog_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_request_gift (gift_request_id,gift_catalog_id),
  CONSTRAINT fk_request_item_request FOREIGN KEY (gift_request_id) REFERENCES gift_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_request_item_gift FOREIGN KEY (gift_catalog_id) REFERENCES gift_catalog(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS qr_tokens (
  id CHAR(36) PRIMARY KEY,
  gift_request_id CHAR(36) NOT NULL UNIQUE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  qr_nonce CHAR(64) NOT NULL,
  is_used BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at DATETIME NULL,
  expired_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_qr_request FOREIGN KEY (gift_request_id) REFERENCES gift_requests(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS location_requests (
  id CHAR(36) PRIMARY KEY,
  gift_request_id CHAR(36) NOT NULL,
  location_key ENUM('MLA_OFFICE','THONDAR_ANI') NOT NULL,
  location_name VARCHAR(200) NOT NULL,
  status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  rejection_reason VARCHAR(255) NULL,
  approved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_location_request (gift_request_id),
  INDEX idx_location_status (status),
  CONSTRAINT fk_location_request FOREIGN KEY (gift_request_id) REFERENCES gift_requests(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

SET @keep_legacy_first_posting = (
  SELECT COUNT(*) FROM location_requests WHERE location_key + 0 = 3
);
SET @location_key_migration = IF(
  @keep_legacy_first_posting > 0,
  'ALTER TABLE location_requests MODIFY COLUMN location_key ENUM(''MLA_OFFICE'',''THONDAR_ANI'',''FIRST_POSTING'') NOT NULL',
  'ALTER TABLE location_requests MODIFY COLUMN location_key ENUM(''MLA_OFFICE'',''THONDAR_ANI'') NOT NULL'
);
PREPARE stmt FROM @location_key_migration;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS collection_contacts (
  id CHAR(36) PRIMARY KEY,
  location_request_id CHAR(36) NOT NULL UNIQUE,
  contact_name VARCHAR(150) NOT NULL,
  mobile VARCHAR(20) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_contact_location FOREIGN KEY (location_request_id) REFERENCES location_requests(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) PRIMARY KEY,
  member_id CHAR(36) NULL,
  admin_only BOOLEAN NOT NULL DEFAULT FALSE,
  title VARCHAR(150) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sms_status ENUM('NOT_REQUESTED','PENDING','SENT','FAILED') NOT NULL DEFAULT 'NOT_REQUESTED',
  sms_error VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at DATETIME NULL,
  INDEX idx_notifications_member_read (member_id,is_read),
  CONSTRAINT fk_notification_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS admin_users (
  id CHAR(36) PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('SUPER_ADMIN') NOT NULL DEFAULT 'SUPER_ADMIN',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id CHAR(36) PRIMARY KEY,
  actor_type ENUM('MEMBER','SUPER_ADMIN','SYSTEM') NOT NULL,
  actor_id VARCHAR(100) NULL,
  action VARCHAR(150) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id VARCHAR(100) NULL,
  details_json JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_action_created (action,created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS gift_collections (
  id CHAR(36) PRIMARY KEY,
  gift_request_id CHAR(36) NOT NULL UNIQUE,
  qr_token_id CHAR(36) NOT NULL UNIQUE,
  collected_by CHAR(36) NOT NULL,
  collected_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_collection_request FOREIGN KEY (gift_request_id) REFERENCES gift_requests(id) ON DELETE RESTRICT,
  CONSTRAINT fk_collection_qr FOREIGN KEY (qr_token_id) REFERENCES qr_tokens(id) ON DELETE RESTRICT,
  CONSTRAINT fk_collection_admin FOREIGN KEY (collected_by) REFERENCES admin_users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Local-development demo members only.
-- Remove or replace these records before production deployment.
INSERT INTO members (id,full_name,mobile,masked_mobile,membership_id,district,is_eligible)
VALUES
(UUID(),'Demo Eligible Member','9876543210','98****3210','TVK-DEMO-001','Namakkal',TRUE),
(UUID(),'Demo Ineligible Member','9876543211','98****3211','TVK-DEMO-002','Namakkal',FALSE),
(UUID(),'Demo Member','9361813222','93****3222','TVK-DEMO-003','Namakkal',TRUE)
ON DUPLICATE KEY UPDATE
  full_name=VALUES(full_name),
  masked_mobile=VALUES(masked_mobile),
  membership_id=VALUES(membership_id),
  district=VALUES(district),
  is_eligible=VALUES(is_eligible);
