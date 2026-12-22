import { inventoryMaxQuantity } from '@mes/contracts/inventory';
import { lockShipmentTask } from '../../../production/public.js';
import type {
  ShipmentOutboundDraftInput,
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import { prepareStockLines } from '../../infrastructure/stock-write-draft.js';
import { invalidStockDraft } from '../../infrastructure/stock-write-shared.js';
import {
  auditStockWrite,
  executeStockWrite,
  insertStockDraft,
} from '../../infrastructure/stock-write.js';
import { attachShipment } from '../../shipments/infrastructure/shipment-link.js';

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
      const lines = await prepareStockLines(
        db,
        'outbound',
        'finished_product',
        input.lines,
        [],
        'shipment',
      );
      if (lines.some((line) => line.productId !== task.productId || line.unit !== task.unit)) {
        invalidStockDraft('所选批次的产品和单位须与生产任务一致');
      }
      if (lines.reduce((total, line) => total + line.quantity, 0) > inventoryMaxQuantity) {
        invalidStockDraft(`发货出库总量不能超过 ${inventoryMaxQuantity}`);
      }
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
        await attachShipment(db, id, shipmentId, shipmentVersion, context.actorId);
      }
      await auditStockWrite(db, 'outbound', 'shipment', 'create', id, context.actorId, null);
      return id;
    },
  );
}
