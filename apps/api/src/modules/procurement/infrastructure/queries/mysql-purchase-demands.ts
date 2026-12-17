import { withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { requestFingerprint } from '../../../../common/idempotency/canonical-request-fingerprint.js';
import {
  readAvailableMaterialVariantQuantities,
  readPurchaseInboundQuantities,
} from '../../../inventory/public.js';
import { stockMaterialDemandsQuery } from '../../../production/public.js';
import type { PurchasePageQuery } from '../../application/ports/purchase-order.repository.js';
import type { CurrentDemand, DemandSource, PurchaseDemand } from '../../domain/purchase-demand.js';

const fromDemand = `FROM (${stockMaterialDemandsQuery()}) d
 JOIN material_variants v ON v.id = d.material_variant_id
 JOIN materials m ON m.id = v.material_id
 JOIN item_categories c ON c.id = m.category_id`;

export function listPurchaseDemands({
  keyword,
  page,
  pageSize,
  materialIds,
}: PurchasePageQuery & { materialIds?: string }) {
  return withTransaction(async (db) => {
    const pattern = '%' + (keyword ?? '').replace(/[!%_]/g, '!$&') + '%';
    const ids = materialIds?.split(',');
    const from = ids
      ? `${fromDemand} WHERE m.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(',')})`
      : `${fromDemand} WHERE m.material_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!' OR d.task_no LIKE ? ESCAPE '!'`;
    const params = ids ?? [pattern, pattern, pattern];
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
    const current = await readPurchaseDemands(
      db,
      rows.map((r) => r.code),
    );
    const items: PurchaseDemand[] = current.map(({ materialVariantId: _, ...item }) => item);
    return { items, total, page, pageSize };
  });
}

type DemandRow = RowDataPacket &
  DemandSource & {
    materialId: string;
    materialCode: string;
    materialName: string;
    materialVariantId: string;
    unit: string;
    enabled: number;
  };

export async function readPurchaseDemands(
  db: PoolConnection,
  codes: string[],
): Promise<CurrentDemand[]> {
  if (!codes.length) return [];
  const [rows] = await db.query<DemandRow[]>(
    `SELECT CAST(m.id AS CHAR) AS materialId,m.material_code AS materialCode,m.material_name AS materialName,m.unit,
 CAST(v.id AS CHAR) AS materialVariantId, CAST(d.demand_id AS CHAR) AS demandId,d.task_no AS taskNo,
 CAST(d.outstanding_quantity AS CHAR) AS outstandingQuantity,
 (m.status=1 AND c.status=1 AND c.item_kind='material') AS enabled
 ${fromDemand} WHERE m.material_code IN (?) ORDER BY m.material_code,d.demand_id`,
    [codes],
  );
  const groups = new Map<string, DemandRow[]>();
  for (const row of rows) {
    const group = groups.get(row.materialCode) ?? [];
    group.push(row);
    groups.set(row.materialCode, group);
  }
  const ids = [...new Set(rows.map((row) => row.materialVariantId))];
  if (!ids.length) return [];
  const available = await readAvailableMaterialVariantQuantities(ids);
  const [ordered] = await db.query<
    (RowDataPacket & { id: string; materialVariantId: string; status: string; quantity: number })[]
  >(
    `SELECT CAST(l.id AS CHAR) AS id,CAST(l.material_variant_id AS CHAR) AS materialVariantId,l.status,l.planned_quantity AS quantity
 FROM procurement_order_line l JOIN procurement_order o ON l.purchase_order_id=o.id
 WHERE l.material_variant_id IN (?) AND ((o.status='ordered' AND l.status='open') OR (o.status='draft' AND l.status='draft'))`,
    [ids],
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
    if (qty > 0n)
      totals.set(line.materialVariantId, (totals.get(line.materialVariantId) ?? 0n) + qty);
  }
  return [...groups.values()].map((group) => {
    const { materialId, materialCode, materialName, unit, materialVariantId, enabled } = group[0];
    const sources = group.map(({ demandId, taskNo, outstandingQuantity }) => ({
      demandId,
      taskNo,
      outstandingQuantity,
    }));
    const outstanding = sources.reduce((sum, s) => sum + BigInt(s.outstandingQuantity), 0n);
    const blockedReason = !Number(enabled)
      ? '物料或分类已停用'
      : group.some((r) => r.materialVariantId !== materialVariantId)
        ? '同一编码的需求对应多份物料资料，请先核对任务用料。'
        : null;
    const stock = BigInt(available.get(materialVariantId) ?? 0);
    const draft = drafts.get(materialVariantId) ?? 0n;
    const open = pending.get(materialVariantId) ?? 0n;
    const shortage = outstanding - stock - draft - open;
    const item = {
      materialId,
      materialCode,
      materialName,
      materialVariantId,
      unit,
      sources,
      blockedReason,
      outstandingQuantity: String(outstanding),
      availableQuantity: String(stock),
      pendingQuantity: String(open),
      draftQuantity: String(draft),
      suggestedQuantity: !blockedReason && shortage > 0n ? String(shortage) : '0',
    };
    return { ...item, fingerprint: requestFingerprint(item) };
  });
}

export async function readOriginalDemandSources(db: PoolConnection, orderId: string) {
  const [rows] = await db.execute<(RowDataPacket & DemandSource & { materialVariantId: string })[]>(
    `SELECT s.materialVariantId,s.demandId,s.taskNo,s.outstandingQuantity FROM operation_log a
 JOIN JSON_TABLE(a.after_data, '$.demandSources[*]' COLUMNS (
 materialVariantId VARCHAR(20) PATH '$.materialVariantId',
 NESTED PATH '$.sources[*]' COLUMNS (
 demandId VARCHAR(20) PATH '$.demandId',taskNo VARCHAR(255) PATH '$.taskNo',
 outstandingQuantity VARCHAR(30) PATH '$.outstandingQuantity'))) s
 WHERE a.action='purchase-order.create' AND a.target_id=CAST(? AS UNSIGNED) AND s.demandId IS NOT NULL`,
    [orderId],
  );
  const result = new Map<string, DemandSource[]>();
  for (const { materialVariantId, demandId, taskNo, outstandingQuantity } of rows) {
    const list = result.get(materialVariantId) ?? [];
    list.push({ demandId, taskNo, outstandingQuantity });
    result.set(materialVariantId, list);
  }
  return result;
}
