import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { ProductCategoryKind } from '../domain/product.js';

interface StockItemReference {
  id: string;
  requireEnabled: boolean;
}

interface StockItemSnapshot {
  id: string;
  code: string;
  name: string;
  unit: string;
}

interface StockItemRow extends RowDataPacket, StockItemSnapshot {
  itemEnabled: number | string;
  categoryEnabled: number | string;
}

/** 在仓库事务中锁定档案和直属分类，按本次操作的要求校验启用状态。 */
export function lockStockItems(
  kind: ProductCategoryKind,
  references: readonly StockItemReference[],
): Promise<Map<string, StockItemSnapshot>> {
  const pool = getPool();
  return withActiveConnection(pool, async (db) => {
    if (db === pool) throw new Error('必须在仓库单据事务内核对库存对象');
    const ids = [...new Set(references.map(({ id }) => id))];
    if (!ids.length) return new Map();
    if (!ids.every(isDatabaseId)) {
      throw new BusinessRuleError('invalid-input', 'INVALID_STOCK_ITEM', '请选择有效的库存对象');
    }
    const idParams = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    const materialQuery = `SELECT CAST(m.id AS CHAR) AS id,
        m.material_code AS code, m.material_name AS name, m.unit,
        m.status AS itemEnabled, c.status AS categoryEnabled
      FROM materials m
      JOIN item_categories c ON c.id = m.category_id
      WHERE m.id IN (${idParams}) AND c.item_kind = ? ORDER BY m.id FOR SHARE`;
    const productQuery = `SELECT CAST(p.id AS CHAR) AS id,
        p.item_code AS code, p.product_name AS name, p.unit,
        p.status AS itemEnabled, c.status AS categoryEnabled
      FROM products p JOIN item_categories c ON c.id = p.category_id
      WHERE p.id IN (${idParams}) AND c.item_kind = ? ORDER BY p.id FOR SHARE`;
    const [rows] = await db.execute<StockItemRow[]>(
      kind === 'material' ? materialQuery : productQuery,
      [...ids, kind],
    );
    const items = new Map(rows.map((row) => [row.id, row]));
    for (const reference of references) {
      const item = items.get(reference.id);
      if (!item) {
        throw new BusinessRuleError('invalid-input', 'INVALID_STOCK_ITEM', '库存对象档案不存在');
      }
      if (
        reference.requireEnabled &&
        (!isEnabled(item.itemEnabled) || !isEnabled(item.categoryEnabled))
      ) {
        throw new BusinessRuleError(
          'conflict',
          'STOCK_ITEM_DISABLED',
          `${kind === 'material' ? '物料' : '成品'} ${item.code} 或其直属分类已停用，请核对并启用后再办理。`,
        );
      }
    }
    return items;
  });
}

function isEnabled(status: number | string | null): boolean {
  return status === 1 || status === '1';
}
