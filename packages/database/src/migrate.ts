import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { closePool, DatabaseConfigurationError, getPool } from './index.js';

type Direction = 'up' | 'down';
type MigrationState = 'applying' | 'applied' | 'reverting' | 'reverted';

interface Migration {
  name: string;
  up: string;
  down: string;
  checksum: string;
}

interface MigrationRecord extends RowDataPacket {
  name: string;
  checksum: string;
  state: MigrationState;
}

const migrationsDirectory = new URL('../migrations/', import.meta.url);
const historyTable = '_schema_migrations';
const initialTables: ReadonlyMap<string, string> = new Map([
  ['0001_procurement_supplier', 'procurement_supplier'],
  ['0002_operation_log', 'operation_log'],
]);

class MigrationError extends Error {}

async function readMigrations(): Promise<Migration[]> {
  const files = (await readdir(migrationsDirectory)).filter((name) => name.endsWith('.sql')).sort();
  const upFiles = files.filter((name) => name.endsWith('.up.sql'));
  if (upFiles.length === 0 || upFiles.length * 2 !== files.length) {
    throw new MigrationError('迁移目录必须包含成对的 up 和 down SQL 文件。');
  }

  return Promise.all(upFiles.map(async (upFile, index) => {
    const match = /^(\d{4})_([a-z][a-z0-9_]{0,63})\.up\.sql$/.exec(upFile);
    if (!match || Number(match[1]) !== index + 1) {
      throw new MigrationError(`迁移文件名或顺序无效：${upFile}。`);
    }
    const name = upFile.slice(0, -'.up.sql'.length);
    const downFile = `${name}.down.sql`;
    if (!files.includes(downFile)) {
      throw new MigrationError(`迁移缺少 ${downFile}。`);
    }

    const [up, down] = await Promise.all([
      readFile(new URL(upFile, migrationsDirectory), 'utf8'),
      readFile(new URL(downFile, migrationsDirectory), 'utf8'),
    ]);
    if (!up.trim() || !down.trim()) {
      throw new MigrationError(`${name} 的 up 和 down 文件都必须有内容。`);
    }
    const checksum = createHash('sha256').update(up).update('\0').update(down).digest('hex');
    return { name, up, down, checksum };
  }));
}

async function readHistory(
  connection: PoolConnection,
  migrations: Migration[],
  direction: Direction,
): Promise<{ records: MigrationRecord[]; tables: Map<string, string | null> }> {
  const [schema] = await connection.query<(RowDataPacket & { name: string; engine: string | null })[]>(
    `SELECT TABLE_NAME AS name, ENGINE AS engine
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
  );
  const tables = new Map(schema.map(({ name, engine }) => [name, engine]));

  if (!tables.has(historyTable)) {
    if (tables.size > 0) throw new MigrationError('目标库已有表但缺少迁移登记，请核对目标库。');
    if (direction === 'down') return { records: [], tables };
    await connection.query(`CREATE TABLE _schema_migrations (
      name VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
      checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      state ENUM('applying', 'applied', 'reverting', 'reverted') NOT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
  } else if (tables.get(historyTable) !== 'InnoDB') {
    throw new MigrationError('迁移登记表必须使用 InnoDB。');
  }

  const [records] = await connection.query<MigrationRecord[]>(
    'SELECT name, checksum, state FROM _schema_migrations ORDER BY name',
  );
  if (records.length === 0 && tables.size > 1) {
    throw new MigrationError('迁移登记为空但目标库已有其他表，请核对迁移历史。');
  }

  let reachedBoundary = false;
  for (const [index, record] of records.entries()) {
    if (record.name !== migrations[index]?.name || record.checksum !== migrations[index].checksum) {
      throw new MigrationError(`迁移名称、顺序或校验和不符：${record.name}。`);
    }
    if (!['applying', 'applied', 'reverting', 'reverted'].includes(record.state) ||
        (reachedBoundary && record.state !== 'reverted')) {
      throw new MigrationError(`迁移登记顺序不符：${record.name}。`);
    }
    reachedBoundary = record.state !== 'applied';
  }

  // Subsequent migrations can legitimately rename or remove bootstrap tables.
  const hasLaterSchemaChanges = records.some(({ name, state }) => !initialTables.has(name) && state !== 'reverted');
  if (!hasLaterSchemaChanges) {
    for (const [index, migration] of migrations.entries()) {
      const table = initialTables.get(migration.name);
      if (!table) continue;
      const state = records[index]?.state;
      const exists = tables.has(table);
      if (
        (exists && tables.get(table) !== 'InnoDB') ||
        (state === 'applied' && !exists) ||
        (exists && (state === undefined || state === 'reverted'))
      ) {
        throw new MigrationError(`${table} 的实际状态与迁移登记不符，请核对备份和目标库。`);
      }
    }
  }
  return { records, tables };
}

async function updateState(
  connection: PoolConnection,
  migration: Migration,
  from: MigrationState,
  to: MigrationState,
): Promise<void> {
  const [result] = await connection.execute<ResultSetHeader>(
    'UPDATE _schema_migrations SET state = ? WHERE name = ? AND state = ?',
    [to, migration.name, from],
  );
  if (result.affectedRows !== 1) {
    throw new MigrationError(`${migration.name} 的迁移登记未更新，请核对目标库。`);
  }
}

async function applyMigration(
  connection: PoolConnection,
  migration: Migration,
  state: MigrationState | undefined,
  tableExists: boolean,
): Promise<void> {
  if (state === undefined) {
    await connection.execute(
      "INSERT INTO _schema_migrations (name, checksum, state) VALUES (?, ?, 'applying')",
      [migration.name, migration.checksum],
    );
  } else if (state === 'reverted') {
    await updateState(connection, migration, 'reverted', 'applying');
  }
  // MySQL commits the single InnoDB DDL independently of its journal entry.
  if (!tableExists) await connection.query(migration.up);
  await updateState(connection, migration, 'applying', 'applied');
}

async function revertMigration(
  connection: PoolConnection,
  migration: Migration,
  state: MigrationState | undefined,
  table: string | undefined,
  tableExists: boolean,
): Promise<void> {
  if (/^-- irreversible(?:\r?\n|$)/.test(migration.down)) {
    throw new MigrationError(`${migration.name} 无法无损降级。请使用已确认的恢复方案。`);
  }

  if (table && tableExists) {
    // Both locks stay on the dedicated connection until it is closed.
    await connection.query('LOCK TABLES ?? WRITE, _schema_migrations WRITE', [table]);
    const [rows] = await connection.query<RowDataPacket[]>('SELECT 1 FROM ?? LIMIT 1', [table]);
    if (rows.length > 0) {
      if (state === 'reverting') await updateState(connection, migration, 'reverting', 'applied');
      throw new MigrationError(`${table} 已有数据，本次降级停止。`);
    }
  }

  if (state === 'applied') await updateState(connection, migration, 'applied', 'reverting');
  if (!table || tableExists) await connection.query(migration.down);
  await updateState(connection, migration, 'reverting', 'reverted');
}

function mysqlErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error &&
      typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)) {
    return error.code;
  }
  return 'MIGRATION_ERROR';
}

