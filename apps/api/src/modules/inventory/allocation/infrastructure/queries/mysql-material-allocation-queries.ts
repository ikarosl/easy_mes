import type { MaterialAllocationStatus } from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { businessNumberPrefix } from '../../../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../../../common/persistence/mysql-search.js';
import {
  materialAllocationSourcesQuery,
  stockMaterialDemandsQuery,
} from '../../../../production/public.js';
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
import { pageOf } from '../../../infrastructure/queries/stock-page.js';
import {
  type AllocationIssueFacts,
  readAllocationIssueFacts,
} from '../mysql-material-allocation-facts.js';

const outstandingQuantity = 'CASE WHEN d.is_active THEN d.outstanding_quantity ELSE 0 END';
const reservedQuantity = 'COALESCE(r.reserved_quantity, 0)';
const availableToAllocate = `GREATEST((${outstandingQuantity}) - ${reservedQuantity}, 0)`;

const materialJoin = 'JOIN materials m ON m.id = d.material_id';
const batchJoin = 'JOIN item_batch b ON b.id = a.batch_id';

function demandSource({ includeWorkOrder = false, includeReservations = false } = {}) {
  const demands = stockMaterialDemandsQuery({ includeClosed: true, includeWorkOrder });
  const reserved = includeReservations
    ? `LEFT JOIN (SELECT demand_id, SUM(allocated_quantity) AS reserved_quantity
        FROM inventory_material_allocation WHERE status = 'allocated' GROUP BY demand_id) r
        ON r.demand_id = d.demand_id`
    : '';
  return `FROM (${demands}) d ${reserved}`;
}

const demandDetails = demandSource({ includeWorkOrder: true, includeReservations: true });

function demandFilter(query: MaterialAllocationScope, values: string[]) {
  let where = 'WHERE TRUE';
  for (const [column, value] of [
    ['d.task_id', query.taskId],
    ['d.work_order_id', query.workOrderId],
    ['d.demand_id', query.demandId],
    ['d.material_id', query.materialId],
  ]) {
    if (value) {
      where += ` AND ${column} = CAST(? AS UNSIGNED)`;
      values.push(value);
    }
  }
  return where;
}

function allocationDemandFilter(query: MaterialAllocationScope, values: string[]) {
  const where = demandFilter(query, values);
  const openDemand = '(d.is_active AND d.outstanding_quantity > 0)';
  const recordedAllocation =
    'SELECT 1 FROM inventory_material_allocation a WHERE a.demand_id = d.demand_id';
  if (!query.batchId && !query.batchCode) {
    return `${where} AND (${openDemand} OR EXISTS (${recordedAllocation}))`;
  }
  let batchScope = '';
  if (query.batchId) {
    batchScope += ' AND batch_scope.id = CAST(? AS UNSIGNED)';
    values.push(query.batchId);
  }
  batchScope += numberFilter(
    'batch_scope.batch_code',
    businessNumberPrefix.inventory_batch,
    query.batchCode,
    values,
  );
  return `${where} AND EXISTS (SELECT 1 FROM item_batch batch_scope
    WHERE batch_scope.material_id = d.material_id ${batchScope}
      AND (${openDemand} OR EXISTS (${recordedAllocation} AND a.batch_id = batch_scope.id)))`;
}

