import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import {
  CatalogDemoSeedError as DemoMaterialSeedError,
  insertDemoRecord,
  type ReadDemoActorId,
  withCatalogDemoTransaction,
} from './mysql-seed-demo-catalog.js';
import { materialKind, materialVariantCode } from '../materials/domain/material.js';

export { DemoMaterialSeedError };

const categoryCode = 'DEMO-MATERIAL';
const materialCode = 'DEMO-PIN';
const materialInitializationAction = 'product.demo.material.initialize';
const demoVersions = [
  { majorVersion: 0, minorVersion: 0 },
  { majorVersion: 1, minorVersion: 2 },
].map((version) => ({ ...version, code: materialVariantCode(materialCode, version) }));

export async function seedDemoMaterial(
  readActorId: ReadDemoActorId,
): Promise<{ created: boolean; materialCode: string; variantCodes: string[] }> {
  const variantCodes = demoVersions.map(({ code }) => code);
  const created = await withCatalogDemoTransaction('easy-mes-material-demo:', (connection) =>
    initializeDemoMaterial(connection, readActorId, variantCodes),
  );
  return { created, materialCode, variantCodes };
}

async function initializeDemoMaterial(
  connection: PoolConnection,
  readActorId: ReadDemoActorId,
  variantCodes: string[],
): Promise<boolean> {
  const targets = await readSystemInitializationTargets(connection, materialInitializationAction);
  if (targets.length > 1) {
    throw new DemoMaterialSeedError(`发现重复的 ${materialCode} 初始化记录，请核对操作日志。`);
  }
  const [materialId] = targets;
  if (materialId) {
    const codePlaceholders = variantCodes.map(() => '?').join(', ');
    const [versions] = await connection.execute<RowDataPacket[]>(
      `SELECT v.id FROM materials AS m
       JOIN item_categories AS c ON c.id = m.category_id AND c.item_kind = ?
       JOIN material_variants AS v ON v.material_id = m.id
       WHERE m.id = CAST(? AS UNSIGNED) AND m.material_code = ?
       AND v.variant_code IN (${codePlaceholders})`,
      [materialKind, materialId, materialCode, ...variantCodes],
    );
    if (versions.length !== variantCodes.length) {
      throw new DemoMaterialSeedError(
        `演示物料 ${materialCode} 的初始化记录仍在，请核对原物料、分类及版本 ${variantCodes.join('、')}。`,
      );
    }
    return false;
  }

  const actorId = await readActorId(connection);
  if (!actorId) {
    throw new DemoMaterialSeedError(
      '未找到启用的初始管理员，请先初始化或核对当前数据库的管理员账号。',
    );
  }
  const categoryId = await insertDemoRecord(
    connection,
    'product.demo.material-category.initialize',
    categoryCode,
    `INSERT INTO item_categories (category_code, category_name, item_kind, created_by, updated_by)
     VALUES (?, '演示物料', ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
    [categoryCode, materialKind, actorId, actorId],
  );
  const newMaterialId = await insertDemoRecord(
    connection,
    materialInitializationAction,
    materialCode,
    `INSERT INTO materials
      (material_code, material_name, category_id, unit, acquire_method, spec_values, created_by, updated_by)
     VALUES (?, '演示用定位销', CAST(? AS UNSIGNED), '件', 'purchased', ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
    [materialCode, categoryId, JSON.stringify({ columns: [], rows: [] }), actorId, actorId],
  );
  for (const { majorVersion, minorVersion, code } of demoVersions) {
    await insertDemoRecord(
      connection,
      'product.demo.material-variant.initialize',
      code,
      `INSERT INTO material_variants
        (material_id, major_version, minor_version, variant_code, created_by, updated_by)
       VALUES (CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED))`,
      [newMaterialId, majorVersion, minorVersion, code, actorId, actorId],
    );
  }
  return true;
}
