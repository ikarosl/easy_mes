import { ALL_PERMISSIONS } from '@mes/utils';
import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import {
  identityPasswordLength,
  isValidIdentityPassword,
  normalizeIdentityDisplayName,
  normalizeIdentityUsername,
} from '../domain/identity.js';
import { identityRoleTemplates } from '../application/identity-role-templates.js';
import { hashIdentityPassword } from './security/password.js';

interface FirstAdministrator {
  username: string;
  displayName: string;
  passwordHash: string;
}

export class AdministratorInitializationError extends Error {}

const administratorInitializationAction = 'identity.admin.initialize';

export async function readEnabledInitialAdministratorId(
  connection: PoolConnection,
): Promise<string | null> {
  const targets = await readSystemInitializationTargets(
    connection,
    administratorInitializationAction,
  );
  if (targets.length > 1) {
    throw new AdministratorInitializationError('发现重复的管理员初始化记录，请核对操作日志。');
  }
  const [userId] = targets;
  if (!userId) return null;
  const [[user]] = await connection.execute<(RowDataPacket & { id: string })[]>(
    `SELECT CAST(id AS CHAR) AS id FROM identity_user
     WHERE id = CAST(? AS UNSIGNED) AND enabled = 1 FOR SHARE`,
    [userId],
  );
  return user?.id ?? null;
}

export async function initializeIdentity(input: {
  username: string;
  displayName: string;
  password?: string;
}): Promise<{ userId: string | null; createdRoles: string[]; occupiedRoles: string[] }> {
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
      const roles = await initializeRoles(connection);
      await connection.commit();
      return { userId, ...roles };
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    }
  } finally {
    // The named lock belongs to this session and is held through commit or rollback.
    connection.destroy();
  }
}

async function initializeRoles(connection: PoolConnection) {
  const createdRoles: string[] = [];
  const occupiedRoles: string[] = [];
  for (const template of identityRoleTemplates) {
    const { name, code, description, permissionCodes } = template;
    const action = `identity.role.preset.${code}.initialize`;
    // 按初始化记录识别，不因改名、改编码或删除而重建角色。
    const targets = await readSystemInitializationTargets(connection, action);
    if (targets.length > 1) {
      throw new AdministratorInitializationError(`角色“${name}”的初始化记录重复，请核对操作日志。`);
    }
    if (targets.length) continue;
    const [occupied] = await connection.execute<RowDataPacket[]>(
      'SELECT id FROM identity_role WHERE name = ? OR code = ? LIMIT 1',
      [name, code],
    );
    if (occupied.length) {
      occupiedRoles.push(name);
      continue;
    }
    await connection.execute(
      'INSERT INTO identity_role (name, code, description, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))',
      [name, code, description],
    );
    const id = await readInsertedId(connection);
    await connection.query(
      'INSERT INTO identity_role_permission (role_id, permission_code) VALUES ?',
      [permissionCodes.map((permission) => [id, permission])],
    );
    await writeTransactionalAudit(connection, {
      actorId: '0',
      action,
      targetId: id,
      before: null,
      after: { id, name, code, description, permissionCodes },
    });
    createdRoles.push(name);
  }
  return { createdRoles, occupiedRoles };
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
  await connection.execute(
    'INSERT INTO identity_role (name, code, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP(3))',
    ['管理员', 'admin'],
  );
  const roleId = await readInsertedId(connection);
  await connection.execute('INSERT INTO identity_user_role (user_id, role_id) VALUES (?, ?)', [
    userId,
    roleId,
  ]);

  const permissions = [ALL_PERMISSIONS];
  await connection.execute(
    'INSERT INTO identity_role_permission (role_id, permission_code) VALUES (?, ?)',
    [roleId, ALL_PERMISSIONS],
  );

  await writeTransactionalAudit(connection, {
    actorId: '0',
    action: administratorInitializationAction,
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
