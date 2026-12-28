import { inventoryMaxQuantity } from '@mes/contracts/inventory';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { lockShipmentTask } from '../../../production/public.js';
import type {
  ShipmentOutboundDraftInput,
  ShipmentOutboundUpdateInput,
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import { prepareStockLines, saveStockLines } from '../../infrastructure/stock-write-draft.js';
import {
  invalidStockDraft,
  lockStockDraft,
  requireStockVersion,
  type StockLineRow,
} from '../../infrastructure/stock-write-shared.js';
import {
  auditStockWrite,
  executeStockWrite,
  insertStockDraft,
} from '../../infrastructure/stock-write.js';
import { attachShipment } from '../../shipments/infrastructure/shipment-link.js';
import { requireShipmentAvailability } from './shipment-availability.js';

async function prepareShipmentLines(
  db: PoolConnection,
  input: ShipmentOutboundUpdateInput['lines'],
  product: { productId: string; unit: string },
  previous: StockLineRow[] = [],
  linkedQuantity?: number,
) {
  const lines = await prepareStockLines(
    db,
    'outbound',
    'finished_product',
    input,
    previous,
    'shipment',
  );
  if (lines.some((line) => line.productId !== product.productId || line.unit !== product.unit)) {
    invalidStockDraft('所选批次的产品和单位须与生产任务一致');
  }
  const quantity = lines.reduce((total, line) => total + line.quantity, 0);
  if (quantity > inventoryMaxQuantity) {
    invalidStockDraft(`发货出库总量不能超过 ${inventoryMaxQuantity}`);
  }
  if (linkedQuantity !== undefined && quantity !== linkedQuantity) {
    invalidStockDraft(
      `已关联发货单的发货数量为 ${linkedQuantity} ${product.unit}，本单合计出库量为 ${quantity} ${product.unit}，请核对并调整数量`,
    );
  }
  await requireShipmentAvailability(db, lines, 'save');
  return lines;
}

export function createShipmentOutbound(
  input: ShipmentOutboundDraftInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  const { shipmentId, shipmentVersion } = input;
  if ((shipmentId === undefined) !== (shipmentVersion === undefined)) {
    invalidStockDraft('关联发货单时请同时提供发货单 ID 和版本');
  }
  return executeStockWrite(
    'inventory.shipment_outbound.create.v1',
    input,
    context,
    null,
    async (db) => {
      const task = await lockShipmentTask(input.taskId);
      const lines = await prepareShipmentLines(db, input.lines, task);
      const id = await insertStockDraft(
        db,
        'outbound',
        'finished_product',
        'shipment',
        null,
        null,
        context.actorId,
        lines,
      );
      await db.execute(
        `INSERT INTO shipment_outbound (outbound_id, task_id, task_no, product_id)
       VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, CAST(? AS UNSIGNED))`,
        [id, task.taskId, task.taskNo, task.productId],
      );
      if (shipmentId !== undefined && shipmentVersion !== undefined) {
        await attachShipment(db, id, { id: shipmentId, version: shipmentVersion }, context.actorId);
      }
      await auditStockWrite(db, 'outbound', 'shipment', 'create', id, context.actorId, null);
      return id;
    },
  );
}

export function updateShipmentOutbound(
  id: string,
  input: ShipmentOutboundUpdateInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.shipment_outbound.update.v1',
    input,
    context,
    id,
    async (db) => {
      const before = await lockStockDraft(db, 'outbound', id, input.version, 'shipment');
      const shipment = before.order.shipmentOutbound;
      if (!shipment) throw new Error('发货出库单缺少任务资料');
      // 建立关联时已核对整单数量，关联期间发货单也不能改量。
      const lines = await prepareShipmentLines(
        db,
        input.lines,
        shipment,
        before.lines,
        shipment.shipmentId ? shipment.quantity : undefined,
      );
      await saveStockLines(db, 'outbound', id, before.lines, lines);
      const [saved] = await db.execute<ResultSetHeader>(
        `UPDATE outbound_order SET version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [id, input.version],
      );
      requireStockVersion(saved.affectedRows, 1);
      await auditStockWrite(db, 'outbound', 'shipment', 'update', id, context.actorId, before);
      return id;
    },
  );
}
