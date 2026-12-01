import { timingSafeEqual } from 'node:crypto';
import { getPool, withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import {
  IdentityRepository,
  type UserCredential,
  type UserManagementCommand,
  type UserManagementResult,
} from '../application/ports/identity.repository.js';
import {
  identityPermissions,
  type IdentityPrincipal,
  type IdentitySession,
  type IdentitySessionKey,
} from '../domain/identity.js';

interface IdRow extends RowDataPacket {
  id: string;
}

interface UserCredentialRow extends RowDataPacket {
  id: string;
  password_hash: string;
}

interface UserRow extends UserCredentialRow {
  username: string;
  display_name: string;
  enabled: number;
}

interface SessionOwnerRow extends RowDataPacket {
  user_id: string;
}

interface SessionRow extends RowDataPacket {
  refresh_token_hash: Buffer;
  expires_at: string;
}

interface PermissionRow extends RowDataPacket {
  permission_code: string;
}

interface PrincipalRow extends RowDataPacket {
  username: string;
  display_name: string;
  permission_code: string | null;
}

type PasswordAction = 'identity.user.change_password' | 'identity.user.reset_password';

const currentUserSession = `FROM identity_session AS s
  JOIN identity_user AS u ON u.id = s.user_id`;
const currentSessionConditions = `WHERE s.id = CAST(? AS UNSIGNED)
  AND u.id = CAST(? AS UNSIGNED)
  AND u.enabled = 1
  AND s.expires_at > CURRENT_TIMESTAMP(3)`;

@Injectable()
export class MysqlIdentityRepository extends IdentityRepository {
  async findLoginCredential(username: string): Promise<UserCredential | undefined> {
    const [[row]] = await getPool().execute<UserCredentialRow[]>(
      'SELECT id, password_hash FROM identity_user WHERE username = ? AND enabled = 1',
      [username],
    );
    return row && { userId: String(row.id), passwordHash: row.password_hash };
  }

  async findSessionCredential(session: IdentitySessionKey): Promise<UserCredential | undefined> {
    const [[row]] = await getPool().execute<UserCredentialRow[]>(
      `SELECT u.id, u.password_hash
       ${currentUserSession}
       ${currentSessionConditions}`,
      [session.sessionId, session.userId],
    );
    return row && { userId: String(row.id), passwordHash: row.password_hash };
  }

  createSession(
    credential: UserCredential,
    refreshDigest: Uint8Array,
    expiresAt: Date,
  ): Promise<IdentitySession | undefined> {
    return withTransaction(async (connection) => {
      const user = await lockUser(connection, credential.userId);
      if (!user || user.enabled !== 1 || user.password_hash !== credential.passwordHash) {
        return undefined;
      }
      await connection.execute(
        `INSERT INTO identity_session (user_id, refresh_token_hash, expires_at)
         VALUES (CAST(? AS UNSIGNED), ?, ?)`,
        [credential.userId, Buffer.from(refreshDigest), expiresAt],
      );
      const [[session]] = await connection.execute<IdRow[]>(
        'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
      );
      return {
        expiresAt,
        principal: await readUserPrincipal(connection, user, session.id),
      };
    });
  }

  async findPrincipal(session: IdentitySessionKey): Promise<IdentityPrincipal | undefined> {
    const [rows] = await getPool().execute<PrincipalRow[]>(
      `SELECT u.username, u.display_name, rp.permission_code
       ${currentUserSession}
       LEFT JOIN identity_user_role AS ur ON ur.user_id = u.id
       LEFT JOIN identity_role AS r ON r.id = ur.role_id
       LEFT JOIN identity_role_permission AS rp ON rp.role_id = r.id
       ${currentSessionConditions}
       ORDER BY rp.permission_code`,
      [session.sessionId, session.userId],
    );
    const [user] = rows;
    if (!user) return undefined;

    const permissions = new Set<string>();
    for (const row of rows) {
      if (row.permission_code !== null) permissions.add(row.permission_code);
    }
    return {
      ...session,
      username: user.username,
      displayName: user.display_name,
      permissions: [...permissions],
    };
  }

  rotateSession(
    sessionId: string,
    currentDigest: Uint8Array,
    nextDigest: Uint8Array,
  ): Promise<IdentitySession | undefined> {
    return withLockedSession(sessionId, async (connection, user, session) => {
      if (!timingSafeEqual(session.refresh_token_hash, currentDigest)) return undefined;

      await connection.execute(
        `UPDATE identity_session
         SET refresh_token_hash = ?
         WHERE id = CAST(? AS UNSIGNED)`,
        [Buffer.from(nextDigest), sessionId],
      );
      return {
        expiresAt: new Date(session.expires_at.replace(' ', 'T') + '+08:00'),
        principal: await readUserPrincipal(connection, user, sessionId),
      };
    });
  }

  async revokeSession(
    sessionId: string,
    refreshDigest: Uint8Array,
    authorizedSession: IdentitySessionKey | undefined,
  ): Promise<'revoked-or-inactive' | 'invalid-refresh-token'> {
    const result = await withLockedSession(sessionId, async (connection, user, session) => {
      const bearerMatches =
        authorizedSession?.userId === String(user.id) && authorizedSession?.sessionId === sessionId;
      if (!bearerMatches && !timingSafeEqual(session.refresh_token_hash, refreshDigest)) {
        return 'invalid-refresh-token' as const;
      }
      await connection.execute('DELETE FROM identity_session WHERE id = CAST(? AS UNSIGNED)', [
        sessionId,
      ]);
      return 'revoked-or-inactive' as const;
    });
    return result ?? 'revoked-or-inactive';
  }

  changePassword(
    session: IdentitySessionKey,
    currentHash: string,
    nextHash: string,
  ): Promise<boolean> {
    return withTransaction(async (connection) => {
      const user = await lockUser(connection, session.userId);
      if (!user || user.enabled !== 1 || user.password_hash !== currentHash) return false;
      if (!(await lockSession(connection, session))) return false;

      await writePassword(
        connection,
        user,
        session.userId,
        nextHash,
        'identity.user.change_password',
      );
      return true;
    });
  }

  manageUser(
    session: IdentitySessionKey,
    targetId: string,
    command: UserManagementCommand,
  ): Promise<UserManagementResult> {
    return withTransaction(async (connection) => {
      // Use a consistent order when operations involve two users.
      const [firstId, secondId] = [session.userId, targetId].sort();
      const first = await lockUser(connection, firstId);
      const second = firstId === secondId ? first : await lockUser(connection, secondId);
      const actorFirst = firstId === session.userId;
      const actor = actorFirst ? first : second;
      const target = actorFirst ? second : first;

      if (!actor || actor.enabled !== 1 || !(await lockSession(connection, session))) {
        return 'session-revoked';
      }
      const permissions = await readPermissions(connection, session.userId);
      if (!permissions.includes(identityPermissions[command.kind])) return 'forbidden';
      if (!target) return 'not-found';

      if (command.kind === 'resetPassword') {
        await writePassword(
          connection,
          target,
          session.userId,
          command.passwordHash,
          'identity.user.reset_password',
        );
      } else if (target.enabled === 1) {
        await connection.execute(
          'UPDATE identity_user SET enabled = 0 WHERE id = CAST(? AS UNSIGNED)',
          [targetId],
        );
        const sessionsRevoked = await revokeUserSessions(connection, targetId);
        const before = userAuditSnapshot(target);
        await writeTransactionalAudit(connection, {
          actorId: session.userId,
          action: 'identity.user.disable',
          targetId,
          before,
          after: { ...before, enabled: false, sessionsRevoked },
        });
      }
      return 'updated';
    });
  }
}

async function lockUser(connection: PoolConnection, userId: string): Promise<UserRow | undefined> {
  const [[row]] = await connection.execute<UserRow[]>(
    `SELECT id, username, display_name, password_hash, enabled
     FROM identity_user WHERE id = CAST(? AS UNSIGNED)
     FOR UPDATE`,
    [userId],
  );
  return row;
}

async function lockSession(
  connection: PoolConnection,
  session: IdentitySessionKey,
): Promise<SessionRow | undefined> {
  const [[row]] = await connection.execute<SessionRow[]>(
    `SELECT refresh_token_hash, expires_at
     FROM identity_session
     WHERE id = CAST(? AS UNSIGNED) AND user_id = CAST(? AS UNSIGNED)
       AND expires_at > CURRENT_TIMESTAMP(3)
     FOR UPDATE`,
    [session.sessionId, session.userId],
  );
  return row;
}

async function withLockedSession<T>(
  sessionId: string,
  useSession: (connection: PoolConnection, user: UserRow, session: SessionRow) => Promise<T>,
): Promise<T | undefined> {
  // Discover the owner without locking. Recheck the session after locking the user.
  const [[owner]] = await getPool().execute<SessionOwnerRow[]>(
    'SELECT user_id FROM identity_session WHERE id = CAST(? AS UNSIGNED)',
    [sessionId],
  );
  if (!owner) return undefined;

  const userId = String(owner.user_id);
  return withTransaction(async (connection) => {
    const user = await lockUser(connection, userId);
    if (!user || user.enabled !== 1) return undefined;
    const session = await lockSession(connection, { userId, sessionId });
    return session && useSession(connection, user, session);
  });
}

async function readPermissions(connection: PoolConnection, userId: string): Promise<string[]> {
  const [rows] = await connection.execute<PermissionRow[]>(
    `SELECT DISTINCT rp.permission_code
     FROM identity_user_role AS ur
     JOIN identity_role AS r ON r.id = ur.role_id
     JOIN identity_role_permission AS rp ON rp.role_id = r.id
     WHERE ur.user_id = CAST(? AS UNSIGNED)
     ORDER BY rp.permission_code`,
    [userId],
  );
  return rows.map((row) => row.permission_code);
}

async function readUserPrincipal(
  connection: PoolConnection,
  user: UserRow,
  sessionId: string,
): Promise<IdentityPrincipal> {
  const userId = String(user.id);
  return {
    userId,
    sessionId,
    username: user.username,
    displayName: user.display_name,
    permissions: await readPermissions(connection, userId),
  };
}

async function revokeUserSessions(connection: PoolConnection, userId: string): Promise<number> {
  const [result] = await connection.execute<ResultSetHeader>(
    'DELETE FROM identity_session WHERE user_id = CAST(? AS UNSIGNED)',
    [userId],
  );
  return result.affectedRows;
}

async function writePassword(
  connection: PoolConnection,
  target: UserRow,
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
  const before = userAuditSnapshot(target);
  await writeTransactionalAudit(connection, {
    actorId,
    action,
    targetId,
    before,
    after: { ...before, sessionsRevoked },
  });
}

function userAuditSnapshot(user: UserRow) {
  return {
    id: String(user.id),
    username: user.username,
    displayName: user.display_name,
    enabled: user.enabled === 1,
  };
}
