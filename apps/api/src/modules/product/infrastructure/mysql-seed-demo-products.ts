import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { readWorkOrderProductForShare } from './mysql-product.repository.js';

export class DemoProductSeedError extends Error {}

interface DemoProduct {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
}

async function initializedId(
  connection: PoolConnection,
  action: string,
): Promise<string | undefined> {
  const ids = await readSystemInitializationTargets(connection, action);
  if (ids.length > 1)
    throw new DemoProductSeedError(`存在重复的演示资料初始化记录（${action}），请核对操作日志。`);
  return ids[0];
}

async function recordCreation(
  connection: PoolConnection,
  action: string,
  code: string,
): Promise<string> {
  const [[{ id }]] = await connection.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  await writeTransactionalAudit(connection, {
    actorId: '0',
    action,
    targetId: id,
    before: null,
    after: { id, code },
  });
  return id;
}

async function ensureDemoCategory(connection: PoolConnection, actorId: string): Promise<string> {
  const action = 'product.demo.category.initialize';
  const code = 'DEMO-FINISHED';
  let id = await initializedId(connection, action);
  if (!id) {
    await connection.execute(
      `INSERT INTO item_categories (category_code, category_name, item_kind, status, created_by, updated_by)
       VALUES (?, '演示成品', 'finished_product', 1, ?, ?)`,
      [code, actorId, actorId],
    );
    id = await recordCreation(connection, action, code);
  }
  const [rows] = await connection.execute<RowDataPacket[]>(
    "SELECT id FROM item_categories WHERE id=? AND item_kind='finished_product' AND status=1 FOR SHARE",
    [id],
  );
  if (!rows.length) throw new DemoProductSeedError('原演示分类已停用或缺失，请核对后再初始化。');
  return id;
}

export async function ensureDemoProduct(
  connection: PoolConnection,
  actorId: string,
  code: string,
  name: string,
): Promise<DemoProduct> {
  const action = `product.demo.${code.toLowerCase()}.initialize`;
  let id = await initializedId(connection, action);
  if (!id) {
    const categoryId = await ensureDemoCategory(connection, actorId);
    await connection.execute(
      `INSERT INTO products
        (item_code, product_name, category_id, unit, acquire_method, spec_values, status, created_by, updated_by)
       VALUES (?, ?, ?, '件', 'self_made', ?, 1, ?, ?)`,
      [code, name, categoryId, JSON.stringify({ columns: [], rows: [] }), actorId, actorId],
    );
    id = await recordCreation(connection, action, code);
  }
  const product = await readWorkOrderProductForShare(connection, id);
  if (!product)
    throw new DemoProductSeedError(
      `原演示成品 ${code} 缺失或已不可用于生产，请核对产品及所属分类。`,
    );
  return {
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    unit: product.unit,
  };
}
