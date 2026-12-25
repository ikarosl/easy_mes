import { inventoryBatchStatuses } from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  inventoryBatchHistoryFields,
  type InventoryBatchHistory,
  type InventoryBatchHistoryField,
  type InventoryPage,
  type StockSearch,
} from '../../application/stock-queries.js';
import { pageOf } from './stock-page.js';

interface HistoryRow extends Pick<
  InventoryBatchHistory,
  'id' | 'actorId' | 'action' | 'createdAt'
> {
  beforeData: unknown;
  afterData: unknown;
}

function readValue(
  snapshot: unknown,
  key: InventoryBatchHistoryField['field'] | 'reason',
): string | null | undefined {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return undefined;
  const value = (snapshot as Record<string, unknown>)[key];
  if (value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  if (key === 'batchStatus' && !inventoryBatchStatuses.some((status) => status === value))
    return undefined;
  if (key === 'expiresOn' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return value;
}

function describeChange(row: HistoryRow): InventoryBatchHistory {
  const fields: InventoryBatchHistoryField[] = [];
  for (const field of inventoryBatchHistoryFields[row.action]) {
    const before = readValue(row.beforeData, field);
    const after = readValue(row.afterData, field);
    if (before !== undefined && after !== undefined && before !== after)
      fields.push({ field, before, after });
  }
  return {
    id: row.id,
    actorId: row.actorId,
    action: row.action,
    createdAt: beijingWallDateTimeToISOString(row.createdAt),
    reason:
      row.action === 'inventory.batch.status' ? (readValue(row.afterData, 'reason') ?? null) : null,
    fields,
  };
}

const actions = Object.keys(inventoryBatchHistoryFields);
const placeholders = actions.map(() => '?').join(', ');
// 按目标和操作编码使用组合索引，再逐字节核对操作编码，排除排序规则下的等价值。
const source = `FROM operation_log audit
  WHERE audit.target_id = CAST(? AS UNSIGNED) AND audit.action IN (${placeholders})
    AND CAST(audit.action AS BINARY) IN (${placeholders})`;

export function listBatchHistory(
  id: string,
  query: Pick<StockSearch, 'page' | 'pageSize'>,
  canViewMaterials: boolean,
): Promise<InventoryPage<InventoryBatchHistory>> {
  return withTransaction(async (db) => {
    const scope = canViewMaterials ? '' : ' AND product_id IS NOT NULL AND material_id IS NULL';
    const [[batch]] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM item_batch WHERE id = CAST(? AS UNSIGNED)${scope}`,
      [id],
    );
    if (!batch) throw new BusinessRuleError('not-found', 'STOCK_BATCH_NOT_FOUND', '库存批次不存在');
    const page = await pageOf<HistoryRow>(
      db,
      `SELECT CAST(audit.id AS CHAR) AS id, CAST(audit.actor_id AS CHAR) AS actorId,
        audit.action, audit.created_at AS createdAt, audit.before_data AS beforeData,
        audit.after_data AS afterData ${source}`,
      [id, ...actions, ...actions],
      'audit.created_at DESC, audit.id DESC',
      query,
      `SELECT COUNT(*) AS total ${source}`,
    );
    return { ...page, items: page.items.map(describeChange) };
  });
}
