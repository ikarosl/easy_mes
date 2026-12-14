import { productionOutputNo } from '@mes/contracts/production';
import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';

export interface ProductionOutputForStock {
  id: string;
  taskId: string;
  taskNo: string;
  cardId: string | null;
  cardNo: string | null;
  productId: string;
  productCode: string;
  productName: string;
  productSpec: string | null;
  unit: string;
  quantity: number;
  version: number;
}

/** 与撤销共用产出行锁。入库事务取得锁后，才能检查是否已入库并写入明细。 */
export async function lockProductionOutputsForStock(
  ids: readonly string[],
): Promise<ProductionOutputForStock[]> {
  if (ids.length === 0) return [];
  return withActiveConnection(getPool(), async (db) => {
    if (!('release' in db)) throw new Error('必须在成品入库事务内锁定产出记录');
    const [rows] = await db.execute<
      (RowDataPacket & ProductionOutputForStock & { status: string })[]
    >(
      `SELECT o.id, o.status, o.task_id AS taskId, t.task_no AS taskNo,
              o.card_id AS cardId, o.card_no AS cardNo,
              o.product_id AS productId, o.product_code AS productCode,
              o.product_name AS productName, o.product_spec AS productSpec,
              o.unit, o.quantity, o.version
         FROM production_output o JOIN production_task t ON t.id = o.task_id
        WHERE o.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
        ORDER BY o.id FOR UPDATE OF o`,
      [...ids],
    );
    const revoked = rows.find((row) => row.status !== 'confirmed');
    if (revoked || rows.length !== ids.length)
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_OUTPUT_NOT_AVAILABLE',
        revoked
          ? `产出 ${productionOutputNo(revoked.id)} 已撤销。本次均未入库，请刷新后重新勾选。`
          : '找不到所选的产出记录。本次均未入库，请刷新后重新勾选。',
      );
    return rows;
  });
}
