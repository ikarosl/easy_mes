START TRANSACTION;

-- @statement
UPDATE identity_role AS role
JOIN operation_log AS audit
  ON audit.actor_id = 0 AND audit.action = 'identity.admin.initialize'
  AND audit.after_data->>'$.roleId' = CAST(role.id AS CHAR)
LEFT JOIN identity_role_permission AS existing
  ON existing.role_id = role.id AND existing.permission_code = '*'
SET role.version = role.version + 1, role.updated_at = CURRENT_TIMESTAMP(3)
WHERE role.deleted_at IS NULL AND existing.role_id IS NULL;

-- @statement
INSERT INTO identity_role_permission (role_id, permission_code)
SELECT DISTINCT role.id, '*'
FROM identity_role AS role
JOIN operation_log AS audit
  ON audit.actor_id = 0 AND audit.action = 'identity.admin.initialize'
  AND audit.after_data->>'$.roleId' = CAST(role.id AS CHAR)
LEFT JOIN identity_role_permission AS existing
  ON existing.role_id = role.id AND existing.permission_code = '*'
WHERE role.deleted_at IS NULL AND existing.role_id IS NULL;

-- @statement
COMMIT;
