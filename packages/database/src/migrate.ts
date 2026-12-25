import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { closePool, DatabaseConfigurationError, getPool } from './index.js';

type Direction = 'up' | 'down';
type MigrationCommand = Direction | 'status';
type MigrationState = 'applying' | 'applied' | 'reverting' | 'reverted';

interface Migration {
  name: string;
  upStatements: string[];
  down: string;
  tableNames: readonly string[];
  checksum: string;
}

interface MigrationRecord extends RowDataPacket {
  name: string;
  checksum: string;
  state: MigrationState;
}

const migrationsDirectory = new URL('../migrations/', import.meta.url);
const historyTable = '_schema_migrations';
const identityMigration = '0003_identity';
const identityTables = [
  'identity_user',
  'identity_session',
  'identity_role',
  'identity_user_role',
  'identity_role_permission',
];
const maxUnsignedBigint = 18_446_744_073_709_551_615n;
const initialTables: ReadonlyMap<string, readonly string[]> = new Map([
  ['0054_production_task_costs', ['production_task_cost', 'production_task_cost_line']],
  ['0052_inventory_storage_location', ['inventory_storage_location']],
  ['0048_finished_product_shipments', ['finished_product_shipment', 'shipment_outbound']],
  ['0040_production_output', ['production_output']],
  ['0027_production_baking_trays', ['production_baking_tray']],
  ['0023_product_and_work_order_bom', ['product_bom_line', 'production_work_order_bom_line']],
  ['0024_task_material_demands', ['production_material_request', 'production_material_demand']],
  ['0018_procurement_orders', ['procurement_order', 'procurement_order_line']],
  ['0019_procurement_receipts', ['procurement_receipt', 'procurement_receipt_line', 'procurement_receipt_handling']],
  ['0020_quality_incoming_reports', ['quality_incoming_inspection_report']],
  [
    '0021_inventory',
    [
      'inbound_order',
      'inbound_detail',
      'outbound_order',
      'outbound_detail',
      'item_batch',
      'inventory_transaction',
      'inventory_batch_balance',
      'inventory_material_variant_balance',
    ],
  ],
  ['0001_procurement_supplier', ['procurement_supplier']],
  ['0002_operation_log', ['operation_log']],
  [identityMigration, identityTables],
  [
    '0008_production_work_orders',
    ['production_work_order', 'business_number_daily_sequence', 'http_idempotency_records'],
  ],
  ['0009_product_catalog', ['item_categories', 'products']],
  ['0010_attachments', ['attachments', 'attachment_references']],
  ['0012_materials', ['materials', 'material_variants']],
  ['0013_process_steps', ['process_steps']],
  ['0014_process_routes', ['process_routes', 'process_route_steps']],
  ['0015_production_tasks', ['production_task', 'production_task_step']],
  ['0016_identity_personnel', ['identity_personnel']],
  ['0033_production_auxiliary_reports', ['production_auxiliary_report']],
  [
    '0017_production_tracking',
    [
      'production_tracking_card',
      'production_tracking_card_sequence',
      'production_tracking_visit',
      'production_tracking_item_mark',
      'production_tracking_abnormality',
      'production_tracking_abnormality_label',
      'production_tracking_abnormality_label_assignment',
      'production_tracking_scrap_item_mark',
      'production_tracking_quantity_change',
    ],
  ],
]);

const singleMaterialsMigration = '0046_single_materials';
const obsoleteMaterialTables = ['material_variants', 'production_work_order_bom_line', 'inventory_material_variant_balance'];

const migrationsKeepingInitialTables = new Set([
  '0004_identity_users_view',
  '0005_identity_user_management',
  '0006_identity_role_management',
  '0007_identity_administrator_full_access',
  '0011_product_specification_files',
  '0022_inventory_purchase_pricing',
  '0028_identity_personnel_category',
  '0029_production_operator_reporting',
  '0030_inventory_allocation_status',
  '0031_production_report_quantity',
  '0032_process_step_type',
  '0035_inventory_batch_supplier',
  '0036_inventory_inbound_batch_details',
  '0037_inventory_batch_remark',
  '0038_task_required_steps',
  '0039_auxiliary_task_step',
  '0041_output_inbound',
  '0042_production_operation_quantities',
  '0043_manual_production_output',
  '0044_catalog_text_limits',
  '0045_task_preparation',
  '0049_tracking_report_input',
  '0050_shared_abnormality_labels',
  '0051_work_report_quantities',
  '0053_catalog_spec_text',
  '0055_production_task_step_sops',
  singleMaterialsMigration,
]);

