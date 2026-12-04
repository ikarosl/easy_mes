import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

interface MaterialRow extends RowDataPacket {
  materialVariantId: string;
  materialCode: string;
  materialName: string;
  variantCode: string;
  unit: string;
  variantStatus: number;
}

const materialSelection = `SELECT CAST(v.id AS CHAR) AS materialVariantId,
  m.material_code AS materialCode, m.material_name AS materialName,
  v.variant_code AS variantCode, m.unit, v.status AS variantStatus
  FROM material_variants v JOIN materials m ON m.id = v.material_id
  JOIN item_categories c ON c.id = m.category_id
  WHERE m.status = 1 AND c.status = 1 AND c.item_kind = 'material'`;

export function purchaseMaterialOptions(keyword: string, page: number, pageSize: number) {
  return withActiveConnection(getPool(), async (db) => {
    const query = '%' + keyword.replace(/[!%_]/g, '!$&') + '%';
    const filter = " AND (v.variant_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!')";
    const [[count]] = await db.query<RowDataPacket[]>(
      `SELECT COUNT(*) total FROM (${materialSelection}${filter}) options`,
      [query, query],
    );
    const [items] = await db.query<MaterialRow[]>(
      materialSelection + filter + ' ORDER BY v.variant_code, v.id LIMIT ? OFFSET ?',
      [query, query, pageSize, (page - 1) * pageSize],
    );
    return { items, total: Number(count.total), page, pageSize };
  });
}

export function requirePurchaseMaterial(id: string) {
  return withActiveConnection(getPool(), async (db) => {
    const [[row]] = await db.execute<MaterialRow[]>(materialSelection + ' AND v.id = ? FOR SHARE', [
      id,
    ]);
    if (!row)
      throw new BusinessRuleError(
        'invalid-input',
        'INVALID_PURCHASE_MATERIAL',
        '物料版本不存在，或基础物料、分类已停用',
      );
    return row;
  });
}

export async function purchaseMaterialNames(
  variantIds: readonly string[],
): Promise<Map<string, string>> {
  if (!variantIds.length) return new Map();
  return withActiveConnection(getPool(), async (db) => {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT CAST(v.id AS CHAR) AS id, m.material_name AS name
       FROM material_variants v JOIN materials m ON m.id = v.material_id
       WHERE v.id IN (?)`,
      [[...new Set(variantIds)]],
    );
    return new Map(rows.map((row) => [String(row.id), String(row.name)]));
  });
}
