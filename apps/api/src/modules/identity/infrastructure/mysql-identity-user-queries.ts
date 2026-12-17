import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { permissionMatches } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  IdentityRoleOption,
  IdentityUserListFilter,
  IdentityUserOption,
  IdentityUserOptionFilter,
  IdentityUserOptionPage,
  IdentityUserPage,
} from '../application/ports/identity.repository.js';
import { identityUserStatuses } from '../domain/identity.js';
import { identityRoleStatuses, type IdentityRoleStatus } from '../domain/identity-role.js';
import {
  type IdentityUserSnapshotRow,
  readPermissions,
  mapIdentityUser,
  unsignedIdPlaceholders,
} from './mysql-identity-storage.js';

interface UserListRow extends IdentityUserSnapshotRow {
  last_login_at: string | null;
}

interface CountRow extends RowDataPacket {
  total: string;
}

interface UserOptionRow extends RowDataPacket {
  id: string;
  display_name: string;
  enabled: number;
}

interface RoleOptionRow extends RowDataPacket {
  id: string;
  name: string;
}

interface UserRoleOptionRow extends RoleOptionRow {
  user_id: string;
}

interface RoleGrantRow extends RoleOptionRow {
  status: IdentityRoleStatus;
  permission_code: string | null;
}

export interface IdentityRoleGrant {
  role: IdentityRoleOption;
  status: IdentityRoleStatus;
  permissions: string[];
}

const roleMatch = `SELECT 1 FROM identity_user_role AS ur
  JOIN identity_role AS r ON r.id = ur.role_id
  WHERE ur.user_id = u.id AND r.deleted_at IS NULL`;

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

export function listIdentityUserOptions(
  filter: IdentityUserOptionFilter,
): Promise<IdentityUserOptionPage> {
  const { keyword, page, pageSize } = filter;
  const conditions = keyword
    ? ["(username LIKE ? ESCAPE '!' OR display_name LIKE ? ESCAPE '!')"]
    : [];
  const parameters: (string | number)[] = keyword
    ? [containsPattern(keyword), containsPattern(keyword)]
    : [];
  if (filter.requiredPermissions?.length) {
    conditions.push('enabled = 1');
    for (const permission of filter.requiredPermissions) {
      conditions.push(`EXISTS (SELECT 1 FROM identity_user_role ur
        JOIN identity_role r ON r.id = ur.role_id
        JOIN identity_role_permission rp ON rp.role_id = r.id
        WHERE ur.user_id = identity_user.id AND r.status = ? AND r.deleted_at IS NULL
        AND rp.permission_code IN ('*', ?))`);
      parameters.push(identityRoleStatuses.enabled, permission);
    }
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  return withTransaction(async (connection) => {
    const [[count]] = await connection.execute<CountRow[]>(
      `SELECT COUNT(*) AS total FROM identity_user ${where}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

    const [rows] = await connection.execute<UserOptionRow[]>(
      `SELECT id, display_name, enabled FROM identity_user ${where}
       ORDER BY display_name, id LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    return { items: rows.map(mapUserOption), total, page, pageSize };
  });
}

export async function findIdentityUserOptions(
  ids: readonly string[],
): Promise<Map<string, IdentityUserOption>> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return new Map();

  return withActiveConnection(getPool(), async (executor) => {
    const [rows] = await executor.execute<UserOptionRow[]>(
      `SELECT id, display_name, enabled FROM identity_user
       WHERE id IN (${unsignedIdPlaceholders(uniqueIds)})`,
      uniqueIds,
    );
    return new Map(rows.map((row) => [String(row.id), mapUserOption(row)]));
  });
}

export function lockEnabledIdentityUser(
  id: string,
  requiredPermissions?: readonly string[],
): Promise<boolean> {
  return withActiveConnection(getPool(), async (executor) => {
    if (!('beginTransaction' in executor)) {
      throw new Error('核对账号是否可用时需要业务事务');
    }
    const [[row]] = await executor.execute<(RowDataPacket & { enabled: number })[]>(
      'SELECT enabled FROM identity_user WHERE id = CAST(? AS UNSIGNED) FOR SHARE',
      [id],
    );
    if (row?.enabled !== 1) return false;
    if (!requiredPermissions?.length) return true;
    const permissions = await readPermissions(executor, id);
    return requiredPermissions.every((permission) => permissionMatches(permissions, permission));
  });
}

export async function listIdentityRoles(
  assignmentPermissions?: readonly string[],
): Promise<IdentityRoleOption[]> {
  if (assignmentPermissions === undefined) {
    const [rows] = await getPool().execute<RoleOptionRow[]>(
      'SELECT id, name FROM identity_role WHERE deleted_at IS NULL ORDER BY name, id',
    );
    return rows.map(mapRoleOption);
  }

  const actorPermissions = new Set(assignmentPermissions);
  const grants = await readIdentityRoleGrants(getPool());
  return [...grants.values()]
    .filter(
      ({ status, permissions }) =>
        status === identityRoleStatuses.enabled &&
        permissions.every((permission) => permissionMatches(actorPermissions, permission)),
    )
    .map(({ role }) => role);
}

export async function readIdentityRoleGrants(
  executor: Pick<PoolConnection, 'execute'>,
  roleIdsToLock?: readonly string[],
  lock: 'share' | 'update' = 'share',
): Promise<Map<string, IdentityRoleGrant>> {
  if (roleIdsToLock?.length === 0) return new Map();
  const matchingIds = roleIdsToLock ? `AND r.id IN (${unsignedIdPlaceholders(roleIdsToLock)})` : '';
  const lockClause = lock === 'update' ? 'FOR UPDATE' : 'FOR SHARE';
  const order = roleIdsToLock ? `ORDER BY r.id ${lockClause}` : 'ORDER BY r.name, r.id';
  const [rows] = await executor.execute<RoleGrantRow[]>(
    `SELECT r.id, r.name, r.status, rp.permission_code
     FROM identity_role AS r
     LEFT JOIN identity_role_permission AS rp ON rp.role_id = r.id
     WHERE r.deleted_at IS NULL ${matchingIds}
     ${order}`,
    roleIdsToLock && [...roleIdsToLock],
  );
  const grants = new Map<string, IdentityRoleGrant>();
  for (const row of rows) {
    const id = String(row.id);
    let grant = grants.get(id);
    if (!grant) {
      grant = { role: mapRoleOption(row), status: row.status, permissions: [] };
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
     WHERE ur.user_id IN (${unsignedIdPlaceholders(userIds)}) AND r.deleted_at IS NULL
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

function mapUserOption(row: UserOptionRow): IdentityUserOption {
  return { id: String(row.id), displayName: row.display_name, enabled: row.enabled === 1 };
}

function containsPattern(text: string): string {
  return '%' + text.replace(/[!%_]/g, '!$&') + '%';
}