// 这类迁移既建表也改已有表。核对其新增表，部分执行后按备份恢复。
const mixedMigrationTables: ReadonlyMap<string, readonly string[]> = new Map([
  ['0025_inventory_production_material', ['inventory_material_allocation']],
  ['0026_inventory_quantity_correction', ['inventory_quantity_correction']],
  ['0034_production_work_report', ['production_work_report']],
  ['0047_task_purchases', ['procurement_order_demand']],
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
    const upStatements = up.split(/^-- @statement[ \t]*\r?$/m);
    const tableNames = initialTables.get(name) ?? [];
    if (
      upStatements.some((statement) => !statement.trim()) ||
      (tableNames.length > 0 && upStatements.length !== tableNames.length)
    ) {
      throw new MigrationError(`${name} 的 up 分段与迁移登记不符。`);
    }
    if (
      tableNames.length > 1 &&
      upStatements.some(
        (statement, index) => !statement.trimStart().startsWith(`CREATE TABLE \`${tableNames[index]}\` (`),
      )
    ) {
      throw new MigrationError(`${name} 的建表顺序与迁移登记不符。`);
    }
    const checksum = createHash('sha256').update(up).update('\0').update(down).digest('hex');
    return { name, upStatements, down, tableNames, checksum };
  }));
}

