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
  materialId: string | null;
  code: string;
  name: string;
  unit: string;
}

interface StockItemRow extends RowDataPacket, StockItemSnapshot {
  itemEnabled: number | string;
  categoryEnabled: number | string;
  variantEnabled: number | string | null;
}

/** 复用仓库事务，建批资格保持到事务提交。已有批次仅核对档案引用。 */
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
    const materialQuery = `SELECT CAST(v.id AS CHAR) AS id, CAST(m.id AS CHAR) AS materialId,
        v.variant_code AS code, m.material_name AS name, m.unit,
        m.status AS itemEnabled, c.status AS categoryEnabled, v.status AS variantEnabled
      FROM material_variants v JOIN materials m ON m.id = v.material_id
      JOIN item_categories c ON c.id = m.category_id
      WHERE v.id IN (${idParams}) AND c.item_kind = ? ORDER BY v.id FOR SHARE`;
    const productQuery = `SELECT CAST(p.id AS CHAR) AS id, NULL AS materialId,
        p.item_code AS code, p.product_name AS name, p.unit,
        p.status AS itemEnabled, c.status AS categoryEnabled, NULL AS variantEnabled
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
        (!isEnabled(item.itemEnabled) ||
          !isEnabled(item.categoryEnabled) ||
          (kind === 'material' && !isEnabled(item.variantEnabled)))
      ) {
        throw new BusinessRuleError(
          'conflict',
          'STOCK_ITEM_DISABLED',
          '只能为已启用的对象建批，请核对档案、分类和物料版本的状态',
        );
      }
    }
    return items;
  });
}

function isEnabled(status: number | string | null): boolean {
  return status === 1 || status === '1';
}
