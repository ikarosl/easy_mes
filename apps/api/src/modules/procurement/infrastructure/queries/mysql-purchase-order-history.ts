import {
  purchaseOrderHistoryActions,
  type PurchaseOrderHistoryAction,
} from '@mes/contracts/procurement';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import type {
  PurchaseHistoryQuery,
  PurchasePage,
} from '../../application/ports/purchase-order.repository.js';
import {
  describePurchaseOrderHistory,
  purchaseLineHistoryFields,
  type PurchaseOrderHistoryRecord,
} from '../../domain/purchase-order-history.js';
import { purchaseOrderNotFound } from '../../domain/purchase-order.js';

interface AuditRow extends RowDataPacket {
  id: string;
  action: PurchaseOrderHistoryAction;
  actor_id: string;
  created_at: string;
  before_data: unknown;
  after_data: unknown;
}

const actions = Object.keys(purchaseOrderHistoryActions);
const actionPlaceholders = actions.map(() => '?').join(', ');

function lineValues(alias: 'before_line' | 'after_line'): string {
  const values = purchaseLineHistoryFields.map((field) => {
    const value = `JSON_EXTRACT(${alias}.snapshot, '$.${field}')`;
    return field === 'taxRatePercent' ? `CAST(JSON_UNQUOTE(${value}) AS DECIMAL(7,4))` : value;
  });
  return `JSON_ARRAY(${values.join(', ')})`;
}

// 匹配物料版本后比较业务字段，行 ID、行号和版本号的变化不会计入分页。
const filterLineJoins = `
  LEFT JOIN JSON_TABLE(COALESCE(audit.before_data, JSON_OBJECT()), '$.lines[*]' COLUMNS (
    material_variant_id VARCHAR(20) PATH '$.materialVariantId', snapshot JSON PATH '$'
  )) AS before_line ON before_line.material_variant_id = ?
  LEFT JOIN JSON_TABLE(audit.after_data, '$.lines[*]' COLUMNS (
    material_variant_id VARCHAR(20) PATH '$.materialVariantId', snapshot JSON PATH '$'
  )) AS after_line ON after_line.material_variant_id = ?`;
const filterLineChanges = `AND NOT (${lineValues('before_line')} <=> ${lineValues('after_line')})`;

export function listPurchaseOrderHistory(
  id: string,
  { page, pageSize, materialVariantId }: PurchaseHistoryQuery,
): Promise<PurchasePage<PurchaseOrderHistoryRecord>> {
  const filterLine = materialVariantId !== undefined;
  const source = `FROM operation_log audit
    ${filterLine ? filterLineJoins : ''}
    WHERE audit.target_id = CAST(? AS UNSIGNED) AND audit.action IN (${actionPlaceholders})
      AND CAST(audit.action AS BINARY) IN (${actionPlaceholders})
      ${filterLine ? filterLineChanges : ''}`;
  const parameters = [
    ...(filterLine ? [materialVariantId, materialVariantId] : []),
    id,
    ...actions,
    ...actions,
  ];

  return withTransaction(async (db) => {
    const [[order]] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM procurement_order WHERE id = CAST(? AS UNSIGNED)',
      [id],
    );
    if (!order) purchaseOrderNotFound();
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${source}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

    const [rows] = await db.execute<AuditRow[]>(
      `SELECT audit.id, audit.action, audit.actor_id, audit.created_at, audit.before_data, audit.after_data
       ${source} ORDER BY audit.created_at DESC, audit.id DESC LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    const items = rows.map((row) =>
      describePurchaseOrderHistory(
        id,
        {
          id: String(row.id),
          action: row.action,
          actorId: String(row.actor_id),
          createdAt: beijingWallDateTimeToISOString(row.created_at),
          beforeData: row.before_data,
          afterData: row.after_data,
        },
        materialVariantId,
      ),
    );
    return { items, total, page, pageSize };
  });
}
