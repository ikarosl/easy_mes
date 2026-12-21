import { readFile } from 'node:fs/promises';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';

type ReadDemoActorId = (connection: PoolConnection) => Promise<string | null>;
export class CatalogDemoSeedError extends Error {}

const demoAction = 'product.demo.bom.initialize';

export async function seedDemoCatalog(readActorId: ReadDemoActorId) {
  const connection = await getPool().getConnection();
  try {
    const [[{ acquired }]] = await connection.execute<
      (RowDataPacket & { acquired: number | string | null })[]
    >('SELECT GET_LOCK(SHA2(CONCAT(?, LOWER(DATABASE())), 256), 30) AS acquired', [
      'easy-mes-demo-catalog:',
    ]);
    if (Number(acquired) !== 1)
      throw new CatalogDemoSeedError('无法取得演示资料初始化锁，请稍后重试。');
    await connection.beginTransaction();
    try {
      const result = await loadCatalog(connection, readActorId);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      if (error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY') {
        throw new CatalogDemoSeedError(
          '演示分类、产品或物料编码已被占用，已回滚本次加载。请核对现有资料。',
        );
      }
      throw error;
    }
  } finally {
    // 会话锁持续到事务提交或回滚后，随连接一起释放。
    connection.destroy();
  }
}

async function loadCatalog(connection: PoolConnection, readActorId: ReadDemoActorId) {
  const targets = await readSystemInitializationTargets(connection, demoAction);
  if (targets.length > 1) {
    throw new CatalogDemoSeedError('发现重复的演示物料清单初始化记录，请核对操作日志。');
  }
  if (targets.length) {
    const [[product]] = await connection.execute<RowDataPacket[]>(
      'SELECT item_code AS code FROM products WHERE id = CAST(? AS UNSIGNED)',
      [targets[0]],
    );
    if (!product) throw new CatalogDemoSeedError('原演示产品缺失，请核对操作日志。');
    return { productCode: String(product.code), created: false };
  }

  const actorId = await readActorId(connection);
  if (!actorId) throw new CatalogDemoSeedError('请先初始化并启用初始管理员。');
  const sql = await readFile(new URL('../../../../seeds/demo.sql', import.meta.url), 'utf8');
  await connection.execute('SET @demo_actor = CAST(? AS UNSIGNED)', [actorId]);
  for (const statement of sql.split(/^-- @statement\s*$/m)) {
    await connection.query(statement.trim());
  }

  const [lines] = await connection.query<
    (RowDataPacket & {
      productId: string;
      productCode: string;
      materialId: string;
      materialCode: string;
      quantityPerUnit: number;
    })[]
  >(`SELECT CAST(p.id AS CHAR) AS productId, p.item_code AS productCode,
               CAST(m.id AS CHAR) AS materialId, m.material_code AS materialCode,
               b.quantity_per_unit AS quantityPerUnit
          FROM products p
          JOIN product_bom_line b ON b.product_id = p.id
          JOIN materials m ON m.id = b.material_id
         WHERE p.id = @demo_product ORDER BY b.id`);
  const product = lines[0];
  if (!product) throw new CatalogDemoSeedError('未生成演示物料清单，已回滚本次加载。');
  const { productId, productCode } = product;
  await writeTransactionalAudit(connection, {
    actorId: '0',
    action: demoAction,
    targetId: productId,
    before: null,
    after: {
      productId,
      productCode,
      lines: lines.map(({ materialId, materialCode, quantityPerUnit }) => ({
        materialId,
        materialCode,
        quantityPerUnit,
      })),
    },
  });
  return { productCode, created: true };
}
