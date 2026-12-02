import { createConnection } from 'mysql2/promise';
import { DatabaseConfigurationError, readDatabaseConfig } from './index.js';

function isMissingDatabase(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ER_BAD_DB_ERROR'
  );
}

async function ensureDatabase(): Promise<void> {
  const { database, connectionOptions } = readDatabaseConfig();
  const connection = await createConnection(connectionOptions);
  try {
    await connection.query('SET SESSION time_zone = ?', [connectionOptions.timezone]);
    try {
      await connection.query('USE ??', [database]);
    } catch (error) {
      if (!isMissingDatabase(error)) throw error;
      await connection.query(
        'CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci',
        [database],
      );
    }
  } finally {
    await connection.end();
  }
}

try {
  await ensureDatabase();
  console.info('DB_NAME 指定的数据库已就绪。');
} catch (error) {
  console.error(
    error instanceof DatabaseConfigurationError
      ? error.message
      : '准备数据库失败。请检查连接配置、库名和访问权限。需要建库时，账号须有目标库的 CREATE 权限。',
  );
  process.exitCode = 1;
}
