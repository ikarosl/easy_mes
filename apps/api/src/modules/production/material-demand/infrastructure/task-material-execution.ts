import { getPool, withActiveConnection } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { readCurrentMaterialDemandIssuedTotals } from '../../../inventory/allocation/public.js';
import { lockTask } from '../../tasks/infrastructure/mysql-production-task-query.js';
import { type MaterialDemandStatus } from '../domain/task-material-demand.js';

export interface StockTaskMaterialDemand {
  id: string;
  materialVariantId: string;
  variantCode: string;
  unit: string;
  requestedQuantity: number;
  issuedQuantity: number;
  closedQuantity: number;
  version: number;
  status: MaterialDemandStatus;
  requestedForProductId: string;
}

async function withinStockTransaction<T>(work: (db: PoolConnection) => Promise<T>): Promise<T> {
  return withActiveConnection(getPool(), async (db) => {
    if (!('release' in db)) throw new Error('生产需求必须与仓库单据在同一事务内办理');
    return work(db);
  });
}

/** 仓库写入前先锁任务，再锁本次需求。空集合只锁任务。 */
export function lockTaskMaterialDemandsForStock(taskId: string, demandIds: readonly string[]) {
  return withinStockTransaction(async (db) => {
    const task = await lockTask(db, taskId);
    const ids = [...new Set(demandIds)];
    const demands = new Map<string, StockTaskMaterialDemand>();
    if (ids.length) {
      const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
      const [rows] = await db.execute<
        (RowDataPacket & Omit<StockTaskMaterialDemand, 'issuedQuantity'>)[]
      >(
        `SELECT CAST(d.id AS CHAR) AS id, CAST(d.material_variant_id AS CHAR) AS materialVariantId,
                d.variant_code AS variantCode, d.unit, d.requested_quantity AS requestedQuantity,
                d.closed_quantity AS closedQuantity, d.version, d.status,
                CAST(r.product_id AS CHAR) AS requestedForProductId
           FROM production_material_demand d JOIN production_material_request r ON r.id = d.request_id
          WHERE r.task_id = CAST(? AS UNSIGNED) AND d.id IN (${placeholders})
          ORDER BY d.id FOR UPDATE OF d`,
        [taskId, ...ids],
      );
      if (rows.length !== ids.length) {
        throw new BusinessRuleError(
          'not-found',
          'TASK_MATERIAL_DEMAND_NOT_FOUND',
          '未找到本任务的用料需求，请刷新后重试。',
        );
      }
      const issued = await readCurrentMaterialDemandIssuedTotals(db, ids);
      for (const row of rows)
        demands.set(row.id, { ...row, issuedQuantity: issued.get(row.id) ?? 0 });
    }
    return {
      taskId: task.id,
      taskNo: task.taskNo,
      status: task.status,
      workOrderId: task.workOrderId,
      productId: task.productId,
      demands,
    };
  });
}

/** 领料或领料差额流水及已确认单据写入后更新需求状态。正常退料不调用。 */
export async function recordTaskMaterialIssue(
  taskId: string,
  demandId: string,
  quantityChange: number,
  actorId: string,
  options: { correction?: boolean } = {},
): Promise<{ issuedQuantity: number; status: MaterialDemandStatus }> {
  return withinStockTransaction(async (db) => {
    const task = await lockTaskMaterialDemandsForStock(taskId, [demandId]);
    const before = task.demands.get(demandId)!;
    const currentProduct = before.requestedForProductId === task.productId;
    const taskActive = task.status === 'pending' || task.status === 'doing';
    if (!options.correction) {
      if (!taskActive || before.status !== 'open' || !currentProduct || quantityChange <= 0) {
        throw new BusinessRuleError(
          'conflict',
          'TASK_MATERIAL_DEMAND_NOT_OPEN',
          '只能为当前产品的未完成需求确认领料。',
        );
      }
    }
    const issuedQuantity = before.issuedQuantity;
    const previousIssuedQuantity = issuedQuantity - quantityChange;
    if (
      !Number.isSafeInteger(quantityChange) ||
      previousIssuedQuantity < 0 ||
      issuedQuantity < 0 ||
      issuedQuantity > before.requestedQuantity
    ) {
      throw new BusinessRuleError(
        'conflict',
        'TASK_MATERIAL_ISSUE_LIMIT',
        '本次领料数量超出需求可记账范围，请核对数量。',
      );
    }
    const mayReopen = before.status !== 'closed' && currentProduct && taskActive;
    let status: MaterialDemandStatus = before.status;
    if (status !== 'closed') {
      status =
        issuedQuantity === before.requestedQuantity ? 'fulfilled' : mayReopen ? 'open' : 'closed';
    }
    const closedQuantity = status === 'closed' ? before.requestedQuantity - issuedQuantity : 0;
    await db.execute(
      `UPDATE production_material_demand
          SET closed_quantity = ?, status = ?, version = version + 1
        WHERE id = CAST(? AS UNSIGNED)`,
      [closedQuantity, status, demandId],
    );
    await writeTransactionalAudit(db, {
      actorId,
      action: options.correction
        ? 'production-material-demand.correct-issue'
        : 'production-material-demand.issue',
      targetId: demandId,
      before: {
        taskId,
        issuedQuantity: previousIssuedQuantity,
        closedQuantity: before.closedQuantity,
        status: before.status,
      },
      after: { taskId, issuedQuantity, closedQuantity, status },
    });
    return { issuedQuantity, status };
  });
}
