ALTER TABLE identity_user ADD COLUMN last_login_at DATETIME(3) NULL DEFAULT NULL;

-- @statement
INSERT INTO identity_role_permission (role_id, permission_code)
SELECT DISTINCT role.id, added.permission_code
FROM operation_log AS audit
JOIN identity_role AS role ON CAST(role.id AS CHAR) = audit.after_data->>'$.roleId'
JOIN identity_role_permission AS view_grant
  ON view_grant.role_id = role.id AND view_grant.permission_code = 'identity:users:view'
JOIN identity_role_permission AS reset_grant
  ON reset_grant.role_id = role.id AND reset_grant.permission_code = 'identity:users:reset-password'
JOIN identity_role_permission AS disable_grant
  ON disable_grant.role_id = role.id AND disable_grant.permission_code = 'identity:users:disable'
CROSS JOIN (
  SELECT 'identity:users:create' AS permission_code
  UNION ALL SELECT 'identity:users:update'
  UNION ALL SELECT 'identity:users:enable'
  UNION ALL SELECT 'identity:users:assign-roles'
) AS added
LEFT JOIN identity_role_permission AS existing
  ON existing.role_id = role.id AND existing.permission_code = added.permission_code
WHERE audit.actor_id = 0 AND audit.action = 'identity.admin.initialize' AND existing.role_id IS NULL;
