import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { requireTaskAccess } from '../domain/task-access.js';

interface ShipmentTask extends RowDataPacket {
  taskId: string;
  taskNo: string;
  productId: string | null;
  productCode: string | null;
  productName: string | null;
  unit: string | null;
  ownerId: string | null;
  releasedAt: string | null;
  status: string;
}

type TaskActor = { userId: string; permissions: readonly string[] };

function readTask(taskId: string, lock: boolean, actor?: TaskActor) {
  return withActiveConnection(getPool(), async (db) => {
    if (lock && !('release' in db)) throw new Error('须在发货事务内锁定任务');
    const [[task]] = await db.execute<ShipmentTask[]>(
      `SELECT id AS taskId, task_no AS taskNo, product_id AS productId,
              product_code AS productCode, product_name AS productName, unit,
              owner_id AS ownerId, released_at AS releasedAt, status
         FROM production_task WHERE id=CAST(? AS UNSIGNED)${lock ? ' FOR UPDATE' : ''}`,
      [taskId],
    );
    if (!task)
      throw new BusinessRuleError(
        'not-found',
        'PRODUCTION_TASK_NOT_FOUND',
        '生产任务不存在或无权查看',
      );
    if (actor) requireTaskAccess(task, actor);
    return task;
  });
}

export async function checkShipmentTaskAccess(taskId: string, actor: TaskActor) {
  await readTask(taskId, false, actor);
}

// 仓库凭发货出库制单权限使用任务的产品资料，任务页还须检查当前账号可见范围。
export async function lockShipmentTask(taskId: string, actor?: TaskActor) {
  const task = await readTask(taskId, true, actor);
  const { productId, productName, productCode, unit } = task;
  if (
    !task.releasedAt ||
    task.status === 'cancelled' ||
    !productId ||
    !productCode ||
    !productName ||
    !unit
  )
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_TASK_INVALID_STATE',
      '请选择已下达、有产品且未取消的生产任务',
    );
  return { taskId, taskNo: task.taskNo, productId, productCode, productName, unit };
}
