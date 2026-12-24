import { withTransaction } from '@mes/database';
import { ALL_PERMISSIONS, permissionMatches } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { declaredIdentityRolePermissionCodes } from '../application/identity-role-permission-catalog.js';
import type {
  IdentityRoleChange,
  IdentityRoleFailure,
  IdentityRoleFields,
  IdentityRoleListFilter,
  IdentityRolePage,
  IdentityRolePermissionState,
  IdentityRoleRepository,
} from '../application/ports/identity-role.repository.js';
import {
  type IdentityRole,
  type IdentityRoleStatus,
  identityRolePermissions,
  identityRoleStatuses,
} from '../domain/identity-role.js';
import type { IdentitySessionKey } from '../domain/identity.js';
import { lockSession, lockUser } from './mysql-identity-storage.js';
import { type IdentityRoleGrant, readIdentityRoleGrants } from './mysql-identity-user-queries.js';

interface RoleRow extends RowDataPacket {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: IdentityRoleStatus;
  updated_at: string | null;
  version: number;
}

interface RoleListRow extends RoleRow {
  user_count: string;
}

interface CountRow extends RowDataPacket {
  total: string;
}

interface RoleIdRow extends RowDataPacket {
  role_id: string;
}

interface RoleAuthorization {
  actorRoleIds: string[];
  grants: ReadonlyMap<string, IdentityRoleGrant>;
  actorPermissions: ReadonlySet<string>;
  targetPermissions: string[];
}

type RoleChangeResult = 'updated' | IdentityRoleFailure;

const roleColumns = 'r.id, r.name, r.code, r.description, r.status, r.updated_at, r.version';
const roleSelection = 'SELECT ' + roleColumns + ' FROM identity_role AS r';
const roleVersionCondition =
  'WHERE id = CAST(? AS UNSIGNED) AND version = ? AND deleted_at IS NULL';
const roleUpdateVersion = 'updated_at = CURRENT_TIMESTAMP(3), version = version + 1';

