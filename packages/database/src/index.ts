import { loadWorkspaceEnv, readPort } from '@mes/config';
import { createPool, type ConnectionOptions } from 'mysql2';
import type { Pool, PoolConnection } from 'mysql2/promise';

import { observePool } from './sql-metrics.js';
import { withTransaction as runTransaction } from './transaction.js';
export { withSqlMetrics } from './sql-metrics.js';
export { DatabaseError, registerAfterCommit, withActiveConnection } from './transaction.js';
export type { Pool as DatabasePool, PoolConnection as DatabaseConnection } from 'mysql2/promise';

const timeZone = '+08:00';
let pool: Pool | undefined;

export class DatabaseConfigurationError extends Error {}

interface DatabaseConfig {
  database: string;
  connectionLimit: number;
  connectionOptions: ConnectionOptions & { host: string; port: number };
}

function readRequiredEnv(name: string, allowEmpty = false): string {
  const value = process.env[name];
  if (value === undefined || (!allowEmpty && value.trim() === '')) {
    throw new DatabaseConfigurationError(`缺少数据库配置 ${name}。`);
  }
  return value;
}

export function readDatabaseConfig(): DatabaseConfig {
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

  const host = readRequiredEnv('DB_HOST');
  const localOrCompose = ['127.0.0.1', '::1', 'localhost', 'mysql'].includes(host);
  return {
    database: readRequiredEnv('DB_NAME'),
    connectionLimit,
    connectionOptions: {
      host,
      port,
      user: readRequiredEnv('DB_USER'),
      password: readRequiredEnv('DB_PASSWORD', true),
      allowPublicKeyRetrieval: localOrCompose,
      ssl: localOrCompose ? undefined : { rejectUnauthorized: true, verifyIdentity: true },
      charset: 'utf8mb4',
      timezone: timeZone,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      multipleStatements: false,
    },
  };
}

export function getPool(): Pool {
  if (pool) return pool;

  const { database, connectionLimit, connectionOptions } = readDatabaseConfig();
  const connections = createPool({ ...connectionOptions, database, connectionLimit });
  connections.on('connection', (connection) => {
    // Queue session setup before mysql2 hands the new connection to callers.
    connection.query(`SET SESSION time_zone = '${timeZone}'`, (error) => {
      if (error) connection.destroy();
    });
  });
  pool = connections.promise();
  if (process.env.NODE_ENV === 'development') observePool(pool);
  return pool;
}

export async function closePool(): Promise<void> {
  const currentPool = pool;
  pool = undefined;
  await currentPool?.end();
}

type TransactionWork<T> = (connection: PoolConnection) => Promise<T>;

export function withTransaction<T>(work: TransactionWork<T>): Promise<T>;
export function withTransaction<T>(pool: Pool, work: TransactionWork<T>): Promise<T>;
export function withTransaction<T>(
  ...args: [TransactionWork<T>] | [Pool, TransactionWork<T>]
): Promise<T> {
  if (args.length === 2) return runTransaction(args[0], args[1]);
  return runTransaction(getPool(), args[0]);
}