async function readHistory(
  connection: PoolConnection,
  migrations: Migration[],
  command: MigrationCommand,
): Promise<{ records: MigrationRecord[]; tables: Map<string, string | null> }> {
  const [schema] = await connection.query<(RowDataPacket & { name: string; engine: string | null })[]>(
    `SELECT TABLE_NAME AS name, ENGINE AS engine
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
  );
  const tables = new Map(schema.map(({ name, engine }) => [name, engine]));

  if (!tables.has(historyTable)) {
    if (tables.size > 0) throw new MigrationError('目标库已有表但缺少迁移登记，请核对目标库。');
    if (command !== 'up') return { records: [], tables };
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
  const hasLaterSchemaChanges = records.some(
    ({ name, state }) => state !== 'reverted' && !initialTables.has(name) &&
      !mixedMigrationTables.has(name) && !migrationsKeepingInitialTables.has(name),
  );
  if (!hasLaterSchemaChanges) {
    const singleMaterials = records.find(({ name }) => name === singleMaterialsMigration);
    if (singleMaterials?.state === 'applied' &&
        (tables.get('inventory_material_balance') !== 'InnoDB' || obsoleteMaterialTables.some((table) => tables.has(table)))) {
      throw new MigrationError('物料表结构与 0046 不符，请核对目标库和备份。');
    }
    const workReport = records.find(({ name }) => name === '0034_production_work_report');
    if (workReport?.state === 'applied' && tables.has('production_auxiliary_report')) {
      throw new MigrationError('0034 已执行，目标库仍有旧辅助报工表，请核对备份和目标库。');
    }
    for (const [index, migration] of migrations.entries()) {
      if (migration.name === '0033_production_auxiliary_reports' &&
          (workReport?.state === 'applied' || workReport?.state === 'applying')) continue;
      const tableNames = (mixedMigrationTables.get(migration.name) ?? migration.tableNames)
        .filter((table) => !singleMaterials || !obsoleteMaterialTables.includes(table));
      if (tableNames.length === 0) continue;
      const state = records[index]?.state;
      const existing = tableNames.filter((table) => tables.has(table));
      const complete = existing.length === tableNames.length;
      if (
        existing.some((table) => tables.get(table) !== 'InnoDB') ||
        (state === 'applied' && !complete) ||
        (existing.length > 0 && (state === undefined || state === 'reverted')) ||
        (state === 'reverting' && existing.length > 0 && !complete)
      ) {
        throw new MigrationError(
          `${tableNames.join('、')} 的实际状态与迁移登记不符，请核对备份和目标库。`,
        );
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

async function readFirstIdentityUserId(connection: PoolConnection): Promise<bigint> {
  const [[{ maxActorId }]] = await connection.query<(RowDataPacket & { maxActorId: string | null })[]>(
    'SELECT CAST(MAX(actor_id) AS CHAR) AS maxActorId FROM operation_log',
  );
  const firstUserId = BigInt(maxActorId ?? '0') + 1n;
  if (firstUserId > maxUnsignedBigint) {
    throw new MigrationError('历史办理人 ID 已达 BIGINT UNSIGNED 上限，无法分配正式用户 ID。');
  }
  return firstUserId;
}

function normalizeCreateTable(sql: string): string {
  return sql
    // SHOW CREATE quotes plain identifiers and lowercases column types.
    .replace(/^( +)(\w+) (BIGINT|INT|VARCHAR|DATETIME|TEXT)(\([\d,]+\))?( UNSIGNED)?\b/gm,
      (_match: string, spaces: string, name: string, type: string, size = '', unsigned = '') =>
        spaces + '`' + name + '` ' + type.toLowerCase() + size + unsigned.toLowerCase(),
    )
    .replace(/^( +)((?:UNIQUE )?KEY) (\w+) \(/gm, '$1$2 `$3` (')
    .replace(/^( +(?:PRIMARY KEY|(?:UNIQUE )?KEY `\w+`) \()([\w, ]+)(\),?$)/gm,
      (_match: string, prefix: string, columns: string, end: string) =>
        prefix + columns.split(',').map((name) => '`' + name.trim() + '`').join(',') + end,
    )
    // MySQL quotes numeric defaults in SHOW CREATE and pads DECIMAL to its column scale.
    .replace(
      /^([ \t]*`\w+` (?:tinyint|int|bigint|decimal\(\d+,\d+\))(?: unsigned)? NOT NULL DEFAULT )('?)(\d+)(?:\.(\d+))?\2(?=,?$)/gim,
      (_match: string, column: string, _quote: string, whole: string, fraction?: string) => {
        const significant = fraction?.replace(/0+$/, '');
        return column + whole + (significant ? '.' + significant : '');
      },
    )
    .replace(/^([ \t]*(?:PRIMARY KEY|(?:UNIQUE )?KEY `\w+`) \()([^\n)]+)(\),?$)/gm,
      (_match: string, prefix: string, columns: string, end: string) =>
        prefix + columns.replace(/,\s*(?=`)/g, ',') + end,
    )
    .replace(/\bAUTO_INCREMENT\s*=\s*(?:[0-9]+|\?)(?=\s|;|$)/i, '')
    .replace(/;\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function verifyInterruptedTables(
  connection: PoolConnection,
  migration: Migration,
  existingTables: string[],
  firstUserId?: bigint,
): Promise<void> {
  if (existingTables.some((table, index) => table !== migration.tableNames[index])) {
    throw new MigrationError(`${migration.name} 的已建表顺序与迁移登记不符，请保持停写并核对实际结构。`);
  }
  for (const [index, table] of existingTables.entries()) {
    const [[row]] = await connection.query<(RowDataPacket & { 'Create Table': string })[]>(
      'SHOW CREATE TABLE ??',
      [table],
    );
    const actual = row['Create Table'];
    if (normalizeCreateTable(actual) !== normalizeCreateTable(migration.upStatements[index])) {
      throw new MigrationError(`${table} 的结构与 ${migration.name} 不符，请保持停写并核对备份。`);
    }
    if (index === 0 && firstUserId !== undefined) {
      const nextId = BigInt(/\bAUTO_INCREMENT\s*=\s*([0-9]+)\b/i.exec(actual)?.[1] ?? '1');
      if (nextId < firstUserId) {
        throw new MigrationError('正式用户的自增起点未覆盖历史办理人 ID，请保持停写并核对备份。');
      }
    }
  }
}

async function applyMigration(
  connection: PoolConnection,
  migration: Migration,
  state: MigrationState | undefined,
  existingTables: string[],
): Promise<void> {
  if (state !== 'applying' && existingTables.length > 0) {
    throw new MigrationError(`${migration.name} 有未登记的预存表，请核对目标库。`);
  }
  if (migration.name === '0007_identity_administrator_full_access') {
    const [unexpected] = await connection.query<RowDataPacket[]>(
      `SELECT rp.role_id FROM identity_role_permission AS rp
       WHERE rp.permission_code = '*' AND NOT EXISTS (
         SELECT 1 FROM operation_log AS audit
         WHERE audit.actor_id = 0 AND audit.action = 'identity.admin.initialize'
           AND audit.after_data->>'$.roleId' = CAST(rp.role_id AS CHAR)
       ) LIMIT 1`,
    );
    if (unexpected.length) throw new MigrationError('普通角色已有 * 授权，请先核对该授权来源。');
    const [[initial]] = await connection.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT after_data->>'$.roleId') AS role_count FROM operation_log
       WHERE actor_id = 0 AND action = 'identity.admin.initialize'`,
    );
    if (Number(initial.role_count) > 1) throw new MigrationError('初始化记录对应多个管理员角色，请先核对。');
  }
  if (migration.name === '0026_inventory_quantity_correction' && state !== 'applying') {
    const [legacyStock] = await connection.query<RowDataPacket[]>(
      `SELECT 1 FROM inbound_order h JOIN inbound_detail d ON d.inbound_id = h.id
        WHERE h.status = 'completed' AND d.is_removed = 0
       UNION ALL
       SELECT 1 FROM outbound_order h JOIN outbound_detail d ON d.outbound_id = h.id
        WHERE h.status = 'completed' AND d.is_removed = 0
       UNION ALL SELECT 1 FROM inbound_detail WHERE corrects_transaction_id IS NOT NULL
       UNION ALL SELECT 1 FROM outbound_detail WHERE corrects_transaction_id IS NOT NULL
       LIMIT 1`,
    );
    if (legacyStock.length > 0) {
      throw new MigrationError('目标库已有入账的出入库明细或旧数量更正记录，请使用新的开发库执行 0026。');
    }
  }
  if (migration.name === '0030_inventory_allocation_status' && state !== 'applying') {
    const [allocations] = await connection.query<RowDataPacket[]>(
      'SELECT 1 FROM inventory_material_allocation LIMIT 1',
    );
    if (allocations.length) {
      throw new MigrationError('目标库已有旧分配记录，请使用新的开发库执行 0030。');
    }
  }
  if (migration.name === '0036_inventory_inbound_batch_details' && state !== 'applying') {
    const [conflicts] = await connection.query<RowDataPacket[]>(
      `WITH purchases AS (
         SELECT d.batch_id, MIN(d.purchase_order_line_id) AS purchase_line_id,
           COUNT(DISTINCT d.purchase_order_line_id) AS line_count
         FROM inbound_detail d JOIN inbound_order h ON h.id = d.inbound_id
         WHERE h.source_type = 'purchase' AND h.status = 'completed' AND d.is_removed = 0
         GROUP BY d.batch_id
       )
       SELECT b.id FROM item_batch b LEFT JOIN purchases p ON p.batch_id = b.id
       WHERE p.line_count <> 1 OR (b.price_purchase_order_line_id IS NOT NULL
         AND (p.purchase_line_id IS NULL OR b.price_purchase_order_line_id <> p.purchase_line_id))
       UNION ALL
       SELECT d.id FROM inbound_detail d JOIN inbound_order h ON h.id = d.inbound_id
       LEFT JOIN purchases p ON p.batch_id = d.batch_id
       WHERE h.source_type = 'other' AND d.is_removed = 0 AND (
         d.purchase_order_line_id IS NOT NULL OR d.procurement_receipt_line_id IS NOT NULL OR p.batch_id IS NOT NULL
       ) LIMIT 1`,
    );
    if (conflicts.length) {
      throw new MigrationError('批次取价与实际采购归属不符、采购归属不唯一或其他入库关联了采购，请换用新开发库执行 0036。');
    }
  }
  if (migration.name === singleMaterialsMigration) {
    const [dependencies] = await connection.query<RowDataPacket[]>(
      `SELECT 1 FROM production_work_order_bom_line
       UNION ALL SELECT 1 FROM product_bom_line
       UNION ALL SELECT 1 FROM procurement_order_line
       UNION ALL SELECT 1 FROM production_material_demand
       UNION ALL SELECT 1 FROM inbound_detail WHERE material_variant_id IS NOT NULL
       UNION ALL SELECT 1 FROM outbound_detail WHERE material_variant_id IS NOT NULL
       UNION ALL SELECT 1 FROM item_batch WHERE material_variant_id IS NOT NULL
       UNION ALL SELECT 1 FROM inventory_material_variant_balance
       UNION ALL SELECT 1 FROM attachment_references WHERE owner_type = 'material_variant'
       UNION ALL SELECT 1 FROM material_variants WHERE major_version <> 0 OR minor_version <> 0
         OR specification_file_ids IS NOT NULL OR remark IS NOT NULL OR status <> 1
       LIMIT 1`,
    );
    if (dependencies.length) {
      throw new MigrationError('目标库已有物料选版、用料或版本资料，请使用空的开发库执行 0046。');
    }
  }
  if (migration.name === '0047_task_purchases') {
    // 旧的按需求采购单可能合并了多个任务，不能直接归为独立备料或任选一个任务。
    const [orders] = await connection.query<RowDataPacket[]>(
      `SELECT 1 FROM procurement_order o
       JOIN operation_log a ON a.target_id = o.id AND a.action = 'purchase-order.create'
       WHERE JSON_LENGTH(a.after_data, '$.demandSources') > 0 LIMIT 1`,
    );
    if (orders.length) {
      throw new MigrationError('已有按需求采购单无法直接归入单个任务，请换用独立的空开发库执行 0047。');
    }
  }
  if (migration.name === '0050_shared_abnormality_labels') {
    const [duplicates] = await connection.query<RowDataPacket[]>(
      `SELECT MIN(id) AS firstId, MAX(id) AS lastId FROM production_tracking_abnormality_label
       GROUP BY label_hash HAVING COUNT(*) > 1 LIMIT 1`,
    );
    if (duplicates.length) {
      throw new MigrationError(
        `异常描述 ${duplicates[0].firstId} 和 ${duplicates[0].lastId} 的摘要重复，请核对后换用独立的空开发库执行 0050。`,
      );
    }
  }
  if (migration.name === '0051_work_report_quantities') {
    const [invalid] = await connection.query<RowDataPacket[]>(
      `SELECT r.id FROM production_work_report r
       LEFT JOIN production_tracking_visit v ON v.id = r.visit_id
       LEFT JOIN production_tracking_card c ON c.id = v.card_id
       WHERE r.report_type = 'tracking'
         AND COALESCE(IF(r.completed_at IS NULL, c.quantity, r.reported_quantity) + r.scrap_quantity, 0)
             NOT BETWEEN 1 AND 99999999
       LIMIT 1`,
    );
    if (invalid.length) {
      throw new MigrationError(
        `报工明细 ${invalid[0].id} 的投入量超出 1 至 99,999,999，请核对盘量、报工量和报废量后再执行 0051。`,
      );
    }
  }
  if (migration.name === '0053_catalog_spec_text') {
    const [specs] = await connection.query<RowDataPacket[]>(
      `SELECT '产品' AS kind, item_code AS code FROM products
       WHERE spec_values <> JSON_OBJECT('columns', JSON_ARRAY(), 'rows', JSON_ARRAY())
       UNION ALL
       SELECT '物料', material_code FROM materials
       WHERE spec_values <> JSON_OBJECT('columns', JSON_ARRAY(), 'rows', JSON_ARRAY())
       LIMIT 1`,
    );
    if (specs.length) {
      throw new MigrationError(
        `${specs[0].kind} ${specs[0].code} 仍有规格表。请先备份并核对要保留的文字，按数据库说明处理后再执行 0053。`,
      );
    }
  }
  const firstUserId =
    migration.name === identityMigration ? await readFirstIdentityUserId(connection) : undefined;
  if (migration.tableNames.length > 1 && existingTables.length > 0) {
    await verifyInterruptedTables(connection, migration, existingTables, firstUserId);
  }

  if (state === undefined) {
    await connection.execute(
      "INSERT INTO _schema_migrations (name, checksum, state) VALUES (?, ?, 'applying')",
      [migration.name, migration.checksum],
    );
  } else if (state === 'reverted') {
    await updateState(connection, migration, 'reverted', 'applying');
  }
  // MySQL commits each DDL independently. The registered group can resume a verified prefix.
  for (const [index, statement] of migration.upStatements.entries()) {
    if (index < existingTables.length) continue;
    const values = index === 0 && firstUserId !== undefined ? [firstUserId] : [];
    await connection.query(statement, values);
  }
  await updateState(connection, migration, 'applying', 'applied');
}

async function revertMigration(
  connection: PoolConnection,
  migration: Migration,
  state: MigrationState | undefined,
  existingTables: string[],
): Promise<void> {
  if (/^-- irreversible(?:\r?\n|$)/.test(migration.down)) {
    throw new MigrationError(`${migration.name} 无法无损降级。请使用已确认的恢复方案。`);
  }

  if (migration.name === '0055_production_task_step_sops') {
    await connection.query('LOCK TABLES production_task_step WRITE, attachment_references WRITE, _schema_migrations WRITE');
    const [files] = await connection.query<RowDataPacket[]>(
      'SELECT 1 FROM production_task_step WHERE sop_file_ids IS NOT NULL LIMIT 1',
    );
    const [references] = await connection.query<RowDataPacket[]>(
      "SELECT 1 FROM attachment_references WHERE owner_type = 'production_task_step' LIMIT 1",
    );
    if (files.length || references.length) {
      throw new MigrationError('任务工序仍有关联的 SOP，本次降级停止。');
    }
  }

  if (migration.name === '0011_product_specification_files') {
    await connection.query('LOCK TABLES products WRITE, attachment_references WRITE, _schema_migrations WRITE');
    const [files] = await connection.query<RowDataPacket[]>(
      `SELECT 1 FROM products WHERE specification_file_ids IS NOT NULL
       AND JSON_LENGTH(specification_file_ids) > 0 LIMIT 1`,
    );
    const [references] = await connection.query<RowDataPacket[]>(
      "SELECT 1 FROM attachment_references WHERE owner_type = 'product' AND slot = 'specification' LIMIT 1",
    );
    if (files.length || references.length) {
      throw new MigrationError('产品仍有关联的规格书，本次降级停止。');
    }
  }

  if (existingTables.length > 0) {
    // Hold all target locks while checking the group and executing its atomic DROP.
    const lockTables = [...existingTables, historyTable];
    const checkTrayNumbers = migration.name === '0027_production_baking_trays';
    if (checkTrayNumbers) lockTables.push('operation_log');
    const lockSql = lockTables.map(() => '?? WRITE').join(', ');
    await connection.query(`LOCK TABLES ${lockSql}`, lockTables);
    if (checkTrayNumbers) {
      const [numbers] = await connection.query<RowDataPacket[]>(
        "SELECT 1 FROM operation_log WHERE action = 'production.baking_tray.register' LIMIT 1",
      );
      if (numbers.length) throw new MigrationError('已经发放过烤盘号，不能撤回烤盘表。');
    }
    if (state === 'reverting' && migration.tableNames.length > 1) {
      await verifyInterruptedTables(connection, migration, existingTables);
    }
    for (const table of existingTables) {
      const [rows] = await connection.query<RowDataPacket[]>('SELECT 1 FROM ?? LIMIT 1', [table]);
      if (rows.length > 0) {
        if (state === 'reverting') await updateState(connection, migration, 'reverting', 'applied');
        throw new MigrationError(`${table} 已有数据，本次降级停止。`);
      }
    }
  }

  if (state === 'applied') await updateState(connection, migration, 'applied', 'reverting');
  if (migration.tableNames.length === 0 || existingTables.length > 0) {
    await connection.query(migration.down);
  }
  await updateState(connection, migration, 'reverting', 'reverted');
}

function mysqlErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error &&
      typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)) {
    return error.code;
  }
  return 'MIGRATION_ERROR';
}

async function runMigrations(direction: MigrationCommand): Promise<void> {
  const migrations = await readMigrations();
  const connection = await getPool().getConnection();
  try {
    if (direction === 'status') {
      const { records } = await readHistory(connection, migrations, direction);
      for (const [index, migration] of migrations.entries()) {
        const state = records[index]?.state ?? 'pending';
        console.info(`${state} ${migration.name}`);
        if (state !== 'applied') process.exitCode = 1;
      }
      return;
    }
    await connection.query(
      'SET SESSION autocommit = 1, lock_wait_timeout = 30, sql_quote_show_create = 1',
    );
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
      const existingTables = migration.tableNames.filter((table) => tables.has(table));
      try {
        if (direction === 'up') {
          await applyMigration(connection, migration, state, existingTables);
        } else {
          await revertMigration(connection, migration, state, existingTables);
        }
        console.info(`${migration.name} ${direction} 完成。`);
      } catch (error) {
        if (error instanceof MigrationError) throw error;
        const recovery = migration.tableNames.length > 0
          ? '核对状态后按原方向重试'
          : '核对实际结构和迁移前备份后恢复';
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
if ((direction !== 'up' && direction !== 'down' && direction !== 'status') || process.argv.length !== 3) {
  console.error('用法：corepack pnpm --filter @mes/database db:migrate <up|down|status>');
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
