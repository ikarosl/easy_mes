import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import type { IdentitySessionKey } from '../domain/identity.js';
import { identityRoleStatuses } from '../domain/identity-role.js';

export interface IdentityUserSnapshotRow extends RowDataPacket {
  id: string;
  username: string;
  display_name: string;
  enabled: number;
}

export interface IdentityUserRow extends IdentityUserSnapshotRow {
  password_hash: string;
}

export interface IdentitySessionRow extends RowDataPacket {
  refresh_token_hash: Buffer;
  expires_at: string;
}

interface PermissionRow extends RowDataPacket {
  permission_code: string;
}

type PasswordAction = 'identity.user.change_password' | 'identity.user.reset_password';

export async function lockUser(
  connection: PoolConnection,
  userId: string,
): Promise<IdentityUserRow | undefined> {
  const [[row]] = await connection.execute<IdentityUserRow[]>(
    `SELECT id, username, display_name, password_hash, enabled
     FROM identity_user WHERE id = CAST(? AS UNSIGNED)
     FOR UPDATE`,
    [userId],
  );
  return row;
}

export async function lockSession(
  connection: PoolConnection,
  session: IdentitySessionKey,
): Promise<IdentitySessionRow | undefined> {
  const [[row]] = await connection.execute<IdentitySessionRow[]>(
    `SELECT refresh_token_hash, expires_at
     FROM identity_session
     WHERE id = CAST(? AS UNSIGNED) AND user_id = CAST(? AS UNSIGNED)
       AND expires_at > CURRENT_TIMESTAMP(3)
     FOR UPDATE`,
    [session.sessionId, session.userId],
  );
  return row;
}

export async function readPermissions(
  connection: PoolConnection | Pool,
  userId: string,
): Promise<string[]> {
  const [rows] = await connection.execute<PermissionRow[]>(
    `SELECT DISTINCT rp.permission_code
     FROM identity_user_role AS ur
     JOIN identity_role AS r ON r.id = ur.role_id
     JOIN identity_role_permission AS rp ON rp.role_id = r.id
     WHERE ur.user_id = CAST(? AS UNSIGNED) AND r.status = ? AND r.deleted_at IS NULL
     ORDER BY rp.permission_code`,
    [userId, identityRoleStatuses.enabled],
  );
  return rows.map((row) => row.permission_code);
}

export async function revokeUserSessions(
  connection: PoolConnection,
  userId: string,
): Promise<number> {
  const [result] = await connection.execute<ResultSetHeader>(
    'DELETE FROM identity_session WHERE user_id = CAST(? AS UNSIGNED)',
    [userId],
  );
  return result.affectedRows;
}

export async function writePassword(
  connection: PoolConnection,
  target: IdentityUserSnapshotRow,
  actorId: string,
  passwordHash: string,
  action: PasswordAction,
): Promise<void> {
  const targetId = String(target.id);
  await connection.execute(
    'UPDATE identity_user SET password_hash = ? WHERE id = CAST(? AS UNSIGNED)',
    [passwordHash, targetId],
  );
  const sessionsRevoked = await revokeUserSessions(connection, targetId);
  const before = mapIdentityUser(target);
  await writeTransactionalAudit(connection, {
    actorId,
    action,
    targetId,
    before,
    after: { ...before, sessionsRevoked },
  });
}

export function mapIdentityUser(user: IdentityUserSnapshotRow) {
  return {
    id: String(user.id),
    username: user.username,
    displayName: user.display_name,
    enabled: user.enabled === 1,
  };
}

export function unsignedIdPlaceholders(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}