export async function listMaterialAllocationTasks(
  query: MaterialAllocationTaskSearch,
): Promise<InventoryPage<MaterialAllocationTask>> {
  const values: string[] = [];
  let where = allocationDemandFilter(query, values);
  // 正式需求都在下达后建立，已取消的任务也保留占用的任务号。
  where += numberFilter(
    'd.occupied_task_no',
    businessNumberPrefix.production_batch,
    query.taskNo,
    values,
  );
  where += numberFilter(
    'd.work_order_no',
    businessNumberPrefix.work_order,
    query.workOrderNo,
    values,
  );
  if (query.onlyPending) where += ` AND ${availableToAllocate} > 0`;
  const countSource = demandSource({
    includeWorkOrder: Boolean(query.workOrderNo),
    includeReservations: query.onlyPending,
  });
  const countSql = `SELECT COUNT(DISTINCT d.task_id) AS total ${countSource} ${where}`;
  const sql = `SELECT CAST(d.task_id AS CHAR) AS taskId, d.task_no AS taskNo,
      CAST(d.work_order_id AS CHAR) AS workOrderId, d.work_order_no AS workOrderNo,
      d.product_code AS productCode, d.product_name AS productName,
      COUNT(CASE WHEN ${availableToAllocate} > 0 THEN 1 END) AS pendingDemandCount
    ${demandDetails}
    ${where}
    GROUP BY d.task_id, d.task_no, d.work_order_id, d.work_order_no, d.product_code, d.product_name`;
  const page = await withTransaction((db) =>
    pageOf<MaterialAllocationTask>(db, sql, values, 'd.task_id DESC', query, countSql),
  );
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
    searchText(['d.material_code', 'm.material_name'], query.itemKeyword, values);
  const countSql = `SELECT COUNT(*) AS total ${demandSource()} ${query.itemKeyword ? materialJoin : ''} ${where}`;
  const sql = `SELECT CAST(d.demand_id AS CHAR) AS demandId, d.request_kind AS requestKind, CAST(d.task_id AS CHAR) AS taskId,
      d.task_no AS taskNo, CAST(d.work_order_id AS CHAR) AS workOrderId, d.work_order_no AS workOrderNo,
      CAST(d.material_id AS CHAR) AS materialId, d.material_code AS materialCode,
      m.material_name AS materialName, d.unit, d.version, d.requested_quantity AS requestedQuantity,
      d.issued_quantity AS issuedQuantity, ${outstandingQuantity} AS outstandingQuantity,
      ${reservedQuantity} AS reservedQuantity, ${availableToAllocate} AS availableToAllocateQuantity
    ${demandDetails} ${materialJoin}
    ${where}`;
  const page = await withTransaction((db) =>
    pageOf<MaterialAllocationDemand>(db, sql, values, 'd.demand_id DESC', query, countSql),
  );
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

interface MaterialAllocationRow extends Omit<
  MaterialAllocation,
  'status' | 'issueOrder' | 'issuedQuantity'
> {
  status: MaterialAllocationStatus;
}

function readAllocationRow(
  row: MaterialAllocationRow,
  facts?: AllocationIssueFacts,
): MaterialAllocation {
  let issueOrder: MaterialAllocationIssueOrder | null = null;
  if (
    row.status === 'allocated' &&
    facts &&
    facts.pendingOrderId !== null &&
    facts.pendingOrderNo !== null
  ) {
    issueOrder = {
      id: facts.pendingOrderId,
      orderNo: facts.pendingOrderNo,
      status: 'pending_picking',
    };
  } else if (
    row.status === 'issued' &&
    facts &&
    facts.issuedOrderId !== null &&
    facts.issuedOrderNo !== null
  ) {
    issueOrder = { id: facts.issuedOrderId, orderNo: facts.issuedOrderNo, status: 'completed' };
  }
  return {
    ...row,
    status: issueOrder?.status === 'pending_picking' ? 'pending' : row.status,
    issueOrder,
    issuedQuantity: Number(facts?.issuedQuantity ?? 0),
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
    searchText(['d.material_code', 'm.material_name'], query.itemKeyword, values);
  if (query.batchId) {
    where += ' AND a.batch_id = CAST(? AS UNSIGNED)';
    values.push(query.batchId);
  }
  where += numberFilter(
    'b.batch_code',
    businessNumberPrefix.inventory_batch,
    query.batchCode,
    values,
  );
  if (query.allocationId) {
    where += ' AND a.id = CAST(? AS UNSIGNED)';
    values.push(query.allocationId);
  }
  const source = (details: boolean) => `FROM inventory_material_allocation a
    JOIN (${materialAllocationSourcesQuery({ includeWorkOrder: details })}) d ON d.demand_id = a.demand_id
    ${details || query.batchCode ? batchJoin : ''}
    ${query.itemKeyword ? materialJoin : ''}
    ${where}`;
  const countSql = `SELECT COUNT(*) AS total ${source(false)}`;
  const sql = `SELECT CAST(a.id AS CHAR) AS id, CAST(a.demand_id AS CHAR) AS demandId,
      CAST(d.task_id AS CHAR) AS taskId, CAST(a.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode,
      d.task_no AS taskNo, d.work_order_no AS workOrderNo, d.material_code AS materialCode, d.unit,
      a.allocated_quantity AS allocatedQuantity, a.status,
      a.created_at AS createdAt, a.released_at AS releasedAt, a.version
    ${source(true)}`;
  return withTransaction(async (db) => {
    const page = await pageOf<MaterialAllocationRow>(db, sql, values, 'a.id DESC', query, countSql);
    const facts = await readAllocationIssueFacts(
      db,
      page.items.map((row) => row.id),
    );
    return { ...page, items: page.items.map((row) => readAllocationRow(row, facts.get(row.id))) };
  });
}
