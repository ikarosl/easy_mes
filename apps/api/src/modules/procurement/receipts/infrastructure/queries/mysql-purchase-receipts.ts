import type { PurchaseSourceOrderType } from '@mes/contracts/inventory';
import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import {
  readPurchaseInboundQuantities,
  readReceiptInboundOrders,
} from '../../../../inventory/public.js';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  PurchaseInboundReceiptQuery,
  PurchaseInboundReceiptSource,
  PurchaseReceiptPage,
  ReceiptDetail,
  ReceiptHandling,
  ReceiptInspectionSource,
  ReceiptLine,
  ReceiptLineLocation,
  ReceiptListItem,
  ReceiptMatchedLine,
  ReceiptPage,
  ReceiptPurchaseOrderDetail,
  ReceiptPurchaseOrderLine,
  ReceiptPurchaseOrderOption,
  ReceiptQuery,
  ReceiptSearchQuery,
  ReceiptSource,
  ReceiptSummary,
} from '../../application/purchase-receipt.js';
import { receiptNotFound } from '../receipt-errors.js';
import { listPurchaseLineReceiptFacts } from './mysql-receipt-order-facts.js';

type ReceiptSummaryRow = RowDataPacket & Omit<ReceiptSummary, 'isVoided'> & { isVoided: number };
type ReceiptListRow = ReceiptSummaryRow & Partial<ReceiptMatchedLine>;
type ReceiptHeaderRow = ReceiptSummaryRow & Omit<ReceiptDetail, keyof ReceiptSummary | 'lines'>;
type PurchaseOptionLineRow = RowDataPacket &
  Omit<ReceiptPurchaseOrderLine, 'receivedQuantity' | 'canReceive'> & {
    canReceive: number | string;
  };
type ReceiptLineRow = RowDataPacket & ReceiptLine;
type ReceiptOrderOptionRow = RowDataPacket & ReceiptPurchaseOrderOption;

const receiptColumns = `CAST(r.id AS CHAR) AS id, r.receipt_no AS receiptNo,
    CAST(r.purchase_order_id AS CHAR) AS purchaseOrderId, o.purchase_no AS purchaseNo,
    s.supplier_name AS supplierName, r.received_at AS receivedAt, r.is_voided AS isVoided,
    (SELECT COUNT(*) FROM procurement_receipt_line l WHERE l.receipt_id = r.id) AS lineCount`;
const receiptOrderJoin = `FROM procurement_receipt r
    JOIN procurement_order o ON o.id = r.purchase_order_id
    JOIN procurement_supplier s ON s.id = o.supplier_id`;

const materialName = 'COALESCE(m.material_name, p.material_code_snapshot)';
const materialJoin = `LEFT JOIN material_variants v ON v.id = p.material_variant_id
    LEFT JOIN materials m ON m.id = v.material_id`;
const materialColumns = `${materialName} AS materialName, p.material_code_snapshot AS materialCode,
    p.variant_code_snapshot AS variantCode, p.unit_snapshot AS unit`;

const receiptLineJoin = `FROM procurement_receipt_line l
    JOIN procurement_order_line p ON p.id = l.purchase_order_line_id
    ${materialJoin}`;
const receiptLineColumns = `CAST(l.id AS CHAR) AS id, CAST(l.receipt_id AS CHAR) AS receiptId,
    CAST(l.purchase_order_line_id AS CHAR) AS purchaseOrderLineId, l.line_no AS lineNo,
    ${materialColumns}, l.received_quantity AS receivedQuantity, l.version`;

type PurchaseInboundReceiptRow = RowDataPacket &
  Omit<PurchaseInboundReceiptSource, 'isVoided'> & { isVoided: number };
const inboundReceiptColumns = `CAST(r.id AS CHAR) AS receiptId, r.receipt_no AS receiptNo,
    CAST(l.id AS CHAR) AS receiptLineId, CAST(o.id AS CHAR) AS purchaseOrderId,
    CAST(p.id AS CHAR) AS purchaseOrderLineId, o.purchase_no AS purchaseNo,
    s.supplier_name AS supplierName, r.received_at AS receivedAt, r.is_voided AS isVoided,
    CAST(p.material_variant_id AS CHAR) AS materialVariantId, p.variant_code_snapshot AS code,
    ${materialName} AS name, p.unit_snapshot AS unit, l.received_quantity AS receivedQuantity`;