async function runMigrations(direction: Direction): Promise<void> {
  const migrations = await readMigrations();
  const connection = await getPool().getConnection();
  try {
    await connection.query('SET SESSION autocommit = 1, lock_wait_timeout = 30');
    const [[{ databaseName }]] = await connection.query<(RowDataPacket & { databaseName: string })[]>(
      'SELECT DATABASE() AS databaseName',
    );
    const lockName = createHash('sha256').update('easy-mes-migrations:').update(databaseName.toLowerCase()).digest('hex');
    const [[{ acquired }]] = await connection.execute<(RowDataPacket & { acquired: number | string | null })[]>(
      'SELECT GET_LOCK(?, 30) AS acquired',
      [lockName],
    );
    if (acquired !== 1 && acquired !== '1') throw new MigrationError('无法取得数据库迁移锁，请检查是否有迁移正在运行。');

    const { records, tables } = await readHistory(connection, migrations, direction);
    const pending = records.find(({ state }) => state === 'applying' || state === 'reverting');
    if (pending && !initialTables.has(pending.name)) {
      throw new MigrationError(
        `${pending.name} 的状态为 ${pending.state}。请保持停写，核对实际结构和迁移前备份后恢复。`,
      );
    }
    if (pending && pending.state !== (direction === 'up' ? 'applying' : 'reverting')) {
      const retry = pending.state === 'applying' ? 'up' : 'down';
      throw new MigrationError(`${pending.name} 尚未完成，请按原方向运行 db:migrate ${retry}。`);
    }

    const plan = migrations.map((migration, index) => ({ migration, state: records[index]?.state }));
    const selected = direction === 'up'
      ? plan.filter(({ state }) => state !== 'applied')
      : plan.filter(({ state }) => state === 'applied' || state === 'reverting').slice(-1);
    if (selected.length === 0) console.info('没有待执行的迁移。');

    for (const { migration, state } of selected) {
      const table = initialTables.get(migration.name);
      const tableExists = table !== undefined && tables.has(table);
      try {
        if (direction === 'up') {
          await applyMigration(connection, migration, state, tableExists);
        } else {
          await revertMigration(connection, migration, state, table, tableExists);
        }
        console.info(`${migration.name} ${direction} 完成。`);
      } catch (error) {
        if (error instanceof MigrationError) throw error;
        const recovery = table ? '核对状态后按原方向重试' : '核对实际结构和迁移前备份后恢复';
        throw new MigrationError(
          `${migration.name} ${direction} 失败（${mysqlErrorCode(error)}）。请保持停写，${recovery}。`,
        );
      }
    }
  } finally {
    connection.destroy();
  }
}

const direction = process.argv[2];
if ((direction !== 'up' && direction !== 'down') || process.argv.length !== 3) {
  console.error('用法：corepack pnpm --filter @mes/database db:migrate <up|down>');
  process.exitCode = 1;
} else {
  try {
    await runMigrations(direction);
  } catch (error) {
    const message = error instanceof MigrationError || error instanceof DatabaseConfigurationError
      ? error.message
      : `迁移失败（${mysqlErrorCode(error)}）。请检查数据库连接、权限和迁移文件。`;
    console.error(message);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
