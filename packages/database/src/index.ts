import { createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadWorkspaceEnv, readPort, workspaceRoot } from '@mes/config';
import { createPool } from 'mysql2';
import type { Pool, PoolConnection } from 'mysql2/promise';

const timeZone = '+08:00';
let pool: Pool | undefined;

export class DatabaseConfigurationError extends Error {}

function readRequiredEnv(name: string, allowEmpty = false): string {
  const value = process.env[name];
  if (value === undefined || (!allowEmpty && value.trim() === '')) {
    throw new DatabaseConfigurationError(`缺少数据库配置 ${name}。`);
  }
  return value;
}

function readOptionalConfigFile(name: string): Buffer | undefined {
  const path = process.env[name];
  if (!path) return undefined;

  try {
    const contents = readFileSync(resolve(workspaceRoot, path));
    if (contents.length > 0) return contents;
  } catch {
    // Report the setting without exposing a path or file contents.
  }
  throw new DatabaseConfigurationError(`无法读取 ${name} 指定的文件或文件为空。`);
}

function readServerPublicKey(): KeyObject | undefined {
  const contents = readOptionalConfigFile('DB_SERVER_PUBLIC_KEY_FILE');
  if (!contents) return undefined;

  try {
    const key = createPublicKey(contents);
    if (key.asymmetricKeyType === 'rsa') return key;
  } catch {
    // The failed parse may contain details from the configured file.
  }
  throw new DatabaseConfigurationError('DB_SERVER_PUBLIC_KEY_FILE 必须指向 MySQL 的 RSA 公钥文件。');
}

export function getPool(): Pool {
  if (pool) return pool;

  loadWorkspaceEnv();
  let port: number;
  try {
    port = readPort('DB_PORT', 3306);
  } catch {
    throw new DatabaseConfigurationError('DB_PORT 必须为 1 到 65535 之间的整数。');
  }

  const connectionLimit = Number(process.env.DB_CONNECTION_LIMIT ?? 10);
  if (!Number.isSafeInteger(connectionLimit) || connectionLimit < 1) {
    throw new DatabaseConfigurationError('DB_CONNECTION_LIMIT 必须是正整数。');
  }

  const ca = readOptionalConfigFile('DB_TLS_CA_FILE')?.toString('utf8');
  const connections = createPool({
    host: readRequiredEnv('DB_HOST'),
    port,
    database: readRequiredEnv('DB_NAME'),
    user: readRequiredEnv('DB_USER'),
    password: readRequiredEnv('DB_PASSWORD', true),
    connectionLimit,
    allowPublicKeyRetrieval: false,
    serverPublicKey: readServerPublicKey(),
    ssl: ca ? { ca, rejectUnauthorized: true, verifyIdentity: true } : undefined,
    charset: 'utf8mb4',
    timezone: timeZone,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    multipleStatements: false,
  });
  connections.on('connection', (connection) => {
    // Queue session setup before mysql2 hands the new connection to callers.
    connection.query(`SET SESSION time_zone = '${timeZone}'`, (error) => {
      if (error) connection.destroy();
    });
  });
  pool = connections.promise();
  return pool;
}

export async function closePool(): Promise<void> {
  const currentPool = pool;
  pool = undefined;
  await currentPool?.end();
}

export async function withTransaction<T>(
  work: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await getPool().getConnection();
  let reusable = false;

  try {
    await connection.beginTransaction();
    try {
      const result = await work(connection);
      await connection.commit();
      reusable = true;
      return result;
    } catch (error) {
      try {
        await connection.rollback();
        reusable = true;
      } catch {
        // Destroy the connection if its transaction state is unknown.
      }
      throw error;
    }
  } finally {
    if (reusable) connection.release();
    else connection.destroy();
  }
}
