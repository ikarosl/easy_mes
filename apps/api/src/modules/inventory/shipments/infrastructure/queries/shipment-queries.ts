import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString as localTime } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { businessNumberPrefix } from '../../../../../common/numbering/mysql-business-number.js';
import { checkShipmentTaskAccess } from '../../../../production/public.js';
import { numberFilter } from '../../../../../common/persistence/mysql-search.js';
import { pageOf } from '../../../infrastructure/queries/stock-page.js';
import type {
  ShipmentActor,
  ShipmentTaskOption,
  ShipmentTaskSearch,
  ShipmentSearch,
  ShipmentOption,
  ShipmentRecord,
  ShipmentOutboundSearch,
  ShipmentOutboundOption,
} from '../../application/shipment.repository.js';

export function listShipmentTasks(query: ShipmentTaskSearch) {
  const values: string[] = [];
  const where =
    ` FROM production_task t WHERE t.released_at IS NOT NULL
    AND t.status <> 'cancelled' AND t.product_id IS NOT NULL` +
    numberFilter('t.occupied_task_no', businessNumberPrefix.production_batch, query.taskNo, values);
  return withTransaction((db) =>
    pageOf<ShipmentTaskOption>(
      db,
      `SELECT t.id AS taskId, t.task_no AS taskNo, t.product_id AS productId, t.product_code AS productCode,
      t.product_name AS productName, t.unit, t.planned_quantity AS plannedQuantity` + where,
      values,
      't.id DESC',
      query,
      'SELECT COUNT(*) AS total' + where,
    ),
  );
}

const shipmentColumns = `s.id, s.shipment_no AS shipmentNo, s.task_id AS taskId,
  s.product_id AS productId, s.unit, s.quantity, s.shipped_at AS shippedAt, s.version`;
const shipmentFrom = ` FROM finished_product_shipment s
  LEFT JOIN shipment_outbound x ON x.shipment_id=s.id`;
function filterShipments(query: ShipmentSearch, values: string[]) {
  let where = ' WHERE s.task_id=CAST(? AS UNSIGNED)';
  if (query.linkStatus === 'linked') where += ' AND x.outbound_id IS NOT NULL';
  if (query.linkStatus === 'unlinked') where += ' AND x.outbound_id IS NULL';
  return (
    where + numberFilter('s.shipment_no', businessNumberPrefix.shipment, query.shipmentNo, values)
  );
}

export function listUnlinkedShipments(query: ShipmentSearch) {
  return withTransaction(async (db) => {
    const values = [query.taskId];
    const from = shipmentFrom + filterShipments({ ...query, linkStatus: 'unlinked' }, values);
    const page = await pageOf<ShipmentOption>(
      db,
      'SELECT ' + shipmentColumns + from,
      values,
      's.id DESC',
      query,
      'SELECT COUNT(*) AS total' + from,
    );
    return {
      ...page,
      items: page.items.map((row) => ({ ...row, shippedAt: localTime(row.shippedAt) })),
    };
  });
}

export function listShipmentOutbounds(query: ShipmentOutboundSearch, actor: ShipmentActor) {
  return withTransaction(async (db) => {
    await checkShipmentTaskAccess(query.taskId, actor);
    const values = [query.taskId];
    const from =
      ` FROM shipment_outbound x JOIN outbound_order h ON h.id=x.outbound_id
      WHERE x.task_id=CAST(? AS UNSIGNED) AND x.shipment_id IS NULL AND h.status='completed'
      AND h.source_type='shipment' AND h.item_kind='finished_product'` +
      numberFilter('h.outbound_no', businessNumberPrefix.outbound_order, query.orderNo, values);
    const page = await pageOf<ShipmentOutboundOption>(
      db,
      `SELECT h.id, h.outbound_no AS orderNo,x.task_id AS taskId,x.product_id AS productId,
        h.version,h.confirmed_at AS confirmedAt,
        (SELECT d.unit_snapshot FROM outbound_detail d WHERE d.outbound_id=h.id AND d.is_removed=0 ORDER BY d.id LIMIT 1) AS unit,
        (SELECT SUM(COALESCE(d.effective_quantity,d.quantity)) FROM outbound_detail d WHERE d.outbound_id=h.id AND d.is_removed=0) AS quantity` +
        from,
      values,
      'h.id DESC',
      query,
      'SELECT COUNT(*) AS total' + from,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        quantity: Number(row.quantity),
        confirmedAt: localTime(row.confirmedAt),
      })),
    };
  });
}

export function listShipments(query: ShipmentSearch, actor: ShipmentActor) {
  return withTransaction(async (db) => {
    await checkShipmentTaskAccess(query.taskId, actor);
    const values = [query.taskId];
    const where = filterShipments(query, values);
    const from = shipmentFrom + ' LEFT JOIN outbound_order h ON h.id=x.outbound_id';
    const page = await pageOf<ShipmentRecord>(
      db,
      `SELECT ${shipmentColumns},s.task_no AS taskNo,s.product_code AS productCode,s.product_name AS productName,
        s.carrier,s.tracking_no AS trackingNo,s.remark,s.created_at AS createdAt,s.created_by AS createdBy,
        s.updated_at AS updatedAt,x.outbound_id AS outboundId,h.outbound_no AS outboundNo,h.status AS outboundStatus,
        x.linked_at AS linkedAt,x.linked_by AS linkedBy` +
        from +
        where,
      values,
      's.id DESC',
      query,
      'SELECT COUNT(*) AS total' + shipmentFrom + where,
    );
    const [[totals]] = await db.execute<(RowDataPacket & { shipped: string; linked: string })[]>(
      `SELECT COALESCE(SUM(s.quantity),0) AS shipped,
              COALESCE(SUM(IF(h.status='completed',s.quantity,0)),0) AS linked
         ${from}
         JOIN production_task t ON t.id=s.task_id AND t.product_id=s.product_id AND t.unit=s.unit
        WHERE s.task_id=CAST(? AS UNSIGNED)`,
      [query.taskId],
    );
    return {
      ...page,
      shippedQuantity: String(totals.shipped),
      linkedQuantity: String(totals.linked),
      items: page.items.map((row) => ({
        ...row,
        shippedAt: localTime(row.shippedAt),
        createdAt: localTime(row.createdAt),
        updatedAt: localTime(row.updatedAt),
        linkedAt: row.linkedAt && localTime(row.linkedAt),
      })),
    };
  });
}
