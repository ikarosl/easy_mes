import { withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { stockMaterialDemandsQuery } from '../../../../production/public.js';
import {
  materialAllocationPendingQuantitySql,
  materialAllocationsQuery,
} from '../../../allocation/infrastructure/mysql-material-allocation-facts.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import { sortedStockIds } from '../../../infrastructure/stock-write-shared.js';
import type {
  ProductionIssueCandidate,
  ProductionReturnCandidate,
  ProductionStockCandidateSearch,
  ProductionStockSearch,
  ProductionStockTaskOption,
} from '../../application/production-stock.repository.js';

const idParameter = 'CAST(? AS UNSIGNED)';

function searchText(columns: readonly string[], keyword: string | undefined, values: string[]) {
  if (!keyword) return '';
  const search = '%' + keyword.replace(/[!%_]/g, '!$&') + '%';
  values.push(...columns.map(() => search));
  return ' AND (' + columns.map((column) => column + " LIKE ? ESCAPE '!'").join(' OR ') + ')';
}

function pageOf<T>(
  sql: string,
  values: string[],
  orderBy: string,
  { page = 1, pageSize = 10 }: ProductionStockSearch,
): Promise<InventoryPage<T>> {
  return withTransaction(async (db) => {
    const [[count]] = await db.query<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total FROM (${sql}) matching_rows`,
      values,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.query<(RowDataPacket & T)[]>(
      `${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}

function issueSourcesSql(filter = '') {
  const pending = materialAllocationPendingQuantitySql('a');
  return `SELECT a.id AS allocation_id, a.demand_id, demand.task_id,
           b.id AS batch_id, b.batch_code, demand.material_variant_id,
           b.item_code_snapshot AS code, m.material_name AS name, b.unit_snapshot AS unit,
           LEAST(a.reserved_quantity - (${pending}),
                 demand.outstanding_quantity, COALESCE(balance.current_quantity, 0)) AS available_quantity
      FROM (${materialAllocationsQuery()}) a
      JOIN (${stockMaterialDemandsQuery()}) demand ON demand.demand_id = a.demand_id
      JOIN item_batch b ON b.id = a.batch_id AND b.material_variant_id = demand.material_variant_id
      JOIN material_variants variant ON variant.id = demand.material_variant_id AND variant.status = 1
      JOIN materials m ON m.id = variant.material_id AND m.status = 1
      JOIN item_categories category ON category.id = m.category_id AND category.status = 1 AND category.item_kind = 'material'
      LEFT JOIN inventory_batch_balance balance ON balance.batch_id = b.id AND balance.stock_status = 'available'
      WHERE b.batch_status = 'available'${filter}`;
}

const originalIssueFrom = `FROM outbound_detail issue_line
    JOIN outbound_order issue_order ON issue_order.id = issue_line.outbound_id
    JOIN item_batch b ON b.id = issue_line.batch_id AND b.material_variant_id = issue_line.material_variant_id
    WHERE issue_order.source_type = 'production_issue' AND issue_order.status = 'completed'
      AND issue_line.is_removed = 0
      AND issue_line.material_allocation_id IS NOT NULL AND issue_line.production_task_id IS NOT NULL`;
const returnFrom = `FROM inbound_detail return_line
    JOIN inbound_order return_order ON return_order.id = return_line.inbound_id
    WHERE return_line.is_removed = 0 AND return_order.source_type = 'production_return'`;

function returnSourcesSql(filter = '') {
  const returned = `COALESCE((SELECT SUM(return_line.effective_quantity) ${returnFrom}
    AND return_order.status = 'completed' AND return_line.original_issue_detail_id = issue_line.id), 0)`;
  const pending = `COALESCE((SELECT SUM(return_line.quantity)
    ${returnFrom} AND return_order.status = 'pending' AND return_line.original_issue_detail_id = issue_line.id), 0)`;
  return `SELECT issue_line.id AS original_issue_detail_id, issue_line.outbound_id AS original_issue_order_id,
           issue_order.outbound_no AS original_issue_order_no, issue_line.line_no AS original_issue_line_no,
           issue_line.production_task_id AS task_id, issue_line.batch_id, b.batch_code,
           issue_line.material_variant_id, issue_line.item_code_snapshot AS code,
           issue_line.item_name_snapshot AS name, issue_line.unit_snapshot AS unit,
           CAST(issue_line.effective_quantity AS SIGNED) AS issued_quantity,
           ${returned} AS returned_quantity, ${pending} AS pending_return_quantity
      ${originalIssueFrom}${filter}`;
}

const returnAvailable = 'issued_quantity - returned_quantity - pending_return_quantity';
const candidateColumns = `CAST(batch_id AS CHAR) AS batchId, batch_code AS batchCode,
    CAST(material_variant_id AS CHAR) AS materialVariantId, code, name, unit`;
const returnCandidateColumns = `CAST(original_issue_detail_id AS CHAR) AS originalIssueDetailId,
    CAST(original_issue_order_id AS CHAR) AS originalIssueOrderId, original_issue_order_no AS originalIssueOrderNo,
    original_issue_line_no AS originalIssueLineNo, ${candidateColumns},
    CAST(issued_quantity AS CHAR) AS issuedQuantity, CAST(returned_quantity AS CHAR) AS returnedQuantity,
    CAST(pending_return_quantity AS CHAR) AS pendingReturnQuantity,
    CAST(${returnAvailable} AS CHAR) AS availableQuantity`;

function listTaskOptions(query: ProductionStockSearch, eligibleTasks: string) {
  const values: string[] = [];
  const search = searchText(
    ['t.task_no', 'w.work_order_no', 't.product_code', 't.product_name'],
    query.keyword,
    values,
  );
  const sql = `SELECT CAST(t.id AS CHAR) AS taskId, t.task_no AS taskNo,
      CAST(t.work_order_id AS CHAR) AS workOrderId, w.work_order_no AS workOrderNo,
      CAST(t.product_id AS CHAR) AS productId, t.product_code AS productCode, t.product_name AS productName
    FROM production_task t LEFT JOIN production_work_order w ON w.id = t.work_order_id
    WHERE t.id IN (${eligibleTasks})${search}`;
  return pageOf<ProductionStockTaskOption>(sql, values, 'CAST(taskId AS UNSIGNED) DESC', query);
}

export function listIssueTaskOptions(query: ProductionStockSearch) {
  return listTaskOptions(
    query,
    `SELECT task_id FROM (${issueSourcesSql()}) available_issues WHERE available_quantity > 0`,
  );
}

export function listReturnTaskOptions(query: ProductionStockSearch) {
  return listTaskOptions(
    query,
    `SELECT task_id FROM (${returnSourcesSql()}) available_returns WHERE ${returnAvailable} > 0`,
  );
}

export function listIssueCandidates(query: ProductionStockCandidateSearch) {
  const values = [query.taskId];
  const search = searchText(['code', 'name', 'batch_code'], query.keyword, values);
  const sql = `SELECT CAST(allocation_id AS CHAR) AS allocationId, CAST(demand_id AS CHAR) AS demandId,
    ${candidateColumns}, CAST(available_quantity AS CHAR) AS availableQuantity
    FROM (${issueSourcesSql(` AND demand.task_id = ${idParameter}`)}) issue_sources
    WHERE available_quantity > 0${search}`;
  return pageOf<ProductionIssueCandidate>(sql, values, 'CAST(allocationId AS UNSIGNED)', query);
}

export function listReturnCandidates(query: ProductionStockCandidateSearch) {
  const values = [query.taskId];
  const search = searchText(
    ['original_issue_order_no', 'code', 'name', 'batch_code'],
    query.keyword,
    values,
  );
  const sql = `SELECT ${returnCandidateColumns}
    FROM (${returnSourcesSql(` AND issue_line.production_task_id = ${idParameter}`)}) return_sources
    WHERE ${returnAvailable} > 0${search}`;
  return pageOf<ProductionReturnCandidate>(
    sql,
    values,
    'CAST(originalIssueDetailId AS UNSIGNED) DESC',
    query,
  );
}

export async function lockOriginalIssueDetails(db: PoolConnection, detailIds: readonly string[]) {
  const batchIds: string[] = [];
  for (const id of sortedStockIds(detailIds)) {
    const [[detail]] = await db.execute<(RowDataPacket & { batchId: string })[]>(
      'SELECT CAST(batch_id AS CHAR) AS batchId FROM outbound_detail WHERE id = CAST(? AS UNSIGNED) FOR UPDATE',
      [id],
    );
    if (detail) batchIds.push(detail.batchId);
  }
  return batchIds;
}

/** 已无可退数量的原领料行仍可在单据详情中查看。 */
export async function readReturnSources(db: PoolConnection, detailIds: readonly string[]) {
  if (!detailIds.length) return new Map<string, ProductionReturnCandidate & { taskId: string }>();
  const filter = ' AND issue_line.id IN (' + detailIds.map(() => idParameter).join(', ') + ')';
  const [rows] = await db.execute<
    (RowDataPacket & ProductionReturnCandidate & { taskId: string })[]
  >(
    `SELECT CAST(task_id AS CHAR) AS taskId, ${returnCandidateColumns}
       FROM (${returnSourcesSql(filter)}) return_sources`,
    [...detailIds],
  );
  return new Map(rows.map((row) => [row.originalIssueDetailId, row]));
}

type CurrentIssueSource = Pick<
  ProductionReturnCandidate,
  'originalIssueDetailId' | 'batchId' | 'materialVariantId' | 'code' | 'name' | 'unit'
> & { taskId: string; availableQuantity: bigint };

/** 办理时先锁原领料行，再读取领料和各退料单的当前数量。 */
export async function readCurrentReturnSources(db: PoolConnection, detailIds: readonly string[]) {
  const sources = new Map<string, CurrentIssueSource>();
  if (!detailIds.length) return sources;
  const placeholders = detailIds.map(() => idParameter).join(', ');
  const [issued] = await db.execute<
    (RowDataPacket &
      Omit<CurrentIssueSource, 'availableQuantity'> & {
        quantity: number;
      })[]
  >(
    `SELECT CAST(issue_line.id AS CHAR) AS originalIssueDetailId,
            CAST(issue_line.production_task_id AS CHAR) AS taskId, CAST(issue_line.batch_id AS CHAR) AS batchId,
            CAST(issue_line.material_variant_id AS CHAR) AS materialVariantId, issue_line.item_code_snapshot AS code,
            issue_line.item_name_snapshot AS name, issue_line.unit_snapshot AS unit,
            issue_line.effective_quantity AS quantity
       ${originalIssueFrom} AND issue_line.id IN (${placeholders})
       FOR SHARE OF issue_line, issue_order NOWAIT`,
    [...detailIds],
  );
  const [returns] = await db.execute<
    (RowDataPacket & { originalIssueDetailId: string; quantity: number })[]
  >(
    `SELECT CAST(return_line.original_issue_detail_id AS CHAR) AS originalIssueDetailId,
            CASE WHEN return_order.status = 'completed' THEN return_line.effective_quantity
                 ELSE return_line.quantity END AS quantity
       ${returnFrom} AND return_order.status IN ('completed', 'pending')
         AND return_line.original_issue_detail_id IN (${placeholders})
       FOR SHARE OF return_line, return_order NOWAIT`,
    [...detailIds],
  );
  for (const { quantity, ...issue } of issued) {
    sources.set(issue.originalIssueDetailId, { ...issue, availableQuantity: BigInt(quantity) });
  }
  for (const line of returns) {
    const source = sources.get(line.originalIssueDetailId);
    if (source) source.availableQuantity -= BigInt(line.quantity);
  }
  return sources;
}