const inboundReceiptJoin = `${receiptOrderJoin}
    JOIN procurement_receipt_line l ON l.receipt_id = r.id
    JOIN procurement_order_line p ON p.id = l.purchase_order_line_id AND p.purchase_order_id = o.id
    ${materialJoin}`;

export function listPurchaseInboundReceiptSources(
  query: PurchaseInboundReceiptQuery,
): Promise<ReceiptPage<PurchaseInboundReceiptSource>> {
  const params: string[] = [];
  let where = ' WHERE r.is_voided = 0';
  for (const [column, value] of [
    ['r.id', query.receiptId],
    ['l.id', query.receiptLineId],
    ['p.id', query.purchaseOrderLineId],
  ] as const) {
    if (!value) continue;
    where += ` AND ${column} = CAST(? AS UNSIGNED)`;
    params.push(value);
  }
  if (query.keyword) {
    const keyword = likePattern(query.keyword);
    const columns = [
      'r.receipt_no',
      'o.purchase_no',
      's.supplier_name',
      materialName,
      'p.material_code_snapshot',
      'p.variant_code_snapshot',
    ];
    where += ` AND (${columns.map((column) => `${column} LIKE ? ESCAPE '!'`).join(' OR ')})`;
    params.push(...columns.map(() => keyword));
  }
  return withTransaction(async (db) => {
    const page = await readPage<PurchaseInboundReceiptRow>(
      db,
      inboundReceiptColumns,
      inboundReceiptJoin + where,
      'r.received_at DESC, l.id DESC',
      params,
      query,
    );
    return { ...page, items: page.items.map(mapPurchaseInboundReceiptSource) };
  });
}

export function readPurchaseInboundReceiptSources(
  receiptLineIds: readonly string[],
): Promise<Map<string, PurchaseInboundReceiptSource>> {
  if (!receiptLineIds.length) return Promise.resolve(new Map());
  return withActiveConnection(getPool(), async (db) => {
    const ids = [...new Set(receiptLineIds)];
    const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    const [rows] = await db.execute<PurchaseInboundReceiptRow[]>(
      `SELECT ${inboundReceiptColumns} ${inboundReceiptJoin}
       WHERE l.id IN (${placeholders})`,
      ids,
    );
    return new Map(rows.map((row) => [row.receiptLineId, mapPurchaseInboundReceiptSource(row)]));
  });
}

function mapPurchaseInboundReceiptSource(
  row: PurchaseInboundReceiptRow,
): PurchaseInboundReceiptSource {
  return {
    ...row,
    receivedAt: beijingWallDateTimeToISOString(row.receivedAt),
    isVoided: Number(row.isVoided) === 1,
  };
}

