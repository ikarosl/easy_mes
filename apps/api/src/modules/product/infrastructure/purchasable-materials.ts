import { getPool, withActiveConnection } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { searchText } from '../../../common/persistence/mysql-search.js';

interface MaterialRow extends RowDataPacket {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
}

const materialSource = `FROM materials m
  JOIN item_categories c ON c.id = m.category_id
  WHERE c.status = 1 AND c.item_kind = 'material'`;
const materialSelection = `SELECT CAST(m.id AS CHAR) AS materialId,
  m.material_code AS materialCode, m.material_name AS materialName, m.unit
  ${materialSource}`;

export function purchaseMaterialOptions(keyword: string, page: number, pageSize: number) {
  return withActiveConnection(getPool(), async (db) => {
    const params: string[] = [];
    const filter =
      ' AND m.status = 1' + searchText(['m.material_code', 'm.material_name'], keyword, params);
    const [[count]] = await db.query<RowDataPacket[]>(
      `SELECT COUNT(*) total ${materialSource}${filter}`,
      params,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.query<MaterialRow[]>(
      materialSelection + filter + ' ORDER BY m.material_code, m.id LIMIT ? OFFSET ?',
      [...params, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}

export function requirePurchaseMaterial(
  id: string,
  lineNo: number,
  stage: 'draft' | 'place' | 'receipt',
) {
  return withActiveConnection(getPool(), async (db) => {
    const allowDisabled = stage === 'receipt';
    const [[row]] = await db.execute<MaterialRow[]>(
      materialSelection + (allowDisabled ? '' : ' AND m.status = 1') + ' AND m.id = ? FOR SHARE',
      [id],
    );
    if (!row) {
      const action =
        stage === 'place'
          ? '本单未下单，请核对启用状态或编辑草稿更换物料。'
          : '请核对启用状态或更换物料。';
      throw new BusinessRuleError(
        'invalid-input',
        'INVALID_PURCHASE_MATERIAL',
        allowDisabled
          ? `采购单第 ${lineNo} 行物料不存在或直属分类已停用，请核对物料资料。`
          : `采购单第 ${lineNo} 行物料不存在，或物料、直属分类已停用。${action}`,
      );
    }
    return row;
  });
}

export async function purchaseMaterialNames(
  materialIds: readonly string[],
): Promise<Map<string, string>> {
  if (!materialIds.length) return new Map();
  return withActiveConnection(getPool(), async (db) => {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT CAST(m.id AS CHAR) AS id, m.material_name AS name
       FROM materials m
       WHERE m.id IN (?)`,
      [[...new Set(materialIds)]],
    );
    return new Map(rows.map((row) => [String(row.id), String(row.name)]));
  });
}
