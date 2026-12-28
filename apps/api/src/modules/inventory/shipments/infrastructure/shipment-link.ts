import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { checkShipmentTaskAccess } from '../../../production/public.js';
import { invalidStockDraft, requireStockVersion } from '../../infrastructure/stock-write-shared.js';
import type { ShipmentActor, ShipmentFields } from '../application/shipment.repository.js';

interface LockedShipment extends RowDataPacket, ShipmentFields {
  taskId: string;
  productId: string;
  unit: string;
  shipmentNo: string;
  version: number;
}

export async function lockShipment(
  db: PoolConnection,
  id: string,
  version: number,
  actor?: ShipmentActor,
) {
  const [[row]] = await db.execute<LockedShipment[]>(
    `SELECT shipment_no AS shipmentNo, task_id AS taskId, product_id AS productId, unit, quantity,
        shipped_at AS shippedAt, carrier, tracking_no AS trackingNo, remark, version
       FROM finished_product_shipment WHERE id=CAST(? AS UNSIGNED) FOR UPDATE`,
    [id],
  );
  if (!row) throw new BusinessRuleError('not-found', 'SHIPMENT_NOT_FOUND', '找不到发货单');
  if (actor) await checkShipmentTaskAccess(row.taskId, actor);
  if (row.version !== version)
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '发货记录已变化，请刷新后核对再办理',
    );
  return row;
}
export async function isLinked(db: PoolConnection, id: string) {
  // 调用方已锁定并核对发货单版本，关联和解除也都更新该版本。无需锁住尚未使用的关联键。
  const [[match]] = await db.execute<RowDataPacket[]>(
    'SELECT outbound_id FROM shipment_outbound WHERE shipment_id=CAST(? AS UNSIGNED)',
    [id],
  );
  return !!match;
}

interface Outbound extends RowDataPacket {
  taskId: string;
  productId: string;
  shipmentId: string | null;
  status: string;
  version: number;
}
interface OutboundLine extends RowDataPacket {
  productId: string;
  unit: string;
  quantity: number;
}

async function recordLinkChange(
  db: PoolConnection,
  outboundId: string,
  shipmentId: string,
  actorId: string,
  linked: boolean,
) {
  await db.execute(
    `UPDATE shipment_outbound SET shipment_id=CAST(? AS UNSIGNED), linked_by=CAST(? AS UNSIGNED),
       linked_at=IF(?,CURRENT_TIMESTAMP(3),NULL) WHERE outbound_id=CAST(? AS UNSIGNED)`,
    [linked ? shipmentId : null, linked ? actorId : null, linked, outboundId],
  );
  await db.execute(
    `UPDATE finished_product_shipment SET version=version+1,updated_by=CAST(? AS UNSIGNED),
       updated_at=CURRENT_TIMESTAMP(3) WHERE id=CAST(? AS UNSIGNED)`,
    [actorId, shipmentId],
  );
  await writeTransactionalAudit(db, {
    actorId,
    action: linked ? 'inventory.shipment.link' : 'inventory.shipment.unlink',
    targetId: shipmentId,
    before: { outboundId: linked ? null : outboundId },
    after: { outboundId: linked ? outboundId : null },
  });
}

// 只有本事务刚登记的发货单可以复用审计时已锁定、已核对版本的记录。
type ShipmentToLink =
  | { id: string; created: LockedShipment; outboundVersion: number }
  | { id: string; version: number; actor?: ShipmentActor; outboundVersion?: number };

// 制单时只关联同一事务刚保存的草稿。后补关联须核对已确认单据的版本。
export async function attachShipment(
  db: PoolConnection,
  outboundId: string,
  target: ShipmentToLink,
  actorId: string,
) {
  const [[order]] = await db.execute<Outbound[]>(
    `SELECT x.task_id AS taskId,x.product_id AS productId,x.shipment_id AS shipmentId,h.status,h.version
       FROM outbound_order h JOIN shipment_outbound x ON x.outbound_id=h.id
      WHERE h.id=CAST(? AS UNSIGNED) AND h.source_type='shipment' AND h.item_kind='finished_product' FOR UPDATE`,
    [outboundId],
  );
  if (!order)
    throw new BusinessRuleError('not-found', 'SHIPMENT_OUTBOUND_NOT_FOUND', '找不到发货出库单');
  const { id: shipmentId, outboundVersion } = target;
  const shipment =
    'created' in target
      ? target.created
      : await lockShipment(db, shipmentId, target.version, target.actor);
  if (order.taskId !== shipment.taskId || order.productId !== shipment.productId)
    invalidStockDraft('发货单与出库单的任务和产品须一致');
  const confirmed = outboundVersion !== undefined;
  if (confirmed) requireStockVersion(order.version, outboundVersion);
  if (
    order.status !== (confirmed ? 'completed' : 'pending_picking') ||
    order.shipmentId ||
    (await isLinked(db, shipmentId))
  )
    throw new BusinessRuleError(
      'conflict',
      'SHIPMENT_LINK_CONFLICT',
      '单据状态已变化或已关联，请刷新后核对两张单据',
    );
  const [lines] = await db.execute<OutboundLine[]>(
    `SELECT product_id AS productId,unit_snapshot AS unit,COALESCE(effective_quantity,quantity) AS quantity
      FROM outbound_detail WHERE outbound_id=CAST(? AS UNSIGNED) AND is_removed=0 FOR UPDATE`,
    [outboundId],
  );
  if (
    !lines.length ||
    lines.some((line) => line.productId !== shipment.productId || line.unit !== shipment.unit)
  )
    invalidStockDraft('出库明细的产品和单位须与发货单一致');
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (quantity !== shipment.quantity)
    invalidStockDraft(
      `发货数量 ${shipment.quantity} ${shipment.unit}，出库量 ${quantity} ${shipment.unit}，请核对改正后再关联`,
    );
  await recordLinkChange(db, outboundId, shipmentId, actorId, true);
  if (confirmed)
    await db.execute('UPDATE outbound_order SET version=version+1 WHERE id=CAST(? AS UNSIGNED)', [
      outboundId,
    ]);
}

// 调用方已锁定待确认出库单，取消和解除关联一起提交。
export async function releaseShipment(db: PoolConnection, outboundId: string, actorId: string) {
  const [[row]] = await db.execute<(RowDataPacket & { shipmentId: string | null })[]>(
    'SELECT shipment_id AS shipmentId FROM shipment_outbound WHERE outbound_id=CAST(? AS UNSIGNED) FOR UPDATE',
    [outboundId],
  );
  if (!row) throw new Error('发货出库单缺少任务资料');
  if (row.shipmentId) await recordLinkChange(db, outboundId, row.shipmentId, actorId, false);
}
