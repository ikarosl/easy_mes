import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';

/** 仓库用这项只读查询判断分配是否还为需求占料。 */
export function stockMaterialDemandStateQuery(): string {
  return 'SELECT id AS demand_id, status FROM production_material_demand';
}

/** 仓库可能已锁住批次，遇到并发办理任务立即交给原操作重试。 */
export function readCurrentStockMaterialDemandStates(
  demandIds: readonly string[],
): Promise<Map<string, string>> {
  if (!demandIds.length) return Promise.resolve(new Map());
  return withActiveConnection(getPool(), async (db) => {
    if (!('release' in db)) throw new Error('库存分配检查须在业务事务内执行');
    const ids = [...new Set(demandIds)];
    const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    const [rows] = await db.execute<(RowDataPacket & { id: string; status: string })[]>(
      `SELECT CAST(id AS CHAR) AS id, status FROM production_material_demand
        WHERE id IN (${placeholders}) ORDER BY id FOR SHARE NOWAIT`,
      ids,
    );
    return new Map(rows.map((row) => [row.id, row.status]));
  });
}