@Injectable()
export class MysqlIdentityRoleRepository implements IdentityRoleRepository {
  list(filter: IdentityRoleListFilter): Promise<IdentityRolePage> {
    const { keyword, name, code, status, page, pageSize } = filter;
    const conditions = ['r.deleted_at IS NULL'];
    const parameters: (number | string)[] = [];
    if (keyword) {
      const pattern = containsPattern(keyword);
      conditions.push(
        "(r.name LIKE ? ESCAPE '!' OR r.code LIKE ? ESCAPE '!' OR r.description LIKE ? ESCAPE '!')",
      );
      parameters.push(pattern, pattern, pattern);
    }
    if (name) {
      conditions.push("r.name LIKE ? ESCAPE '!'");
      parameters.push(containsPattern(name));
    }
    if (code) {
      conditions.push("r.code LIKE ? ESCAPE '!'");
      parameters.push(containsPattern(code));
    }
    if (status !== undefined) {
      conditions.push('r.status = ?');
      parameters.push(status);
    }
    const where = conditions.join(' AND ');

    return withTransaction(async (connection) => {
      const [[count]] = await connection.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM identity_role AS r WHERE ${where}`,
        parameters,
      );
      const total = Number(count.total);
      if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

      const [rows] = await connection.execute<RoleListRow[]>(
        `SELECT ${roleColumns},
                (SELECT COUNT(*) FROM identity_user_role AS ur WHERE ur.role_id = r.id) AS user_count
         FROM identity_role AS r WHERE ${where}
         ORDER BY r.id DESC LIMIT ? OFFSET ?`,
        [...parameters, pageSize, (page - 1) * pageSize],
      );
      return {
        items: rows.map((row) => ({ ...mapRole(row), userCount: Number(row.user_count) })),
        total,
        page,
        pageSize,
      };
    });
  }

  create(
    session: IdentitySessionKey,
    fields: IdentityRoleFields,
  ): Promise<{ id: string } | IdentityRoleFailure> {
    return withTransaction(async (connection) => {
      const authorization = await authorizeRoleAction(
        connection,
        session,
        identityRolePermissions.create,
      );
      if (typeof authorization === 'string') return authorization;

      const result = await writeRoleFields(
        connection,
        `INSERT INTO identity_role (name, code, description, status, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(3))`,
        [fields.name, fields.code, fields.description ?? null, fields.status],
      );
      if (typeof result === 'string') return result;

      const [[row]] = await connection.execute<RoleRow[]>(
        `${roleSelection} WHERE r.id = LAST_INSERT_ID()`,
      );
      const after = mapRole(row);
      await writeTransactionalAudit(connection, {
        actorId: session.userId,
        action: 'identity.role.create',
        targetId: after.id,
        before: null,
        after,
      });
      return { id: after.id };
    });
  }

  getPermissions(
    session: IdentitySessionKey,
    roleId: string,
  ): Promise<IdentityRolePermissionState | IdentityRoleFailure> {
    return withTransaction(async (connection) => {
      const authorization = await authorizeRoleAction(
        connection,
        session,
        identityRolePermissions.assignPermissions,
        roleId,
      );
      if (typeof authorization === 'string') return authorization;

      const role = await readLockedRole(connection, roleId);
      if (!role) return 'not-found';
      return {
        permissionCodes: authorization.targetPermissions,
        actorPermissions: authorization.actorPermissions,
        version: role.version,
      };
    });
  }

  change(
    session: IdentitySessionKey,
    roleId: string,
    command: IdentityRoleChange,
  ): Promise<RoleChangeResult> {
    return withTransaction(async (connection) => {
      const authorization = await authorizeRoleAction(
        connection,
        session,
        identityRolePermissions[command.kind],
        roleId,
        'update',
      );
      if (typeof authorization === 'string') return authorization;

      const current = await readLockedRole(connection, roleId);
      if (!current) return 'not-found';
      if (current.version !== command.version) return 'concurrent-modification';

      const actorId = session.userId;
      switch (command.kind) {
        case 'update':
          return updateRole(connection, actorId, current, command.fields, authorization);
        case 'delete':
          return deleteRole(connection, actorId, current);
        case 'assignPermissions':
          return assignRolePermissions(
            connection,
            actorId,
            current,
            command.permissionCodes,
            authorization,
          );
      }
    });
  }
}

async function authorizeRoleAction(
  connection: PoolConnection,
  session: IdentitySessionKey,
  requiredPermission: string,
  targetId?: string,
  lock: 'share' | 'update' = 'share',
): Promise<RoleAuthorization | IdentityRoleFailure> {
  // User and session first, then acquire all relevant role locks in primary key order.
  const actor = await lockUser(connection, session.userId);
  if (actor?.enabled !== 1 || !(await lockSession(connection, session))) return 'session-revoked';

  // User-role assignments are stable while the actor's user row is locked.
  const [assignments] = await connection.execute<RoleIdRow[]>(
    `SELECT role_id FROM identity_user_role
     WHERE user_id = CAST(? AS UNSIGNED)
     ORDER BY role_id`,
    [session.userId],
  );
  const actorRoleIds = assignments.map(({ role_id }) => String(role_id));
  const roleIds = targetId ? [...new Set([...actorRoleIds, targetId])] : actorRoleIds;
  const grants = await readIdentityRoleGrants(connection, roleIds, lock);
  const actorPermissions = new Set(activePermissions(actorRoleIds, grants));
  if (!permissionMatches(actorPermissions, requiredPermission)) return 'forbidden';

  const target = targetId ? grants.get(targetId) : undefined;
  if (targetId && !target) return 'not-found';

  // Disabled grants remain in scope so they cannot be activated or edited by a lower-privilege actor.
  const targetPermissions = target?.permissions ?? [];
  if (!targetPermissions.every((code) => permissionMatches(actorPermissions, code))) {
    return 'forbidden';
  }
  return { actorRoleIds, grants, actorPermissions, targetPermissions };
}

function activePermissions(
  roleIds: readonly string[],
  grants: ReadonlyMap<string, IdentityRoleGrant>,
): string[] {
  return roleIds.flatMap((id) => {
    const grant = grants.get(id);
    return grant?.status === identityRoleStatuses.enabled ? grant.permissions : [];
  });
}

function losesOwnPermissions(
  authorization: RoleAuthorization,
  current: IdentityRole,
  nextStatus: IdentityRoleStatus,
  nextPermissions: readonly string[],
): boolean {
  if (
    current.status !== identityRoleStatuses.enabled ||
    !authorization.actorRoleIds.includes(current.id)
  ) {
    return false;
  }

  const otherRoleIds = authorization.actorRoleIds.filter((id) => id !== current.id);
  const remaining = activePermissions(otherRoleIds, authorization.grants);
  if (nextStatus === identityRoleStatuses.enabled) remaining.push(...nextPermissions);
  const remainingPermissions = new Set(remaining);
  return authorization.targetPermissions.some(
    (code) => !permissionMatches(remainingPermissions, code),
  );
}

async function readLockedRole(
  connection: PoolConnection,
  roleId: string,
): Promise<IdentityRole | undefined> {
  const [[row]] = await connection.execute<RoleRow[]>(
    `${roleSelection} WHERE r.id = CAST(? AS UNSIGNED) AND r.deleted_at IS NULL FOR SHARE`,
    [roleId],
  );
  return row && mapRole(row);
}

async function updateRole(
  connection: PoolConnection,
  actorId: string,
  current: IdentityRole,
  fields: IdentityRoleFields,
  authorization: RoleAuthorization,
): Promise<RoleChangeResult> {
  if (losesOwnPermissions(authorization, current, fields.status, authorization.targetPermissions)) {
    return 'self-lockout';
  }
  const description = fields.description === undefined ? current.description : fields.description;
  const result = await writeRoleFields(
    connection,
    `UPDATE identity_role SET name = ?, code = ?, description = ?, status = ?, ${roleUpdateVersion}
     ${roleVersionCondition}`,
    [fields.name, fields.code, description, fields.status, current.id, current.version],
  );
  if (typeof result === 'string') return result;
  if (result.affectedRows !== 1) return 'concurrent-modification';

  const after = await readLockedRole(connection, current.id);
  if (!after) throw new Error('角色更新后无法读取');
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'identity.role.update',
    targetId: current.id,
    before: current,
    after,
  });
  return 'updated';
}

async function deleteRole(
  connection: PoolConnection,
  actorId: string,
  current: IdentityRole,
): Promise<RoleChangeResult> {
  const [[member]] = await connection.execute<RoleIdRow[]>(
    `SELECT role_id FROM identity_user_role
     WHERE role_id = CAST(? AS UNSIGNED) LIMIT 1 FOR SHARE`,
    [current.id],
  );
  if (member) return 'role-in-use';

  const [result] = await connection.execute<ResultSetHeader>(
    `UPDATE identity_role SET status = ?, deleted_at = CURRENT_TIMESTAMP(3), ${roleUpdateVersion}
     ${roleVersionCondition}`,
    [identityRoleStatuses.disabled, current.id, current.version],
  );
  if (result.affectedRows !== 1) return 'concurrent-modification';

  await writeTransactionalAudit(connection, {
    actorId,
    action: 'identity.role.delete',
    targetId: current.id,
    before: current,
    after: {
      id: current.id,
      deleted: true,
      status: identityRoleStatuses.disabled,
      version: current.version + 1,
    },
  });
  return 'updated';
}

async function assignRolePermissions(
  connection: PoolConnection,
  actorId: string,
  current: IdentityRole,
  permissionCodes: readonly string[],
  authorization: RoleAuthorization,
): Promise<RoleChangeResult> {
  const currentPermissions = new Set(authorization.targetPermissions);
  const nextPermissions = new Set(permissionCodes);
  if (currentPermissions.has(ALL_PERMISSIONS)) {
    const unchanged =
      currentPermissions.size === nextPermissions.size &&
      permissionCodes.every((code) => currentPermissions.has(code));
    return unchanged ? 'updated' : 'forbidden';
  }
  if (nextPermissions.has(ALL_PERMISSIONS)) return 'forbidden';

  const added = permissionCodes.filter((code) => !currentPermissions.has(code));
  if (!added.every((code) => declaredIdentityRolePermissionCodes.has(code)))
    return 'unknown-permission';
  if (!permissionCodes.every((code) => permissionMatches(authorization.actorPermissions, code))) {
    return 'forbidden';
  }
  if (losesOwnPermissions(authorization, current, current.status, permissionCodes))
    return 'self-lockout';

  const [result] = await connection.execute<ResultSetHeader>(
    `UPDATE identity_role SET ${roleUpdateVersion} ${roleVersionCondition}`,
    [current.id, current.version],
  );
  if (result.affectedRows !== 1) return 'concurrent-modification';

  const removed = authorization.targetPermissions.filter((code) => !nextPermissions.has(code));
  if (removed.length > 0) {
    const placeholders = removed.map(() => '?').join(', ');
    await connection.execute(
      `DELETE FROM identity_role_permission WHERE role_id = CAST(? AS UNSIGNED)
       AND permission_code IN (${placeholders})`,
      [current.id, ...removed],
    );
  }
  if (added.length > 0) {
    const values = added.map(() => '(CAST(? AS UNSIGNED), ?)').join(', ');
    await connection.execute(
      `INSERT INTO identity_role_permission (role_id, permission_code) VALUES ${values}`,
      added.flatMap((code) => [current.id, code]),
    );
  }
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'identity.role.assign_permissions',
    targetId: current.id,
    before: { permissionCodes: authorization.targetPermissions, version: current.version },
    after: { permissionCodes: [...permissionCodes].sort(), version: current.version + 1 },
  });
  return 'updated';
}

async function writeRoleFields(
  connection: PoolConnection,
  statement: string,
  parameters: (string | number | null)[],
): Promise<ResultSetHeader | 'name-exists' | 'code-exists'> {
  try {
    const [result] = await connection.execute<ResultSetHeader>(statement, parameters);
    return result;
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY' &&
      'sqlMessage' in error &&
      typeof error.sqlMessage === 'string'
    ) {
      const key = /'([^']+)'$/.exec(error.sqlMessage)?.[1]?.split('.').at(-1);
      if (key === 'uk_identity_role_name') return 'name-exists';
      if (key === 'uk_identity_role_code') return 'code-exists';
    }
    throw error;
  }
}

function mapRole(row: RoleRow): IdentityRole {
  return {
    id: String(row.id),
    name: row.name,
    code: row.code,
    description: row.description,
    status: row.status,
    updatedAt: row.updated_at === null ? null : row.updated_at.replace(' ', 'T') + '+08:00',
    version: row.version,
  };
}

function containsPattern(text: string): string {
  return '%' + text.replace(/[!%_]/g, '!$&') + '%';
}
