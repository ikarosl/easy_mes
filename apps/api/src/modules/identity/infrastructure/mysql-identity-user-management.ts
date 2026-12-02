import { withTransaction } from '@mes/database';
import { ALL_PERMISSIONS, permissionMatches } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import type {
  IdentityRoleAssignment,
  IdentityUserPasswordReset,
  IdentityUserRegistration,
  IdentityUserUpdate,
  UserManagementCommand,
  UserManagementFailure,
  UserManagementResult,
} from '../application/ports/identity.repository.js';
import { identityPermissions, type IdentitySessionKey } from '../domain/identity.js';
import { identityRoleStatuses } from '../domain/identity-role.js';
import {
  type IdentityUserSnapshotRow,
  lockSession,
  mapIdentityUser,
  revokeUserSessions,
  unsignedIdPlaceholders,
  writePassword,
} from './mysql-identity-storage.js';
import { type IdentityRoleGrant, readIdentityRoleGrants } from './mysql-identity-user-queries.js';

interface IdRow extends RowDataPacket {
  id: string;
}

interface RoleAssignmentRow extends RowDataPacket {
  user_id: string;
  role_id: string;
}

interface UserWriteContext {
  targets: IdentityUserSnapshotRow[];
  actorPermissions: ReadonlySet<string>;
  roleIdsByUser: ReadonlyMap<string, string[]>;
  roleGrants: ReadonlyMap<string, IdentityRoleGrant>;
}

export function createIdentityUser(
  session: IdentitySessionKey,
  { username, displayName, enabled, roleIds, passwordHash }: IdentityUserRegistration,
): Promise<{ id: string } | UserManagementFailure> {
  return withTransaction(async (connection) => {
    const context = await authorizeUserWrite(
      connection,
      session,
      [],
      identityPermissions.createUser,
      roleIds,
    );
    if (typeof context === 'string') return context;
    if (
      roleIds.length &&
      !permissionMatches(context.actorPermissions, identityPermissions.assignRoles)
    ) {
      return 'forbidden';
    }
    const roleFailure = checkRoleAssignment(context, roleIds);
    if (roleFailure) return roleFailure;

    const inserted = await writeUserNames(
      connection,
      `INSERT INTO identity_user (username, display_name, enabled, password_hash)
       VALUES (?, ?, ?, ?)`,
      [username, displayName, Number(enabled), passwordHash],
    );
    if (!inserted) return 'username-exists';
    const [[{ id }]] = await connection.execute<IdRow[]>(
      'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
    );
    await insertUserRoles(connection, id, roleIds);
    await writeTransactionalAudit(connection, {
      actorId: session.userId,
      action: 'identity.user.create',
      targetId: id,
      before: null,
      after: { id, username, displayName, enabled, roleIds },
    });
    return { id };
  });
}

export function manageIdentityUser(
  session: IdentitySessionKey,
  targetId: string,
  command: UserManagementCommand,
): Promise<UserManagementResult> {
  return withTransaction(async (connection) => {
    const context = await authorizeUserWrite(
      connection,
      session,
      [targetId],
      identityPermissions[command.kind],
      command.kind === 'assignRoles' ? command.roleIds : [],
    );
    if (typeof context === 'string') return context;
    const [target] = context.targets;
    const actorId = session.userId;
    switch (command.kind) {
      case 'assignRoles':
        return assignUserRoles(connection, context, actorId, targetId, command);
      case 'updateUser':
        return updateUserNames(connection, actorId, target, command);
      case 'enableUser':
        return setUserEnabled(connection, actorId, target, true);
      case 'disableUser':
        if (targetId === actorId) return 'self-disable-not-allowed';
        return setUserEnabled(connection, actorId, target, false);
    }
  });
}

