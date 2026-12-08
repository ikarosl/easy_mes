import type { MaterialAllocationStatus } from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { stockMaterialDemandsQuery } from '../../../../production/public.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import type {
  MaterialAllocation,
  MaterialAllocationDemand,
  MaterialAllocationDemandSearch,
  MaterialAllocationIssueOrder,
  MaterialAllocationScope,
  MaterialAllocationSearch,
  MaterialAllocationTask,
  MaterialAllocationTaskSearch,
} from '../../application/material-allocation.repository.js';
import { materialAllocationsQuery } from '../mysql-material-allocation-facts.js';

const outstandingQuantity = 'CASE WHEN d.is_active THEN d.outstanding_quantity ELSE 0 END';
const reservedQuantity = 'COALESCE(r.reserved_quantity, 0)';
const availableToAllocate = `GREATEST((${outstandingQuantity}) - ${reservedQuantity}, 0)`;

function demandsWithReservations() {
  return `FROM (${stockMaterialDemandsQuery({ includeClosed: true })}) d
    LEFT JOIN (SELECT demand_id, SUM(reserved_quantity) AS reserved_quantity
      FROM (${materialAllocationsQuery()}) allocations GROUP BY demand_id) r ON r.demand_id = d.demand_id`;
}

function pageOf<T>(
  sql: string,
  values: string[],
  order: string,
  { page = 1, pageSize = 10 }: MaterialAllocationScope,
): Promise<InventoryPage<T>> {
  return withTransaction(async (db) => {
    const [[count]] = await db.query<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total FROM (${sql}) matches`,
      values,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { page, pageSize, total, items: [] };
    const [items] = await db.query<(RowDataPacket & T)[]>(
      `${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    return { page, pageSize, total, items };
  });
}

function demandFilter(query: MaterialAllocationScope, values: string[]) {
  let where = 'WHERE TRUE';
  for (const [column, value] of [
    ['d.task_id', query.taskId],
    ['d.work_order_id', query.workOrderId],
    ['d.demand_id', query.demandId],
    ['d.material_variant_id', query.materialVariantId],
  ]) {
    if (value) {
      where += ` AND ${column} = CAST(? AS UNSIGNED)`;
      values.push(value);
    }
  }
  if (query.variantCode) {
    where += ' AND d.variant_code = ?';
    values.push(query.variantCode);
  }
  return where;
}

function allocationDemandFilter(query: MaterialAllocationScope, values: string[]) {
  const where = demandFilter(query, values);
  const openDemand = '(d.is_active AND d.outstanding_quantity > 0)';
  const recordedAllocation =
    'SELECT 1 FROM inventory_material_allocation a WHERE a.demand_id = d.demand_id';
  const batchConditions = [];
  if (query.batchId) {
    batchConditions.push('batch_scope.id = CAST(? AS UNSIGNED)');
    values.push(query.batchId);
  }
  if (query.batchCode) {
    batchConditions.push('batch_scope.batch_code = ?');
    values.push(query.batchCode);
  }
  if (!batchConditions.length) {
    return `${where} AND (${openDemand} OR EXISTS (${recordedAllocation}))`;
  }
  return `${where} AND EXISTS (SELECT 1 FROM item_batch batch_scope
    WHERE ${batchConditions.join(' AND ')} AND batch_scope.material_variant_id = d.material_variant_id
      AND (${openDemand} OR EXISTS (${recordedAllocation} AND a.batch_id = batch_scope.id)))`;
}

function keywordFilter(keyword: string | undefined, columns: readonly string[], values: string[]) {
  if (!keyword) return '';
  const term = '%' + keyword.replace(/[!%_]/g, '!$&') + '%';
  values.push(...columns.map(() => term));
  return ' AND (' + columns.map((column) => `${column} LIKE ? ESCAPE '!'`).join(' OR ') + ')';
}

export async function listMaterialAllocationTasks(
  query: MaterialAllocationTaskSearch,
): Promise<InventoryPage<MaterialAllocationTask>> {
  const values: string[] = [];
  const where =
    allocationDemandFilter(query, values) +
    keywordFilter(query.keyword, ['d.task_no', 'd.work_order_no'], values);
  const having = query.onlyPending ? 'HAVING pendingDemandCount > 0' : '';
  const sql = `SELECT CAST(d.task_id AS CHAR) AS taskId, d.task_no AS taskNo,
      CAST(d.work_order_id AS CHAR) AS workOrderId, d.work_order_no AS workOrderNo,
      d.product_code AS productCode, d.product_name AS productName,
      COUNT(CASE WHEN ${availableToAllocate} > 0 THEN 1 END) AS pendingDemandCount
    ${demandsWithReservations()}
    ${where}
    GROUP BY d.task_id, d.task_no, d.work_order_id, d.work_order_no, d.product_code, d.product_name
    ${having}`;
  const page = await pageOf<MaterialAllocationTask>(sql, values, 'd.task_id DESC', query);
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      pendingDemandCount: Number(row.pendingDemandCount),
    })),
  };
}

