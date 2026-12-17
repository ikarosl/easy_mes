import type { ReviewedTaskDemand } from '@mes/contracts/production';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  assertMaterialDemandCanClose,
  assertNoPendingProductionMaterialDocuments,
} from '../../../inventory/allocation/public.js';
import type { DemandDisposition } from '../../tasks/domain/production-task.js';

export interface OpenMaterialDemand {
  id: string;
  version: number;
  materialCode: string;
  unit: string;
  requestedQuantity: number;
}

export async function readTaskOpenDemands(
  db: PoolConnection,
  taskId: string,
  lock: boolean,
): Promise<OpenMaterialDemand[]> {
  const [rows] = await db.execute<(RowDataPacket & OpenMaterialDemand)[]>(
    `SELECT CAST(d.id AS CHAR) AS id, d.version, d.material_code AS materialCode,
      d.unit, d.requested_quantity AS requestedQuantity
     FROM production_material_request r JOIN production_material_demand d ON d.request_id = r.id
     WHERE r.task_id = ? AND d.status = 'open' ORDER BY d.id ${lock ? 'FOR UPDATE' : ''}`,
    [taskId],
  );
  return rows;
}

export async function closeMaterialDemand(
  db: PoolConnection,
  row: OpenMaterialDemand,
  actorId: string,
  taskId: string,
  reason: string,
  retainedForOrder: string | null = null,
): Promise<void> {
  const issuedQuantity = await assertMaterialDemandCanClose(db, row.id);
  const closedQuantity = row.requestedQuantity - issuedQuantity;
  await db.execute(
    `UPDATE production_material_demand SET status = 'closed', closed_quantity = ?,
       retained_for_work_order_id = ?, version = version + 1 WHERE id = ?`,
    [closedQuantity, retainedForOrder, row.id],
  );
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production-material-demand.close',
    targetId: row.id,
    before: { taskId, status: 'open', requestedQuantity: row.requestedQuantity },
    after: {
      taskId,
      status: 'closed',
      issuedQuantity,
      closedQuantity,
      retainedForWorkOrderId: retainedForOrder,
      reason,
    },
  });
}

export async function closeTaskMaterials(
  db: PoolConnection,
  task: { id: string; workOrderId: string | null },
  actorId: string,
  reason: string,
  reviewed: readonly (ReviewedTaskDemand & { disposition?: DemandDisposition['disposition'] })[],
): Promise<void> {
  await assertNoPendingProductionMaterialDocuments(db, task.id);
  const rows = await readTaskOpenDemands(db, task.id, true);
  const choices = new Map(reviewed.map((item) => [item.demandId, item]));
  if (
    choices.size !== reviewed.length ||
    choices.size !== rows.length ||
    rows.some((row) => choices.get(row.id)?.version !== row.version)
  ) {
    throw new BusinessRuleError(
      'conflict',
      'TASK_MATERIAL_DECISION_REQUIRED',
      '待关闭的用料需求已变化，请刷新并重新核对物料和数量。',
    );
  }
  for (const row of rows) {
    const retain = choices.get(row.id)?.disposition === 'retain';
    if (retain && !task.workOrderId) {
      throw new BusinessRuleError(
        'invalid-input',
        'TASK_MATERIAL_NO_ORIGINAL_ORDER',
        '独立任务没有可保留备料参考的原工单。',
      );
    }
    await closeMaterialDemand(db, row, actorId, task.id, reason, retain ? task.workOrderId : null);
  }
}
