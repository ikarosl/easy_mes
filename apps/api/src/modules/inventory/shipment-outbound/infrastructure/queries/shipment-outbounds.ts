import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { ShipmentOutboundInfo } from '../../../application/stock-queries.js';

export async function readShipmentOutbounds(db: PoolConnection, ids: readonly string[]) {
  const byId = new Map<string, ShipmentOutboundInfo>();
  if (!ids.length) return byId;
  // 只汇总本次查询命中的发货出库单。草稿和确认单的明细数量相同，取消后仍可查原出库量。
  const [rows] = await db.execute<
    (RowDataPacket & ShipmentOutboundInfo & { outboundId: string })[]
  >(
    `SELECT CAST(o.outbound_id AS CHAR) AS outboundId, CAST(o.task_id AS CHAR) AS taskId,
       o.task_no AS taskNo, CAST(o.product_id AS CHAR) AS productId,
       CAST(o.shipment_id AS CHAR) AS shipmentId, s.shipment_no AS shipmentNo,
       CAST(o.linked_by AS CHAR) AS linkedBy, o.linked_at AS linkedAt, d.quantity, d.unit
     FROM shipment_outbound o
     LEFT JOIN finished_product_shipment s ON s.id = o.shipment_id
     JOIN (
       SELECT outbound_id, SUM(quantity) AS quantity, MAX(unit_snapshot) AS unit
       FROM outbound_detail WHERE is_removed = 0
         AND outbound_id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
       GROUP BY outbound_id
     ) d ON d.outbound_id = o.outbound_id`,
    [...ids],
  );
  for (const { outboundId, ...row } of rows) {
    byId.set(outboundId, {
      ...row,
      quantity: Number(row.quantity),
      linkedAt: row.linkedAt && beijingWallDateTimeToISOString(row.linkedAt),
    });
  }
  if (byId.size !== ids.length) throw new Error('发货出库单缺少任务或明细');
  return byId;
}
