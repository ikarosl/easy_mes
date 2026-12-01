import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { supplierPermissions } from '../../procurement/public.js';
import {
  identityPasswordLength,
  identityPermissions,
  isValidIdentityPassword,
  normalizeIdentityDisplayName,
  normalizeIdentityUsername,
} from '../domain/identity.js';
import { hashIdentityPassword } from './security/password.js';

interface FirstAdministrator {
  username: string;
  displayName: string;
  passwordHash: string;
}

export class AdministratorInitializationError extends Error {}

export async function initializeFirstAdministrator(input: {
  username: string;
  displayName: string;
  password?: string;
}): Promise<string | null> {
  const connection = await getPool().getConnection();
  try {
    const [[{ acquired }]] = await connection.query<
      (RowDataPacket & { acquired: number | string | null })[]
    >(
      `SELECT GET_LOCK(SHA2(CONCAT('easy-mes-identity-init-admin:', LOWER(DATABASE())), 256), 30)
              AS acquired`,
    );
    if (acquired !== 1 && acquired !== '1') {
      throw new AdministratorInitializationError('无法取得管理员初始化锁，请稍后重试。');
    }

    await connection.beginTransaction();
    try {
      const [users] = await connection.query<RowDataPacket[]>(
        'SELECT 1 FROM identity_user LIMIT 1',
      );
      const userId =
        users.length === 0
          ? await insertAdministrator(connection, await prepareAdministrator(input))
          : null;
      await connection.commit();
      return userId;
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    }
  } finally {
    // The named lock belongs to this session and is held through commit or rollback.
    connection.destroy();
  }
}

async function prepareAdministrator(input: {
  username: string;
  displayName: string;
  password?: string;
}): Promise<FirstAdministrator> {
  const username = normalizeIdentityUsername(input.username);
  const displayName = normalizeIdentityDisplayName(input.displayName);
  if (!username || !displayName) {
    throw new AdministratorInitializationError('管理员的登录名和显示姓名须为 1 至 64 个字符。');
  }
  if (!input.password || !isValidIdentityPassword(input.password)) {
    throw new AdministratorInitializationError(
      `请设置 ADMIN_PASSWORD，长度为 ${identityPasswordLength.min} 至 ${identityPasswordLength.max} 个字符。`,
    );
  }
  return { username, displayName, passwordHash: await hashIdentityPassword(input.password) };
}

async function insertAdministrator(
  connection: PoolConnection,
  { username, displayName, passwordHash }: FirstAdministrator,
): Promise<string> {
  await connection.execute(
    'INSERT INTO identity_user (username, display_name, password_hash) VALUES (?, ?, ?)',
    [username, displayName, passwordHash],
  );
  const userId = await readInsertedId(connection);
  await connection.execute('INSERT INTO identity_role (name) VALUES (?)', ['管理员']);
  const roleId = await readInsertedId(connection);
  await connection.execute('INSERT INTO identity_user_role (user_id, role_id) VALUES (?, ?)', [
    userId,
    roleId,
  ]);

  const permissions = [
    ...Object.values(identityPermissions),
    ...Object.values(supplierPermissions),
  ];
  for (const permission of permissions) {
    await connection.execute(
      'INSERT INTO identity_role_permission (role_id, permission_code) VALUES (?, ?)',
      [roleId, permission],
    );
  }

  await writeTransactionalAudit(connection, {
    actorId: '0',
    action: 'identity.admin.initialize',
    targetId: userId,
    before: null,
    after: { id: userId, username, displayName, enabled: true, roleId, permissions },
  });
  return userId;
}

async function readInsertedId(connection: PoolConnection): Promise<string> {
  const [[{ id }]] = await connection.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  return id;
}
