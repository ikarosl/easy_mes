INSERT INTO identity_role_permission (role_id, permission_code)
SELECT DISTINCT role.id, 'identity:users:view'
FROM operation_log AS audit
JOIN identity_role AS role ON CAST(role.id AS CHAR) = audit.after_data->>'$.roleId'
JOIN identity_role_permission AS reset_grant
  ON reset_grant.role_id = role.id AND reset_grant.permission_code = 'identity:users:reset-password'
JOIN identity_role_permission AS disable_grant
  ON disable_grant.role_id = role.id AND disable_grant.permission_code = 'identity:users:disable'
LEFT JOIN identity_role_permission AS view_grant
  ON view_grant.role_id = role.id AND view_grant.permission_code = 'identity:users:view'
WHERE audit.actor_id = 0 AND audit.action = 'identity.admin.initialize' AND view_grant.role_id IS NULL;
