import { shipmentOutboundPermissions } from '@mes/contracts/inventory';
import { permissionMatches, toBeijingISOString } from '@mes/utils';
import type { PoolConnection } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { allocateBusinessNumber } from '../../../../common/numbering/mysql-business-number.js';
import { lockShipmentTask } from '../../../production/public.js';
import type { StockWriteContext } from '../../application/inventory.repository.js';
import { invalidStockDraft, lastStockInsertId } from '../../infrastructure/stock-write-shared.js';
import { executeStockWrite } from '../../infrastructure/stock-write.js';
import type {
  NewShipment,
  ShipmentFields,
  ShipmentLink,
} from '../application/shipment.repository.js';
import { attachShipment, isLinked, lockShipment } from './shipment-link.js';

function taskActor(context: StockWriteContext) {
  return { userId: context.actorId, permissions: context.permissions };
}
function values(input: ShipmentFields) {
  return [
    input.quantity,
    toBeijingISOString(input.shippedAt).slice(0, 23).replace('T', ' '),
    input.carrier?.trim() || null,
    input.trackingNo?.trim() || null,
    input.remark?.trim() || null,
  ];
}

async function auditShipment(
  db: PoolConnection,
  id: string,
  actorId: string,
  before: object | null,
  version: number,
) {
  const after = await lockShipment(db, id, version);
  await writeTransactionalAudit(db, {
    actorId,
    action: before ? 'inventory.shipment.update' : 'inventory.shipment.create',
    targetId: id,
    before,
    after,
  });
  return after;
}

export function createShipment(input: NewShipment, context: StockWriteContext) {
  const { outboundId, outboundVersion } = input;
  if ((outboundId === undefined) !== (outboundVersion === undefined))
    invalidStockDraft('请选择发货出库单并核对版本');
  return executeStockWrite('inventory.shipment.create.v1', input, context, null, async (db) => {
    const task = await lockShipmentTask(input.taskId, taskActor(context));
    if (task.productId !== input.productId) invalidStockDraft('任务产品已变化，请刷新后核对');
    const shipmentNo = await allocateBusinessNumber(db, 'shipment');
    await db.execute(
      `INSERT INTO finished_product_shipment
        (shipment_no,task_id,task_no,product_id,product_code,product_name,unit,quantity,shipped_at,carrier,tracking_no,remark,created_by,updated_by)
       VALUES (?,CAST(? AS UNSIGNED),?,CAST(? AS UNSIGNED),?,?,?,?,?,?,?,?,CAST(? AS UNSIGNED),CAST(? AS UNSIGNED))`,
      [
        shipmentNo,
        task.taskId,
        task.taskNo,
        task.productId,
        task.productCode,
        task.productName,
        task.unit,
        ...values(input),
        context.actorId,
        context.actorId,
      ],
    );
    const id = await lastStockInsertId(db);
    const created = await auditShipment(db, id, context.actorId, null, 1);
    if (outboundId !== undefined && outboundVersion !== undefined)
      await attachShipment(db, outboundId, { id, created, outboundVersion }, context.actorId);
    return id;
  });
}

export function updateShipment(
  id: string,
  input: ShipmentFields & { version: number },
  context: StockWriteContext,
) {
  return executeStockWrite('inventory.shipment.update.v1', input, context, id, async (db) => {
    const before = await lockShipment(db, id, input.version, taskActor(context));
    if (before.quantity !== input.quantity && (await isLinked(db, id)))
      invalidStockDraft('已关联出库单，不能修改发货数量');
    await db.execute(
      `UPDATE finished_product_shipment SET quantity=?,shipped_at=?,carrier=?,tracking_no=?,remark=?,
        updated_by=CAST(? AS UNSIGNED),updated_at=CURRENT_TIMESTAMP(3),version=version+1
        WHERE id=CAST(? AS UNSIGNED)`,
      [...values(input), context.actorId, id],
    );
    await auditShipment(db, id, context.actorId, before, before.version + 1);
    return id;
  });
}

export function linkShipment(
  id: string,
  input: ShipmentLink & { version: number },
  context: StockWriteContext,
) {
  return executeStockWrite('inventory.shipment.link.v1', input, context, id, async (db) => {
    const actor = permissionMatches(context.permissions, shipmentOutboundPermissions.view)
      ? undefined
      : taskActor(context);
    await attachShipment(
      db,
      input.outboundId,
      { id, version: input.version, actor, outboundVersion: input.outboundVersion },
      context.actorId,
    );
    return id;
  });
}
