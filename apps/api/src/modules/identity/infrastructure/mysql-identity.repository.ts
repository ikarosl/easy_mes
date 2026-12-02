import { timingSafeEqual } from 'node:crypto';
import { getPool, withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  IdentityRepository,
  type UserCredential,
} from '../application/ports/identity.repository.js';
import type { IdentityPrincipal, IdentitySession, IdentitySessionKey } from '../domain/identity.js';
import { identityRoleStatuses } from '../domain/identity-role.js';
import {
  type IdentitySessionRow,
  type IdentityUserRow,
  lockSession,
  lockUser,
  readPermissions,
  writePassword,
} from './mysql-identity-storage.js';
import {
  createIdentityUser,
  manageIdentityUser,
  resetIdentityUserPasswords,
} from './mysql-identity-user-management.js';
import {
  findIdentityUserOptions,
  listIdentityRoles,
  listIdentityUserOptions,
  listIdentityUsers,
  lockEnabledIdentityUser,
} from './mysql-identity-user-queries.js';

interface IdRow extends RowDataPacket {
  id: string;
}

interface UserCredentialRow extends RowDataPacket {
  id: string;
  password_hash: string;
}

interface SessionOwnerRow extends RowDataPacket {
  user_id: string;
}

interface PrincipalRow extends RowDataPacket {
  username: string;
  display_name: string;
  permission_code: string | null;
}

const currentUserSession = `FROM identity_session AS s
  JOIN identity_user AS u ON u.id = s.user_id`;
const currentSessionConditions = `WHERE s.id = CAST(? AS UNSIGNED)
  AND u.id = CAST(? AS UNSIGNED)
  AND u.enabled = 1
  AND s.expires_at > CURRENT_TIMESTAMP(3)`;

@Injectable()
export class MysqlIdentityRepository extends IdentityRepository {
  listUsers = listIdentityUsers;
  listUserOptions = listIdentityUserOptions;
  findUserOptions = findIdentityUserOptions;
  lockEnabledUser = lockEnabledIdentityUser;
  listRoles = listIdentityRoles;
  createUser = createIdentityUser;
  manageUser = manageIdentityUser;
  resetUserPasswords = resetIdentityUserPasswords;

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
      await connection.execute(
        'UPDATE identity_user SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = CAST(? AS UNSIGNED)',
        [credential.userId],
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
       LEFT JOIN identity_role AS r
         ON r.id = ur.role_id AND r.status = ? AND r.deleted_at IS NULL
       LEFT JOIN identity_role_permission AS rp ON rp.role_id = r.id
       ${currentSessionConditions}
       ORDER BY rp.permission_code`,
      [identityRoleStatuses.enabled, session.sessionId, session.userId],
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
}

async function withLockedSession<T>(
  sessionId: string,
  useSession: (
    connection: PoolConnection,
    user: IdentityUserRow,
    session: IdentitySessionRow,
  ) => Promise<T>,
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

async function readUserPrincipal(
  connection: PoolConnection,
  user: IdentityUserRow,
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