export function listPurchaseReceipts(query: ReceiptQuery): Promise<PurchaseReceiptPage> {
  const conditions: string[] = [];
  const params: (number | string)[] = [];
  let columns = receiptColumns;
  let from = receiptOrderJoin;
  if (query.purchaseOrderLineId) {
    // 每张到货单的同一采购行唯一，列表仍按整单分页。
    from += ` JOIN procurement_receipt_line filtered_line ON filtered_line.receipt_id = r.id
                AND filtered_line.purchase_order_line_id = CAST(? AS UNSIGNED)
              JOIN procurement_order_line source_line ON source_line.id = filtered_line.purchase_order_line_id`;
    columns += `, CAST(filtered_line.id AS CHAR) AS receiptLineId,
                   filtered_line.received_quantity AS receivedQuantity, source_line.unit_snapshot AS unit`;
    params.push(query.purchaseOrderLineId);
  }
  if (query.receiptNo) {
    conditions.push('r.receipt_no = ?');
    params.push(query.receiptNo);
  }
  if (query.keyword) {
    conditions.push(`(r.receipt_no LIKE ? ESCAPE '!' OR o.purchase_no LIKE ? ESCAPE '!'
      OR s.supplier_name LIKE ? ESCAPE '!' OR EXISTS (
        SELECT 1 ${receiptLineJoin} WHERE l.receipt_id = r.id
          AND (${materialName} LIKE ? ESCAPE '!' OR p.material_code_snapshot LIKE ? ESCAPE '!'
               OR p.variant_code_snapshot LIKE ? ESCAPE '!')
      ))`);
    const keyword = likePattern(query.keyword);
    params.push(keyword, keyword, keyword, keyword, keyword, keyword);
  }
  if (query.voided !== undefined) {
    conditions.push('r.is_voided = ?');
    params.push(Number(query.voided));
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';

  return withTransaction(async (db) => {
    const page = await readPage<ReceiptListRow>(
      db,
      columns,
      from + where,
      'r.received_at DESC, r.id DESC',
      params,
      query,
    );
    const result = { ...page, items: page.items.map(mapReceiptListItem) };
    if (!query.purchaseOrderLineId) return result;

    const [[source]] = await db.execute<(RowDataPacket & ReceiptSource)[]>(
      `SELECT o.purchase_no AS purchaseNo, ${materialName} AS materialName
       FROM procurement_order o JOIN procurement_order_line p ON p.purchase_order_id = o.id
       ${materialJoin} WHERE p.id = CAST(? AS UNSIGNED) AND ${receivingStatuses}`,
      [query.purchaseOrderLineId],
    );
    return { ...result, source: source ?? null };
  });
}

export function getPurchaseReceipt(
  id: string,
  readableSources: readonly PurchaseSourceOrderType[],
): Promise<ReceiptDetail> {
  return withTransaction(async (db) => {
    const header = await readReceiptHeader(db, id);
    const lines = await readReceiptLines(db, id);
    const ids = lines.map((line) => line.id);
    const inbound = await readPurchaseInboundQuantities(db, ids, 'receiptLineId');
    const orders = readableSources.length
      ? await readReceiptInboundOrders(db, ids, readableSources)
      : undefined;
    return {
      ...header,
      lines: lines.map((line) => ({
        ...line,
        cumulativeInboundQuantity: inbound.get(line.id) ?? '0',
        inboundOrderCount: orders ? (orders.get(line.id)?.count ?? 0) : undefined,
        singleInboundOrderNo: orders?.get(line.id)?.singleOrderNo,
      })),
    };
  });
}

export async function locateReceiptLine(
  db: Pool | PoolConnection,
  id: string,
): Promise<ReceiptLineLocation> {
  const [[row]] = await db.execute<(RowDataPacket & ReceiptLineLocation)[]>(
    `SELECT CAST(receipt_id AS CHAR) AS receiptId, CAST(id AS CHAR) AS receiptLineId
     FROM procurement_receipt_line WHERE id = CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!row) receiptNotFound('到货明细不存在。');
  return row;
}

export function getReceiptLineLocation(id: string): Promise<ReceiptLineLocation> {
  return withActiveConnection(getPool(), (db) => locateReceiptLine(db, id));
}

export function listReceiptLineHandling(
  id: string,
  query: Pick<ReceiptQuery, 'page' | 'pageSize'>,
): Promise<ReceiptPage<ReceiptHandling>> {
  return withTransaction(async (db) => {
    await locateReceiptLine(db, id);
    const page = await readPage<RowDataPacket & ReceiptHandling>(
      db,
      'CAST(h.id AS CHAR) AS id, h.note, CAST(h.created_by AS CHAR) AS createdBy, h.created_at AS createdAt',
      'FROM procurement_receipt_handling h WHERE h.receipt_line_id = CAST(? AS UNSIGNED)',
      'h.created_at DESC, h.id DESC',
      [id],
      query,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        createdAt: beijingWallDateTimeToISOString(row.createdAt),
      })),
    };
  });
}

const receivingStatuses = `((o.status = 'ordered' AND p.status = 'open')
    OR (o.status IN ('ordered', 'completed') AND p.status = 'closed'))`;
const canReceiveMaterial = "m.status = 1 AND c.status = 1 AND c.item_kind = 'material'";
const candidateLineJoin = `FROM procurement_order_line p
    ${materialJoin} LEFT JOIN item_categories c ON c.id = m.category_id`;
const receivableLines = `${candidateLineJoin}
    WHERE p.purchase_order_id = o.id AND ${receivingStatuses} AND ${canReceiveMaterial}`;
const orderColumns = `CAST(o.id AS CHAR) AS id, o.purchase_no AS purchaseNo,
    s.supplier_name AS supplierName, o.status, o.version,
    (SELECT COUNT(*) ${receivableLines}) AS lineCount`;
const orderSupplierJoin = `FROM procurement_order o
    JOIN procurement_supplier s ON s.id = o.supplier_id`;

export function listReceiptPurchaseOrderOptions(
  query: ReceiptSearchQuery,
): Promise<ReceiptPage<ReceiptPurchaseOrderOption>> {
  const where = `WHERE o.status IN ('ordered', 'completed')
    AND EXISTS (SELECT 1 ${receivableLines})`;
  const keyword = query.keyword ? likePattern(query.keyword) : undefined;
  const filter = keyword
    ? " AND (o.purchase_no LIKE ? ESCAPE '!' OR s.supplier_name LIKE ? ESCAPE '!')"
    : '';
  return withTransaction(async (db) => {
    const page = await readPage<ReceiptOrderOptionRow>(
      db,
      orderColumns,
      `${orderSupplierJoin} ${where}${filter}`,
      'o.id DESC',
      keyword ? [keyword, keyword] : [],
      query,
    );
    return { ...page, items: page.items.map(mapReceiptOrderOption) };
  });
}

export function getReceiptPurchaseOrder(id: string): Promise<ReceiptPurchaseOrderDetail> {
  return withTransaction(async (db) => {
    const [[order]] = await db.execute<ReceiptOrderOptionRow[]>(
      `SELECT ${orderColumns} ${orderSupplierJoin}
       WHERE o.id = CAST(? AS UNSIGNED) AND o.status IN ('ordered', 'completed')`,
      [id],
    );
    if (!order) receiptNotFound('找不到可登记到货的采购单，请刷新后重新选择。');
    const [rows] = await db.execute<PurchaseOptionLineRow[]>(
      `SELECT CAST(p.id AS CHAR) AS id, p.line_no AS lineNo, ${materialColumns},
              p.planned_quantity AS plannedQuantity, p.status, p.version,
              CASE WHEN ${canReceiveMaterial} THEN 1 ELSE 0 END AS canReceive
       ${candidateLineJoin} JOIN procurement_order o ON o.id = p.purchase_order_id
       WHERE o.id = CAST(? AS UNSIGNED) AND ${receivingStatuses} ORDER BY p.line_no, p.id`,
      [id],
    );
    const receipts = await listPurchaseLineReceiptFacts(db, id);
    return {
      ...mapReceiptOrderOption(order),
      lines: rows.map((row) => ({
        ...row,
        canReceive: Number(row.canReceive) === 1,
        receivedQuantity: receipts.get(row.id)?.quantity ?? '0',
      })),
    };
  });
}

export async function listReceiptInspectionSources(query: ReceiptQuery) {
  const page = await listPurchaseReceipts(query);
  return {
    ...page,
    items: page.items.map(
      ({ id, receiptNo, purchaseNo, supplierName, receivedAt, isVoided, lineCount }) => ({
        receiptId: id,
        receiptNo,
        purchaseNo,
        supplierName,
        receivedAt,
        isVoided,
        lineCount,
      }),
    ),
  };
}

export function receiptLineIdsByNumberQuery(): string {
  return `SELECT l.id FROM procurement_receipt_line l
    JOIN procurement_receipt r ON r.id = l.receipt_id WHERE r.receipt_no = ?`;
}

export async function listReceiptLineLocations(
  receiptIds: readonly string[],
): Promise<ReceiptLineLocation[]> {
  if (!receiptIds.length) return [];
  const placeholders = receiptIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [lines] = await getPool().execute<(RowDataPacket & ReceiptLineLocation)[]>(
    `SELECT CAST(receipt_id AS CHAR) AS receiptId, CAST(id AS CHAR) AS receiptLineId
     FROM procurement_receipt_line WHERE receipt_id IN (${placeholders})`,
    [...receiptIds],
  );
  return lines;
}

export function listReceiptInspectionLines(receiptId: string): Promise<ReceiptInspectionSource[]> {
  return withTransaction(async (db) => {
    const header = await readReceiptHeader(db, receiptId);
    return (await readReceiptLines(db, receiptId)).map((line) => mapInspectionSource(header, line));
  });
}

export function readReceiptInspectionSource(id: string): Promise<ReceiptInspectionSource> {
  return withTransaction((db) => readInspectionSource(db, id));
}

export async function readInspectionSource(
  db: PoolConnection,
  id: string,
): Promise<ReceiptInspectionSource> {
  const [[line]] = await db.execute<ReceiptLineRow[]>(
    `SELECT ${receiptLineColumns} ${receiptLineJoin} WHERE l.id = CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!line) receiptNotFound('到货明细不存在。');
  return mapInspectionSource(await readReceiptHeader(db, line.receiptId), line);
}

async function readReceiptHeader(
  db: PoolConnection,
  id: string,
): Promise<Omit<ReceiptDetail, 'lines'>> {
  const [[row]] = await db.execute<ReceiptHeaderRow[]>(
    `SELECT ${receiptColumns}, r.handover_evidence AS handoverEvidence, r.remark,
            CAST(r.created_by AS CHAR) AS createdBy, r.created_at AS createdAt,
            r.void_reason AS voidReason, CAST(r.voided_by AS CHAR) AS voidedBy,
            r.voided_at AS voidedAt, r.version
     ${receiptOrderJoin} WHERE r.id = CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!row) receiptNotFound();
  return {
    ...mapReceiptSummary(row),
    handoverEvidence: row.handoverEvidence,
    remark: row.remark,
    createdBy: row.createdBy,
    createdAt: beijingWallDateTimeToISOString(row.createdAt),
    voidReason: row.voidReason,
    voidedBy: row.voidedBy,
    voidedAt: row.voidedAt === null ? null : beijingWallDateTimeToISOString(row.voidedAt),
    version: row.version,
  };
}

async function readReceiptLines(db: PoolConnection, id: string): Promise<ReceiptLine[]> {
  const [rows] = await db.execute<ReceiptLineRow[]>(
    `SELECT ${receiptLineColumns} ${receiptLineJoin}
     WHERE l.receipt_id = CAST(? AS UNSIGNED) ORDER BY l.line_no, l.id`,
    [id],
  );
  return rows;
}

function mapReceiptSummary(row: ReceiptSummaryRow): ReceiptSummary {
  const {
    id,
    receiptNo,
    purchaseOrderId,
    purchaseNo,
    supplierName,
    receivedAt,
    isVoided,
    lineCount,
  } = row;
  return {
    id,
    receiptNo,
    purchaseOrderId,
    purchaseNo,
    supplierName,
    receivedAt: beijingWallDateTimeToISOString(receivedAt),
    isVoided: isVoided === 1,
    lineCount: Number(lineCount),
  };
}

function mapReceiptListItem(row: ReceiptListRow): ReceiptListItem {
  const summary = mapReceiptSummary(row);
  const { receiptLineId, receivedQuantity, unit } = row;
  if (receiptLineId === undefined || receivedQuantity === undefined || unit === undefined)
    return summary;
  return { ...summary, matchedLine: { receiptLineId, receivedQuantity, unit } };
}

function mapReceiptOrderOption(row: ReceiptOrderOptionRow): ReceiptPurchaseOrderOption {
  return { ...row, lineCount: Number(row.lineCount) };
}

function mapInspectionSource(
  header: Omit<ReceiptDetail, 'lines'>,
  line: ReceiptLine,
): ReceiptInspectionSource {
  const { purchaseOrderId, purchaseNo, supplierName, receiptNo, receivedAt, isVoided, voidReason } =
    header;
  const {
    id,
    receiptId,
    purchaseOrderLineId,
    materialName,
    materialCode,
    variantCode,
    unit,
    receivedQuantity,
  } = line;
  return {
    receiptLineId: id,
    receiptId,
    purchaseOrderId,
    purchaseOrderLineId,
    purchaseNo,
    supplierName,
    receiptNo,
    receivedAt,
    isVoided,
    voidReason,
    materialName,
    materialCode,
    variantCode,
    unit,
    receivedQuantity,
  };
}

async function readPage<Row extends RowDataPacket>(
  db: PoolConnection,
  columns: string,
  from: string,
  order: string,
  params: (number | string)[],
  query: Pick<ReceiptQuery, 'page' | 'pageSize'>,
): Promise<ReceiptPage<Row>> {
  const { page = 1, pageSize = 10 } = query;
  const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
    `SELECT COUNT(*) AS total ${from}`,
    params,
  );
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.execute<Row[]>(
    `SELECT ${columns} ${from} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items, total, page, pageSize };
}

function likePattern(value: string): string {
  return `%${value.replace(/[!%_]/g, '!$&')}%`;
}