export function resetIdentityUserPasswords(
  session: IdentitySessionKey,
  resets: readonly IdentityUserPasswordReset[],
): Promise<UserManagementResult> {
  return withTransaction(async (connection) => {
    const context = await authorizeUserWrite(
      connection,
      session,
      resets.map(({ userId }) => userId),
      identityPermissions.resetPassword,
    );
    if (typeof context === 'string') return context;
    for (const [index, target] of context.targets.entries()) {
      await writePassword(
        connection,
        target,
        session.userId,
        resets[index].passwordHash,
        'identity.user.reset_password',
      );
    }
    return 'updated';
  });
}

async function authorizeUserWrite(
  connection: PoolConnection,
  session: IdentitySessionKey,
  targetIds: readonly string[],
  permission: string,
  selectedRoleIds: readonly string[] = [],
): Promise<UserWriteContext | UserManagementFailure> {
  const userIds = [...new Set([session.userId, ...targetIds])];
  // Operations that lock multiple accounts acquire them in primary key order.
  const [userRows] = await connection.execute<IdentityUserSnapshotRow[]>(
    `SELECT id, username, display_name, enabled
     FROM identity_user
     WHERE id IN (${unsignedIdPlaceholders(userIds)})
     ORDER BY id FOR UPDATE`,
    userIds,
  );
  const users = new Map(userRows.map((row) => [String(row.id), row]));
  if (users.get(session.userId)?.enabled !== 1 || !(await lockSession(connection, session))) {
    return 'session-revoked';
  }

  const roleIdsByUser = await readUserRoleIds(connection, userIds);
  const roleIds = [...new Set([...selectedRoleIds, ...[...roleIdsByUser.values()].flat()])];
  const roleGrants = await readIdentityRoleGrants(connection, roleIds);
  const actorPermissions = new Set(
    (roleIdsByUser.get(session.userId) ?? []).flatMap((id) => {
      const grant = roleGrants.get(id);
      return grant?.status === identityRoleStatuses.enabled ? grant.permissions : [];
    }),
  );
  if (!permissionMatches(actorPermissions, permission)) return 'forbidden';

  const targets: IdentityUserSnapshotRow[] = [];
  for (const targetId of targetIds) {
    const target = users.get(targetId);
    if (!target) return 'not-found';
    // A disabled role can regain its grants when enabled again.
    const targetPermissions = (roleIdsByUser.get(targetId) ?? []).flatMap(
      (id) => roleGrants.get(id)?.permissions ?? [],
    );
    if (!targetPermissions.every((grant) => permissionMatches(actorPermissions, grant))) {
      return 'forbidden';
    }
    targets.push(target);
  }
  return { targets, actorPermissions, roleIdsByUser, roleGrants };
}

async function readUserRoleIds(
  connection: PoolConnection,
  userIds: string[],
): Promise<Map<string, string[]>> {
  const [assignments] = await connection.execute<RoleAssignmentRow[]>(
    `SELECT user_id, role_id FROM identity_user_role
     WHERE user_id IN (${unsignedIdPlaceholders(userIds)})
     ORDER BY user_id, role_id`,
    userIds,
  );
  const roleIdsByUser = new Map<string, string[]>();
  for (const { user_id, role_id } of assignments) {
    const userId = String(user_id);
    const roles = roleIdsByUser.get(userId);
    if (roles) roles.push(String(role_id));
    else roleIdsByUser.set(userId, [String(role_id)]);
  }
  return roleIdsByUser;
}

function checkRoleAssignment(
  { actorPermissions, roleGrants }: UserWriteContext,
  roleIds: string[],
): UserManagementFailure | undefined {
  for (const roleId of roleIds) {
    const role = roleGrants.get(roleId);
    if (role?.status !== identityRoleStatuses.enabled) return 'role-not-found';
    if (!role.permissions.every((permission) => permissionMatches(actorPermissions, permission))) {
      return 'forbidden';
    }
  }
  return undefined;
}

