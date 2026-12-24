import { withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { requestFingerprint } from '../../../../common/idempotency/canonical-request-fingerprint.js';
import { businessNumberPrefix } from '../../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../../common/persistence/mysql-search.js';
import {
  readAvailableMaterialQuantities,
  readPurchaseInboundQuantities,
} from '../../../inventory/public.js';
import { stockMaterialDemandsQuery } from '../../../production/public.js';
import type {
  PurchaseDemandQuery,
  PurchaseDemandTaskQuery,
} from '../../application/ports/purchase-order.repository.js';
import type {
  DemandSource,
  PurchaseDemand,
  PurchaseDemandTask,
} from '../../domain/purchase-demand.js';

const fromOutstanding = `FROM (${stockMaterialDemandsQuery({ includeWorkOrder: false })}) d`;
const fromDemand = `${fromOutstanding}
 JOIN materials m ON m.id = d.material_id
 JOIN item_categories c ON c.id = m.category_id
 WHERE d.task_id = CAST(? AS UNSIGNED)`;

export function listPurchaseDemandTasks({
  taskNo,
  productModel,
  page,
  pageSize,
}: PurchaseDemandTaskQuery) {
  const params: string[] = [];
  let filter = ' WHERE 1 = 1';
  // 只列已下达待开工、执行中的任务，占用的任务号与当前任务号一致。
  filter += numberFilter(
    'd.occupied_task_no',
    businessNumberPrefix.production_batch,
    taskNo,
    params,
  );
  filter += searchText(['d.product_model'], productModel, params);
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT d.task_id) AS total ${fromOutstanding}${filter}`,
      params,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.execute<(RowDataPacket & PurchaseDemandTask)[]>(
      `SELECT CAST(d.task_id AS CHAR) AS taskId, d.task_no AS taskNo,
              d.product_model AS productModel, d.product_code AS productCode, d.product_name AS productName
       ${fromOutstanding}${filter}
       GROUP BY d.task_id, d.task_no, d.product_model, d.product_code, d.product_name
       ORDER BY d.task_id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}

export function listPurchaseDemands({
  taskId,
  keyword,
  page,
  pageSize,
  materialIds,
}: PurchaseDemandQuery) {
  return withTransaction(async (db) => {
    const params = [taskId];
    const ids = materialIds?.split(',');
    let from = fromDemand;
    if (ids) {
      from += ` AND m.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(',')})`;
      params.push(...ids);
    } else {
      from += searchText(['m.material_code', 'm.material_name'], keyword, params);
    }
    const [[count]] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT m.id) AS total ${from}`,
      params,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [rows] = await db.execute<(RowDataPacket & { code: string })[]>(
      `SELECT DISTINCT m.material_code AS code ${from} ORDER BY code LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const items = await readPurchaseDemands(
      db,
      taskId,
      rows.map((r) => r.code),
    );
    return { items, total, page, pageSize };
  });
}

type DemandRow = RowDataPacket &
  DemandSource & {
    materialId: string;
    materialCode: string;
    materialName: string;
    unit: string;
    enabled: number;
  };

export async function readPurchaseDemands(
  db: PoolConnection,
  taskId: string,
  codes: string[],
): Promise<PurchaseDemand[]> {
  if (!codes.length) return [];
  const [rows] = await db.query<DemandRow[]>(
    `SELECT CAST(m.id AS CHAR) AS materialId,m.material_code AS materialCode,m.material_name AS materialName,m.unit,
 CAST(d.demand_id AS CHAR) AS demandId,d.task_no AS taskNo,
 CAST(d.outstanding_quantity AS CHAR) AS outstandingQuantity,
 (m.status=1 AND c.status=1 AND c.item_kind='material') AS enabled
 ${fromDemand} AND m.material_code IN (?) ORDER BY m.material_code,d.demand_id`,
    [taskId, codes],
  );
  const groups = new Map<string, DemandRow[]>();
  for (const row of rows) {
    const group = groups.get(row.materialCode) ?? [];
    group.push(row);
    groups.set(row.materialCode, group);
  }
  const ids = [...new Set(rows.map((row) => row.materialId))];
  if (!ids.length) return [];
  const available = await readAvailableMaterialQuantities(ids);
  const [ordered] = await db.query<
    (RowDataPacket & { id: string; materialId: string; status: string; quantity: number })[]
  >(
    `SELECT CAST(l.id AS CHAR) AS id,CAST(l.material_id AS CHAR) AS materialId,l.status,l.planned_quantity AS quantity
 FROM procurement_order_line l JOIN procurement_order o ON l.purchase_order_id=o.id
 WHERE o.task_id = CAST(? AS UNSIGNED) AND l.material_id IN (?)
 AND ((o.status='ordered' AND l.status='open') OR (o.status='draft' AND l.status='draft'))`,
    [taskId, ids],
  );
  const inbound = await readPurchaseInboundQuantities(
    db,
    ordered.filter((l) => l.status === 'open').map((l) => l.id),
  );
  const drafts = new Map<string, bigint>();
  const pending = new Map<string, bigint>();
  for (const line of ordered) {
    const totals = line.status === 'draft' ? drafts : pending;
    const qty = BigInt(line.quantity) - BigInt(inbound.get(line.id) ?? 0);
    if (qty > 0n) totals.set(line.materialId, (totals.get(line.materialId) ?? 0n) + qty);
  }
  return [...groups.values()].map((group) => {
    const { materialId, materialCode, materialName, unit, enabled } = group[0];
    const sources = group.map(({ demandId, taskNo, outstandingQuantity }) => ({
      demandId,
      taskNo,
      outstandingQuantity,
    }));
    const outstanding = sources.reduce((sum, s) => sum + BigInt(s.outstandingQuantity), 0n);
    const blockedReason = !Number(enabled) ? '物料或分类已停用' : null;
    const stock = BigInt(available.get(materialId) ?? 0);
    const draft = drafts.get(materialId) ?? 0n;
    const open = pending.get(materialId) ?? 0n;
    const shortage = outstanding - stock - draft - open;
    const item = {
      materialId,
      materialCode,
      materialName,
      unit,
      sources,
      blockedReason,
      outstandingQuantity: String(outstanding),
      availableQuantity: String(stock),
      pendingQuantity: String(open),
      draftQuantity: String(draft),
      suggestedQuantity: !blockedReason && shortage > 0n ? String(shortage) : '0',
    };
    return { ...item, fingerprint: requestFingerprint({ taskId, ...item }) };
  });
}

export async function readOriginalDemandSources(db: PoolConnection, orderId: string) {
  const [rows] = await db.execute<(RowDataPacket & DemandSource & { materialId: string })[]>(
    `SELECT CAST(d.material_id AS CHAR) AS materialId, CAST(d.demand_id AS CHAR) AS demandId,
       o.task_no_snapshot AS taskNo, CAST(d.outstanding_quantity AS CHAR) AS outstandingQuantity
     FROM procurement_order_demand d JOIN procurement_order o ON o.id=d.purchase_order_id
     WHERE d.purchase_order_id = CAST(? AS UNSIGNED)
     ORDER BY d.material_id, d.demand_id`,
    [orderId],
  );
  const result = new Map<string, DemandSource[]>();
  for (const { materialId, demandId, taskNo, outstandingQuantity } of rows) {
    const list = result.get(materialId) ?? [];
    list.push({ demandId, taskNo, outstandingQuantity });
    result.set(materialId, list);
  }
  return result;
}
