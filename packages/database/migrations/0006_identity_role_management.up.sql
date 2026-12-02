ALTER TABLE identity_role
  ADD COLUMN code VARCHAR(64) DEFAULT NULL,
  ADD COLUMN description VARCHAR(255) DEFAULT NULL,
  ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'enabled',
  ADD COLUMN updated_at DATETIME(3) DEFAULT NULL,
  ADD COLUMN deleted_at DATETIME(3) DEFAULT NULL,
  ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1,
  ADD UNIQUE KEY uk_identity_role_code (code);

-- @statement
ALTER TABLE identity_user_role
  ADD KEY idx_identity_user_role_role_id (role_id);
