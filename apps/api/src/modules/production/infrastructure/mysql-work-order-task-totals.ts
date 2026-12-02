import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  addWorkOrderTaskTotals,
  emptyWorkOrderTaskTotals,
  type WorkOrderTaskSummary,
  type WorkOrderTaskTotals,
} from '../domain/work-order.js';

interface WorkOrderTaskTotalsRow extends RowDataPacket {
  work_order_id: string;
  status: WorkOrderTaskSummary['status'];
  task_count: string;
  planned_quantity: string;
}

export async function readWorkOrderTaskTotals(
  connection: PoolConnection,
  orderIds: readonly string[],
): Promise<Map<string, WorkOrderTaskTotals>> {
  const totals = new Map<string, WorkOrderTaskTotals>();
  if (orderIds.length === 0) return totals;

  const placeholders = orderIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [rows] = await connection.execute<WorkOrderTaskTotalsRow[]>(
    `SELECT work_order_id, status, COUNT(*) AS task_count, SUM(planned_quantity) AS planned_quantity
     FROM production_task WHERE work_order_id IN (${placeholders})
     GROUP BY work_order_id, status`,
    [...orderIds],
  );
  for (const row of rows) {
    const id = String(row.work_order_id);
    const summary = totals.get(id) ?? emptyWorkOrderTaskTotals();
    addWorkOrderTaskTotals(
      summary,
      row.status,
      Number(row.task_count),
      Number(row.planned_quantity),
    );
    totals.set(id, summary);
  }
  return totals;
}