async function assignUserRoles(
  connection: PoolConnection,
  context: UserWriteContext,
  actorId: string,
  targetId: string,
  { roleIds, expectedRoleIds }: IdentityRoleAssignment,
): Promise<UserManagementResult> {
  const previousRoleIds = context.roleIdsByUser.get(targetId) ?? [];
  const currentRoles = new Set(previousRoleIds);
  if (
    currentRoles.size !== expectedRoleIds.length ||
    !expectedRoleIds.every((id) => currentRoles.has(id))
  ) {
    return 'concurrent-modification';
  }
  const requestedRoles = new Set(roleIds);
  const removedRoleIds = previousRoleIds.filter((id) => !requestedRoles.has(id));
  const addedRoleIds = roleIds.filter((id) => !currentRoles.has(id));
  const roleFailure = checkRoleAssignment(context, addedRoleIds);
  if (roleFailure) return roleFailure;
  if (!addedRoleIds.length && !removedRoleIds.length) return 'updated';

  if (
    targetId === actorId &&
    context.actorPermissions.has(ALL_PERMISSIONS) &&
    !roleIds.some((id) => {
      const role = context.roleGrants.get(id);
      return (
        role?.status === identityRoleStatuses.enabled && role.permissions.includes(ALL_PERMISSIONS)
      );
    })
  ) {
    return 'self-lockout';
  }

  if (removedRoleIds.length) {
    await connection.execute(
      `DELETE FROM identity_user_role WHERE user_id = CAST(? AS UNSIGNED)
       AND role_id IN (${unsignedIdPlaceholders(removedRoleIds)})`,
      [targetId, ...removedRoleIds],
    );
  }
  await insertUserRoles(connection, targetId, addedRoleIds);
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'identity.user.assign_roles',
    targetId,
    before: { roleIds: previousRoleIds },
    after: { roleIds },
  });
  return 'updated';
}

async function insertUserRoles(
  connection: PoolConnection,
  userId: string,
  roleIds: string[],
): Promise<void> {
  if (!roleIds.length) return;
  const values = roleIds.map(() => '(CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))').join(', ');
  await connection.execute(
    `INSERT INTO identity_user_role (user_id, role_id) VALUES ${values}`,
    roleIds.flatMap((id) => [userId, id]),
  );
}

async function updateUserNames(
  connection: PoolConnection,
  actorId: string,
  target: IdentityUserSnapshotRow,
  { username, displayName, expectedUsername, expectedDisplayName }: IdentityUserUpdate,
): Promise<UserManagementResult> {
  const before = mapIdentityUser(target);
  if (before.username !== expectedUsername || before.displayName !== expectedDisplayName) {
    return 'concurrent-modification';
  }
  if (before.username === username && before.displayName === displayName) return 'updated';
  const updated = await writeUserNames(
    connection,
    `UPDATE identity_user SET username = ?, display_name = ? WHERE id = CAST(? AS UNSIGNED)`,
    [username, displayName, before.id],
  );
  if (!updated) return 'username-exists';
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'identity.user.update',
    targetId: before.id,
    before,
    after: { ...before, username, displayName },
  });
  return 'updated';
}

async function writeUserNames(
  connection: PoolConnection,
  statement: string,
  parameters: (number | string)[],
): Promise<boolean> {
  try {
    await connection.execute(statement, parameters);
    return true;
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY'
    ) {
      return false;
    }
    throw error;
  }
}

async function setUserEnabled(
  connection: PoolConnection,
  actorId: string,
  target: IdentityUserSnapshotRow,
  enabled: boolean,
): Promise<UserManagementResult> {
  const before = mapIdentityUser(target);
  if (before.enabled === enabled) return 'updated';
  await connection.execute('UPDATE identity_user SET enabled = ? WHERE id = CAST(? AS UNSIGNED)', [
    Number(enabled),
    before.id,
  ]);
  const sessionsRevoked = enabled ? undefined : await revokeUserSessions(connection, before.id);
  await writeTransactionalAudit(connection, {
    actorId,
    action: enabled ? 'identity.user.enable' : 'identity.user.disable',
    targetId: before.id,
    before,
    after: { ...before, enabled, sessionsRevoked },
  });
  return 'updated';
}