export async function listMaterialAllocationDemands(
  query: MaterialAllocationDemandSearch,
): Promise<InventoryPage<MaterialAllocationDemand>> {
  const values: string[] = [];
  const where =
    allocationDemandFilter(query, values) +
    keywordFilter(
      query.keyword,
      ['d.work_order_no', 'd.task_no', 'd.variant_code', 'm.material_name'],
      values,
    );
  const sql = `SELECT CAST(d.demand_id AS CHAR) AS demandId, d.request_kind AS requestKind, CAST(d.task_id AS CHAR) AS taskId,
      d.task_no AS taskNo, CAST(d.work_order_id AS CHAR) AS workOrderId, d.work_order_no AS workOrderNo,
      CAST(d.material_variant_id AS CHAR) AS materialVariantId, d.variant_code AS variantCode,
      m.material_name AS materialName, d.unit, d.version, d.requested_quantity AS requestedQuantity,
      d.issued_quantity AS issuedQuantity, ${outstandingQuantity} AS outstandingQuantity,
      ${reservedQuantity} AS reservedQuantity, ${availableToAllocate} AS availableToAllocateQuantity
    ${demandsWithReservations()}
    JOIN material_variants v ON v.id = d.material_variant_id JOIN materials m ON m.id = v.material_id
    ${where}`;
  const page = await pageOf<MaterialAllocationDemand>(sql, values, 'd.demand_id DESC', query);
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      issuedQuantity: Number(row.issuedQuantity),
      outstandingQuantity: Number(row.outstandingQuantity),
      reservedQuantity: Number(row.reservedQuantity),
      availableToAllocateQuantity: Number(row.availableToAllocateQuantity),
    })),
  };
}

interface MaterialAllocationRow extends Omit<MaterialAllocation, 'status' | 'issueOrder'> {
  status: MaterialAllocationStatus;
  pendingOrderId: string | null;
  pendingOrderNo: string | null;
  issuedOrderId: string | null;
  issuedOrderNo: string | null;
}

function readAllocationRow(row: MaterialAllocationRow): MaterialAllocation {
  const { pendingOrderId, pendingOrderNo, issuedOrderId, issuedOrderNo, ...allocation } = row;
  let issueOrder: MaterialAllocationIssueOrder | null = null;
  if (row.status === 'allocated' && pendingOrderId !== null && pendingOrderNo !== null) {
    issueOrder = { id: pendingOrderId, orderNo: pendingOrderNo, status: 'pending_picking' };
  } else if (row.status === 'issued' && issuedOrderId !== null && issuedOrderNo !== null) {
    issueOrder = { id: issuedOrderId, orderNo: issuedOrderNo, status: 'completed' };
  }
  return {
    ...allocation,
    status: issueOrder?.status === 'pending_picking' ? 'pending' : row.status,
    issueOrder,
    issuedQuantity: Number(row.issuedQuantity),
    createdAt: beijingWallDateTimeToISOString(row.createdAt),
    releasedAt: row.releasedAt && beijingWallDateTimeToISOString(row.releasedAt),
  };
}

export async function listMaterialAllocationRows(
  query: MaterialAllocationSearch,
): Promise<InventoryPage<MaterialAllocation>> {
  const values: string[] = [];
  let where =
    demandFilter(query, values) +
    keywordFilter(
      query.keyword,
      [
        'd.work_order_no',
        'd.task_no',
        'd.variant_code',
        'b.batch_code',
        'a.pending_order_no',
        'a.issued_order_no',
      ],
      values,
    );
  if (query.batchId) {
    where += ' AND a.batch_id = CAST(? AS UNSIGNED)';
    values.push(query.batchId);
  }
  if (query.batchCode) {
    where += ' AND b.batch_code = ?';
    values.push(query.batchCode);
  }
  if (query.allocationId) {
    where += ' AND a.id = CAST(? AS UNSIGNED)';
    values.push(query.allocationId);
  }
  const sql = `SELECT CAST(a.id AS CHAR) AS id, CAST(a.demand_id AS CHAR) AS demandId,
      CAST(d.task_id AS CHAR) AS taskId, CAST(a.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode,
      d.task_no AS taskNo, d.work_order_no AS workOrderNo, d.variant_code AS variantCode, d.unit,
      a.allocated_quantity AS allocatedQuantity, a.issued_quantity AS issuedQuantity, a.status,
      CAST(a.pending_order_id AS CHAR) AS pendingOrderId, a.pending_order_no AS pendingOrderNo,
      CAST(a.issued_order_id AS CHAR) AS issuedOrderId, a.issued_order_no AS issuedOrderNo,
      a.created_at AS createdAt, a.released_at AS releasedAt, a.version
    FROM (${materialAllocationsQuery()}) a JOIN (${stockMaterialDemandsQuery({ includeClosed: true })}) d
      ON d.demand_id = a.demand_id
    JOIN item_batch b ON b.id = a.batch_id
    ${where}`;
  const page = await pageOf<MaterialAllocationRow>(sql, values, 'a.id DESC', query);
  return { ...page, items: page.items.map(readAllocationRow) };
}
