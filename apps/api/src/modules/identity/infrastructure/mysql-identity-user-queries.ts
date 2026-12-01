import { getPool, withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  IdentityRoleOption,
  IdentityUserListFilter,
  IdentityUserPage,
} from '../application/ports/identity.repository.js';
import { identityUserStatuses } from '../domain/identity.js';
import {
  type IdentityUserSnapshotRow,
  mapIdentityUser,
  unsignedIdPlaceholders,
} from './mysql-identity-storage.js';

interface UserListRow extends IdentityUserSnapshotRow {
  last_login_at: string | null;
}

interface CountRow extends RowDataPacket {
  total: string;
}

interface RoleOptionRow extends RowDataPacket {
  id: string;
  name: string;
}

interface UserRoleOptionRow extends RoleOptionRow {
  user_id: string;
}

interface RoleGrantRow extends RoleOptionRow {
  permission_code: string | null;
}

export interface IdentityRoleGrant {
  role: IdentityRoleOption;
  permissions: string[];
}

const roleMatch = `SELECT 1 FROM identity_user_role AS ur
  JOIN identity_role AS r ON r.id = ur.role_id
  WHERE ur.user_id = u.id`;

export function listIdentityUsers(filter: IdentityUserListFilter): Promise<IdentityUserPage> {
  const { keyword, username, displayName, roleId, status, page, pageSize } = filter;
  const conditions: string[] = [];
  const parameters: (number | string)[] = [];
  if (keyword) {
    const pattern = containsPattern(keyword);
    conditions.push(
      `(u.username LIKE ? ESCAPE '!' OR u.display_name LIKE ? ESCAPE '!'
        OR EXISTS (${roleMatch} AND r.name LIKE ? ESCAPE '!'))`,
    );
    parameters.push(pattern, pattern, pattern);
  }
  if (username) {
    conditions.push("u.username LIKE ? ESCAPE '!'");
    parameters.push(containsPattern(username));
  }
  if (displayName) {
    conditions.push("u.display_name LIKE ? ESCAPE '!'");
    parameters.push(containsPattern(displayName));
  }
  if (roleId) {
    conditions.push(`EXISTS (${roleMatch} AND r.id = CAST(? AS UNSIGNED))`);
    parameters.push(roleId);
  }
  if (status !== undefined) {
    conditions.push('u.enabled = ?');
    parameters.push(status === identityUserStatuses.enabled ? 1 : 0);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  return withTransaction(async (connection) => {
    const [[count]] = await connection.execute<CountRow[]>(
      `SELECT COUNT(*) AS total FROM identity_user AS u ${where}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

    const [rows] = await connection.execute<UserListRow[]>(
      `SELECT u.id, u.username, u.display_name, u.enabled, u.last_login_at
       FROM identity_user AS u ${where}
       ORDER BY u.username, u.id
       LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    const roles = await readUserRoleOptions(
      connection,
      rows.map((row) => String(row.id)),
    );
    const items = rows.map((row) => ({
      ...mapIdentityUser(row),
      roles: roles.get(String(row.id)) ?? [],
      lastLoginAt:
        row.last_login_at === null ? null : row.last_login_at.replace(' ', 'T') + '+08:00',
    }));
    return { items, total, page, pageSize };
  });
}

export async function listIdentityRoles(
  assignmentPermissions?: readonly string[],
): Promise<IdentityRoleOption[]> {
  if (assignmentPermissions === undefined) {
    const [rows] = await getPool().execute<RoleOptionRow[]>(
      'SELECT id, name FROM identity_role ORDER BY name, id',
    );
    return rows.map(mapRoleOption);
  }

  const actorPermissions = new Set(assignmentPermissions);
  const grants = await readIdentityRoleGrants(getPool());
  return [...grants.values()]
    .filter(({ permissions }) =>
      permissions.every((permission) => actorPermissions.has(permission)),
    )
    .map(({ role }) => role);
}

export async function readIdentityRoleGrants(
  executor: Pick<PoolConnection, 'execute'>,
  roleIdsToLock?: readonly string[],
): Promise<Map<string, IdentityRoleGrant>> {
  if (roleIdsToLock?.length === 0) return new Map();
  const where = roleIdsToLock ? `WHERE r.id IN (${unsignedIdPlaceholders(roleIdsToLock)})` : '';
  const order = roleIdsToLock ? 'ORDER BY r.id FOR SHARE' : 'ORDER BY r.name, r.id';
  const [rows] = await executor.execute<RoleGrantRow[]>(
    `SELECT r.id, r.name, rp.permission_code
     FROM identity_role AS r
     LEFT JOIN identity_role_permission AS rp ON rp.role_id = r.id
     ${where} ${order}`,
    roleIdsToLock && [...roleIdsToLock],
  );
  const grants = new Map<string, IdentityRoleGrant>();
  for (const row of rows) {
    const id = String(row.id);
    let grant = grants.get(id);
    if (!grant) {
      grant = { role: mapRoleOption(row), permissions: [] };
      grants.set(id, grant);
    }
    if (row.permission_code !== null) grant.permissions.push(row.permission_code);
  }
  return grants;
}

async function readUserRoleOptions(
  connection: PoolConnection,
  userIds: string[],
): Promise<Map<string, IdentityRoleOption[]>> {
  const options = new Map<string, IdentityRoleOption[]>();
  if (userIds.length === 0) return options;
  const [rows] = await connection.execute<UserRoleOptionRow[]>(
    `SELECT ur.user_id, r.id, r.name
     FROM identity_user_role AS ur
     JOIN identity_role AS r ON r.id = ur.role_id
     WHERE ur.user_id IN (${unsignedIdPlaceholders(userIds)})
     ORDER BY ur.user_id, r.id`,
    userIds,
  );
  for (const row of rows) {
    const id = String(row.user_id);
    const existing = options.get(id);
    if (existing) existing.push(mapRoleOption(row));
    else options.set(id, [mapRoleOption(row)]);
  }
  return options;
}

function mapRoleOption(row: RoleOptionRow): IdentityRoleOption {
  return { id: String(row.id), name: row.name };
}

function containsPattern(text: string): string {
  return '%' + text.replace(/[!%_]/g, '!$&') + '%';
}
