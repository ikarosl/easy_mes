import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import type { WorkOrderDraft } from '../domain/work-order.js';
import { createWorkOrder } from './mysql-work-order.repository.js';

type DemoWorkOrder = Pick<
  WorkOrderDraft,
  'orderType' | 'productName' | 'productSpec' | 'unit' | 'plannedQuantity'
> & {
  action: string;
};

type ReadDemoActorId = (connection: PoolConnection) => Promise<string | null>;

const demoOrders: readonly DemoWorkOrder[] = [
  {
    action: 'work-order.demo.mass-production.initialize',
    orderType: 'mass_production',
    productName: '演示用定位支架',
    productSpec: null,
    unit: '件',
    plannedQuantity: 20,
  },
  {
    action: 'work-order.demo.research.initialize',
    orderType: 'research',
    productName: '演示用散热外壳',
    productSpec: '试制版 120 × 80 mm',
    unit: '件',
    plannedQuantity: 3,
  },
];

export class DemoWorkOrderSeedError extends Error {}

export async function seedDemoWorkOrders(
  readActorId: ReadDemoActorId,
): Promise<{ created: number; existing: number }> {
  const connection = await getPool().getConnection();
  try {
    const [[{ acquired }]] = await connection.query<
      (RowDataPacket & { acquired: number | string | null })[]
    >(
      `SELECT GET_LOCK(SHA2(CONCAT('easy-mes-production-demo:', LOWER(DATABASE())), 256), 30)
              AS acquired`,
    );
    if (acquired !== 1 && acquired !== '1') {
      throw new DemoWorkOrderSeedError('无法取得演示工单初始化锁，请稍后重试。');
    }
    await connection.beginTransaction();
    try {
      const created = await initializeDemoOrders(connection, readActorId);
      await connection.commit();
      return { created, existing: demoOrders.length - created };
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    }
  } finally {
    // 会话锁持续到事务提交或回滚后，随连接一起释放。
    connection.destroy();
  }
}

async function initializeDemoOrders(
  connection: PoolConnection,
  readActorId: ReadDemoActorId,
): Promise<number> {
  const ordersToCreate: DemoWorkOrder[] = [];
  for (const sample of demoOrders) {
    if (!(await demoOrderExists(connection, sample.action))) ordersToCreate.push(sample);
  }
  if (ordersToCreate.length === 0) return 0;

  const actorId = await readActorId(connection);
  if (!actorId) {
    throw new DemoWorkOrderSeedError(
      '未找到启用的初始管理员，请先初始化或核对当前数据库的管理员账号。',
    );
  }
  const [[dates]] = await connection.query<
    (RowDataPacket & {
      planStartDate: string;
      planEndDate: string;
    })[]
  >(
    `SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS planStartDate,
            DATE_FORMAT(CURRENT_DATE() + INTERVAL 7 DAY, '%Y-%m-%d') AS planEndDate`,
  );
  for (const { action, ...draft } of ordersToCreate) {
    const order = await createWorkOrder(
      connection,
      {
        ...draft,
        planStartDate: dates.planStartDate,
        planEndDate: dates.planEndDate,
        workOrderOwnerId: null,
        customerName: null,
        externalOrderNo: null,
        qualityLevel: null,
        remark: null,
      },
      actorId,
    );
    await writeTransactionalAudit(connection, {
      actorId: '0',
      action,
      targetId: order.id,
      before: null,
      after: { id: order.id, workOrderNo: order.workOrderNo },
    });
  }
  return ordersToCreate.length;
}

async function demoOrderExists(connection: PoolConnection, action: string): Promise<boolean> {
  const targets = await readSystemInitializationTargets(connection, action);
  if (targets.length > 1) {
    throw new DemoWorkOrderSeedError(`发现重复的演示工单初始化记录（${action}），请核对操作日志。`);
  }
  const [targetId] = targets;
  if (!targetId) return false;
  const [orders] = await connection.execute<RowDataPacket[]>(
    'SELECT 1 FROM production_work_order WHERE id = CAST(? AS UNSIGNED)',
    [targetId],
  );
  if (orders.length === 0) {
    throw new DemoWorkOrderSeedError(
      `演示工单 ${targetId} 的初始化记录仍在，请核对原工单和操作日志。`,
    );
  }
  return true;
}
