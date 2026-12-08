import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { stockMaterialDemandsQuery } from '../../../../production/public.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import type {
  MaterialAllocation,
  MaterialAllocationDemand,
  MaterialAllocationSearch,
} from '../../application/material-allocation.repository.js';
import {
  materialAllocationPendingQuantitySql,
  materialAllocationsQuery,
} from '../mysql-material-allocation-facts.js';

function pageOf<T>(
  sql: string,
  values: string[],
  order: string,
  { page = 1, pageSize = 10 }: MaterialAllocationSearch,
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

function demandFilter(query: MaterialAllocationSearch, values: string[]) {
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
  return where;
}

function keywordFilter(
  query: MaterialAllocationSearch,
  columns: readonly string[],
  values: string[],
) {
  if (!query.keyword) return '';
  const term = '%' + query.keyword.replace(/[!%_]/g, '!$&') + '%';
  values.push(...columns.map(() => term));
  return ' AND (' + columns.map((column) => `${column} LIKE ? ESCAPE '!'`).join(' OR ') + ')';
}

export function listMaterialAllocationDemands(query: MaterialAllocationSearch) {
  const values: string[] = [];
  const where =
    demandFilter(query, values) +
    keywordFilter(
      query,
      ['d.work_order_no', 'd.task_no', 'd.variant_code', 'm.material_name'],
      values,
    );
  const reserved = 'COALESCE(a.reserved_quantity, 0)';
  const sql = `SELECT CAST(d.demand_id AS CHAR) AS demandId, d.request_kind AS requestKind, CAST(d.task_id AS CHAR) AS taskId,
      d.task_no AS taskNo, CAST(d.work_order_id AS CHAR) AS workOrderId, d.work_order_no AS workOrderNo,
      CAST(d.material_variant_id AS CHAR) AS materialVariantId, d.variant_code AS variantCode,
      m.material_name AS materialName, d.unit, d.version, d.requested_quantity AS requestedQuantity,
      d.issued_quantity AS issuedQuantity, d.outstanding_quantity AS outstandingQuantity,
      ${reserved} AS reservedQuantity,
      GREATEST(d.outstanding_quantity - ${reserved}, 0) AS availableToAllocateQuantity
    FROM (${stockMaterialDemandsQuery()}) d
    JOIN material_variants v ON v.id = d.material_variant_id JOIN materials m ON m.id = v.material_id
    LEFT JOIN (SELECT demand_id, SUM(reserved_quantity) AS reserved_quantity
      FROM (${materialAllocationsQuery()}) allocations GROUP BY demand_id) a ON a.demand_id = d.demand_id
    ${where}`;
  return pageOf<MaterialAllocationDemand>(
    sql,
    values,
    'd.task_id DESC, d.demand_id DESC',
    query,
  ).then((page) => ({
    ...page,
    items: page.items.map((row) => ({
      ...row,
      issuedQuantity: Number(row.issuedQuantity),
      outstandingQuantity: Number(row.outstandingQuantity),
      reservedQuantity: Number(row.reservedQuantity),
      availableToAllocateQuantity: Number(row.availableToAllocateQuantity),
    })),
  }));
}

export function listMaterialAllocationRows(query: MaterialAllocationSearch) {
  const values: string[] = [];
  let where =
    demandFilter(query, values) +
    keywordFilter(
      query,
      ['d.work_order_no', 'd.task_no', 'd.variant_code', 'b.batch_code'],
      values,
    );
  if (query.batchId) {
    where += ' AND a.batch_id = CAST(? AS UNSIGNED)';
    values.push(query.batchId);
  }
  const pending = materialAllocationPendingQuantitySql('a');
  const sql = `SELECT CAST(a.id AS CHAR) AS id, CAST(a.demand_id AS CHAR) AS demandId,
      CAST(d.task_id AS CHAR) AS taskId, CAST(a.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode,
      d.task_no AS taskNo, d.work_order_no AS workOrderNo, d.variant_code AS variantCode, d.unit,
      a.allocated_quantity AS allocatedQuantity, a.issued_quantity AS issuedQuantity,
      a.released_quantity AS releasedQuantity, a.reserved_quantity AS reservedQuantity,
      ${pending} AS pendingQuantity, CAST(a.created_by AS CHAR) AS createdBy, a.created_at AS createdAt,
      CAST(a.released_by AS CHAR) AS releasedBy, a.released_at AS releasedAt, a.version
    FROM (${materialAllocationsQuery()}) a JOIN (${stockMaterialDemandsQuery({ includeClosed: true })}) d
      ON d.demand_id = a.demand_id
    JOIN item_batch b ON b.id = a.batch_id
    ${where}`;
  return pageOf<Omit<MaterialAllocation, 'availableToReleaseQuantity'>>(
    sql,
    values,
    'a.id DESC',
    query,
  ).then((page) => ({
    ...page,
    items: page.items.map(
      (row): MaterialAllocation => ({
        ...row,
        issuedQuantity: Number(row.issuedQuantity),
        reservedQuantity: Number(row.reservedQuantity),
        pendingQuantity: Number(row.pendingQuantity),
        availableToReleaseQuantity: Math.max(
          Number(row.reservedQuantity) - Number(row.pendingQuantity),
          0,
        ),
        createdAt: beijingWallDateTimeToISOString(row.createdAt),
        releasedAt: row.releasedAt && beijingWallDateTimeToISOString(row.releasedAt),
      }),
    ),
  }));
}
