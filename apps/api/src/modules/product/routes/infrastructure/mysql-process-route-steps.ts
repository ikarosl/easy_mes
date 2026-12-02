import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { ProductStatus } from '../../domain/product.js';
import type { ProcessRouteStep } from '../domain/process-route.js';

interface ProcessRouteStepRow extends RowDataPacket {
  id: string;
  process_step_id: string;
  step_order: number;
  step_code_snapshot: string;
  step_name_snapshot: string;
  description_snapshot: string | null;
  sop_file_id: string | null;
  sop_file_name_snapshot: string | null;
  sop_version_no_snapshot: string | null;
  status: ProductStatus;
  remark: string | null;
}

interface ProcessRouteStepNameRow extends RowDataPacket {
  route_id: string;
  step_name_snapshot: string;
}

export type ProcessRouteStepSnapshot = Omit<ProcessRouteStep, 'id'> & {
  sopObjectKey: string | null;
};

export async function readRouteSteps(
  db: Pick<PoolConnection, 'execute'>,
  routeId: string,
  enabledForTask = false,
): Promise<ProcessRouteStep[]> {
  const [rows] = await db.execute<ProcessRouteStepRow[]>(
    `SELECT id, process_step_id, step_order, step_code_snapshot, step_name_snapshot,
       description_snapshot, sop_file_id, sop_file_name_snapshot, sop_version_no_snapshot, status, remark
     FROM process_route_steps WHERE route_id = CAST(? AS UNSIGNED) AND is_deleted = 0
     ${enabledForTask ? 'AND status = 1' : ''}
     ORDER BY step_order${enabledForTask ? ' FOR SHARE' : ''}`,
    [routeId],
  );
  return rows.map((row) => ({
    id: row.id,
    processStepId: row.process_step_id,
    stepOrder: row.step_order,
    stepCode: row.step_code_snapshot,
    stepName: row.step_name_snapshot,
    description: row.description_snapshot,
    sopFileId: row.sop_file_id,
    sopFileName: row.sop_file_name_snapshot,
    sopFileVersionNo: row.sop_version_no_snapshot,
    status: row.status,
    remark: row.remark,
  }));
}

export async function readRouteStepNames(
  db: PoolConnection,
  routeIds: string[],
): Promise<Map<string, string[]>> {
  const names = new Map<string, string[]>();
  if (routeIds.length === 0) return names;

  const placeholders = routeIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [rows] = await db.execute<ProcessRouteStepNameRow[]>(
    `SELECT route_id, step_name_snapshot FROM process_route_steps
     WHERE route_id IN (${placeholders}) AND is_deleted = 0 ORDER BY route_id, step_order`,
    routeIds,
  );
  for (const row of rows) {
    const routeNames = names.get(row.route_id);
    if (routeNames) routeNames.push(row.step_name_snapshot);
    else names.set(row.route_id, [row.step_name_snapshot]);
  }
  return names;
}

export async function hasEnabledRouteStep(db: PoolConnection, routeId: string): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM process_route_steps WHERE route_id = CAST(? AS UNSIGNED)
     AND is_deleted = 0 AND status = 1 LIMIT 1`,
    [routeId],
  );
  return rows.length > 0;
}

export async function softDeleteRouteSteps(
  db: PoolConnection,
  routeId: string,
  actorId: string,
  afterOrder = 0,
): Promise<void> {
  await db.execute(
    `UPDATE process_route_steps SET is_deleted = 1, deleted_by = CAST(? AS UNSIGNED),
       deleted_at = CURRENT_TIMESTAMP(3), updated_by = CAST(? AS UNSIGNED)
     WHERE route_id = CAST(? AS UNSIGNED) AND is_deleted = 0 AND step_order > ?`,
    [actorId, actorId, routeId, afterOrder],
  );
}

export async function writeRouteStep(
  db: PoolConnection,
  routeId: string,
  step: ProcessRouteStepSnapshot,
  actorId: string,
): Promise<void> {
  // 同一路线重新使用某个顺序时沿用原步骤 ID，便于维持该步骤的附件引用。
  await db.execute(
    `INSERT INTO process_route_steps
       (route_id, process_step_id, step_order, step_code_snapshot, step_name_snapshot,
        description_snapshot, sop_file_id, sop_file_name_snapshot, sop_object_key_snapshot,
        sop_version_no_snapshot, status, remark, created_by, updated_by)
     VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, ?, ?, CAST(? AS UNSIGNED),
       ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED)) AS incoming
     ON DUPLICATE KEY UPDATE process_step_id = incoming.process_step_id,
       step_code_snapshot = incoming.step_code_snapshot, step_name_snapshot = incoming.step_name_snapshot,
       description_snapshot = incoming.description_snapshot, sop_file_id = incoming.sop_file_id,
       sop_file_name_snapshot = incoming.sop_file_name_snapshot,
       sop_object_key_snapshot = incoming.sop_object_key_snapshot,
       sop_version_no_snapshot = incoming.sop_version_no_snapshot, status = incoming.status,
       remark = incoming.remark, updated_by = incoming.updated_by, updated_at = CURRENT_TIMESTAMP(3),
       is_deleted = 0, deleted_by = NULL, deleted_at = NULL`,
    [
      routeId,
      step.processStepId,
      step.stepOrder,
      step.stepCode,
      step.stepName,
      step.description,
      step.sopFileId,
      step.sopFileName,
      step.sopObjectKey,
      step.sopFileVersionNo,
      step.status,
      step.remark,
      actorId,
      actorId,
    ],
  );
}
