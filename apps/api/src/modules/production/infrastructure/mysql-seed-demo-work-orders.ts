import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { readSystemInitializationTargets } from '../../../common/audit/system-initialization-audit.js';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { ensureDemoProduct } from '../../product/public.js';
import type { WorkOrderRecord } from '../domain/work-order.js';
import { createWorkOrder } from './mysql-work-order.repository.js';

type DemoWorkOrder = Pick<WorkOrderRecord, 'orderType' | 'productName' | 'plannedQuantity'> & {
  action: string;
  productCode: string;
};

type ReadDemoActorId = (connection: PoolConnection) => Promise<string | null>;

const demoOrders: readonly DemoWorkOrder[] = [
  {
    action: 'work-order.demo.mass-production.initialize',
    orderType: 'mass_production',
    productCode: 'DEMO-BRACKET',
    productName: '演示用定位支架',
    plannedQuantity: 20,
  },
  {
    action: 'work-order.demo.research.initialize',
    orderType: 'research',
    productCode: 'DEMO-HOUSING',
    productName: '演示用散热外壳',
    plannedQuantity: 3,
  },
];

export class DemoWorkOrderSeedError extends Error {}

export async function seedDemoWorkOrders(
  readActorId: ReadDemoActorId,
): Promise<{ created: number; existing: number; linked: number }> {
  return withDemoTransaction((connection) => initializeDemoOrders(connection, readActorId));
}

export async function seedDemoTask(readActorId: ReadDemoActorId): Promise<string> {
  const action = 'production.task.demo.initialize';
  return withDemoTransaction(async (connection) => {
    const ids = await readSystemInitializationTargets(connection, action);
    if (ids.length > 1)
      throw new DemoWorkOrderSeedError('演示任务的初始化记录重复，请核对操作日志。');
    if (ids.length) {
      const [[task]] = await connection.execute<(RowDataPacket & { task_no: string })[]>(
        'SELECT task_no FROM production_task WHERE id=?',
        [ids[0]],
      );
      if (!task) throw new DemoWorkOrderSeedError('演示任务缺失，请核对原任务和操作日志。');
      return task.task_no;
    }
    const actorId = await readActorId(connection);
    if (!actorId) throw new DemoWorkOrderSeedError('请先启用初始管理员，再创建演示任务。');
    const sample = demoOrders[0];
    const product = await ensureDemoProduct(
      connection,
      actorId,
      sample.productCode,
      sample.productName,
    );
    const taskNo = await allocateBusinessNumber(connection, 'production_batch');
    await connection.execute(
      `INSERT INTO production_task
         (task_no,product_model,market_owner_id,task_type,product_id,product_code,product_name,unit,planned_quantity,owner_id,created_by)
       VALUES (?, ?, ?, 'mass_production', ?, ?, ?, ?, 10, ?, ?)`,
      [
        taskNo,
        product.productName,
        actorId,
        product.productId,
        product.productCode,
        product.productName,
        product.unit,
        actorId,
        actorId,
      ],
    );
    const [[row]] = await connection.query<(RowDataPacket & { id: string })[]>(
      'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
    );
    await writeTransactionalAudit(connection, {
      actorId: '0',
      action,
      targetId: row.id,
      before: null,
      after: { taskNo, productId: product.productId },
    });
    return taskNo;
  });
}

async function withDemoTransaction<T>(
  work: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    const [[{ acquired }]] = await connection.query<
      (RowDataPacket & { acquired: number | string | null })[]
    >(
      `SELECT GET_LOCK(SHA2(CONCAT('easy-mes-production-demo:', LOWER(DATABASE())), 256), 30)
              AS acquired`,
    );
    if (acquired !== 1 && acquired !== '1') {
      throw new DemoWorkOrderSeedError('无法取得生产演示数据初始化锁，请稍后重试。');
    }
    await connection.beginTransaction();
    try {
      const result = await work(connection);
      await connection.commit();
      return result;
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
): Promise<{ created: number; existing: number; linked: number }> {
  const pending: { sample: DemoWorkOrder; orderId?: string }[] = [];
  for (const sample of demoOrders) {
    const order = await readDemoOrder(connection, sample.action);
    if (!order) {
      pending.push({ sample });
    } else if (
      order.productId === null &&
      order.status === 'draft' &&
      order.version === 1 &&
      order.productName === sample.productName &&
      order.unit === '件' &&
      order.orderType === sample.orderType
    ) {
      pending.push({ sample, orderId: order.id });
    }
  }
  const result = { created: 0, existing: demoOrders.length, linked: 0 };
  if (pending.length === 0) return result;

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
  for (const { sample, orderId } of pending) {
    const { action, orderType, plannedQuantity } = sample;
    const product = await ensureDemoProduct(
      connection,
      actorId,
      sample.productCode,
      sample.productName,
    );
    if (orderId) {
      await connection.execute(
        'UPDATE production_work_order SET product_id=?, product_code=?, product_name=?, unit=?, version=version+1 WHERE id=?',
        [product.productId, product.productCode, product.productName, product.unit, orderId],
      );
      await writeTransactionalAudit(connection, {
        action: 'work-order.demo.product.assign',
        actorId,
        targetId: orderId,
        before: { productId: null, productName: sample.productName, unit: '件' },
        after: product,
      });
      result.linked++;
      continue;
    }
    const order = await createWorkOrder(
      connection,
      {
        ...product,
        orderType,
        plannedQuantity,
        planStartDate: dates.planStartDate,
        planEndDate: dates.planEndDate,
        workOrderOwnerId: null,
        customerName: null,
        externalOrderNo: null,
        qualityLevel: null,
        remark: null,
      },
      actorId,
      await allocateBusinessNumber(connection, 'work_order'),
    );
    await writeTransactionalAudit(connection, {
      actorId: '0',
      action,
      targetId: order.id,
      before: null,
      after: { id: order.id, workOrderNo: order.workOrderNo },
    });
    result.created++;
    result.existing--;
  }
  return result;
}

type DemoOrderRow = RowDataPacket &
  Pick<
    WorkOrderRecord,
    'id' | 'status' | 'version' | 'productId' | 'productName' | 'unit' | 'orderType'
  >;

async function readDemoOrder(
  connection: PoolConnection,
  action: string,
): Promise<DemoOrderRow | undefined> {
  const targets = await readSystemInitializationTargets(connection, action);
  if (targets.length > 1) {
    throw new DemoWorkOrderSeedError(`发现重复的演示工单初始化记录（${action}），请核对操作日志。`);
  }
  const [targetId] = targets;
  if (!targetId) return undefined;
  const [orders] = await connection.execute<DemoOrderRow[]>(
    `SELECT id, status, version, product_id AS productId, product_name AS productName, unit, order_type AS orderType
       FROM production_work_order WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [targetId],
  );
  if (orders.length === 0) {
    throw new DemoWorkOrderSeedError(
      `演示工单 ${targetId} 的初始化记录仍在，请核对原工单和操作日志。`,
    );
  }
  return orders[0];
}
