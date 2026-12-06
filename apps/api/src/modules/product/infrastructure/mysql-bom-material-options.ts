import { getPool, withActiveConnection } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  BomMaterialFilter,
  BomMaterialVariantFilter,
} from '../application/ports/product-bom.repository.js';
import type { CatalogPage } from '../application/ports/product.repository.js';
import type { BomMaterialVariantOption, ProductBomMaterial } from '../domain/product-bom.js';
import { catalogLikePattern, queryCatalogPage } from './mysql-product-catalog.js';

interface BomMaterialRow extends RowDataPacket, ProductBomMaterial {}
interface BomVariantRow extends RowDataPacket, Omit<BomMaterialVariantOption, 'selectable'> {
  selectable: number | string;
}

export const bomMaterialsWithCategory =
  'materials AS m JOIN item_categories AS c ON c.id = m.category_id';
export const bomMaterialSelectionCondition =
  "m.status = 1 AND c.status = 1 AND c.item_kind = 'material'";
export const bomMaterialColumns = `m.id AS materialId, m.material_code AS materialCode,
  m.material_name AS materialName, m.unit`;

const variantsWithMaterial = `${bomMaterialsWithCategory} JOIN material_variants AS v ON v.material_id = m.id`;
const variantSelectionCondition = `${bomMaterialSelectionCondition} AND v.status = 1`;
const variantColumns = `${bomMaterialColumns}, v.id AS materialVariantId, v.variant_code AS variantCode`;

export function listBomMaterialOptions(
  filter: BomMaterialFilter,
): Promise<CatalogPage<ProductBomMaterial>> {
  const conditions = [bomMaterialSelectionCondition];
  const parameters: string[] = [];
  if (filter.keyword) {
    conditions.push("(m.material_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!')");
    const keyword = catalogLikePattern(filter.keyword);
    parameters.push(keyword, keyword);
  }
  return queryCatalogPage<BomMaterialRow, ProductBomMaterial>(
    {
      columns: bomMaterialColumns,
      from: bomMaterialsWithCategory,
      conditions,
      parameters,
      order: 'm.material_code, m.id',
    },
    filter,
    mapBomMaterial,
  );
}

export function listBomMaterialVariantOptions(
  filter: BomMaterialVariantFilter,
): Promise<CatalogPage<BomMaterialVariantOption>> {
  const conditions = [variantSelectionCondition];
  const parameters: string[] = [];
  if (filter.materialId) {
    conditions.push('m.id = CAST(? AS UNSIGNED)');
    parameters.push(filter.materialId);
  }
  if (filter.keyword) {
    conditions.push("(v.variant_code LIKE ? ESCAPE '!' OR m.material_name LIKE ? ESCAPE '!')");
    const keyword = catalogLikePattern(filter.keyword);
    parameters.push(keyword, keyword);
  }
  return queryCatalogPage(
    {
      columns: `${variantColumns}, 1 AS selectable`,
      from: variantsWithMaterial,
      conditions,
      parameters,
      order: 'm.material_code, v.major_version, v.minor_version, v.id',
    },
    filter,
    mapBomVariant,
  );
}

/** 读取所有指定版本用于显示。提交中的校验只返回仍可用的版本。 */
export function getBomMaterialVariants(
  ids: readonly string[],
  lock: boolean,
): Promise<BomMaterialVariantOption[]> {
  const variantIds = [...new Set(ids)];
  if (variantIds.length === 0) return Promise.resolve([]);
  const pool = getPool();
  return withActiveConnection(pool, async (connection) => {
    if (lock && connection === pool) throw new Error('必须在业务事务内锁定物料版本');
    const [rows] = await connection.execute<BomVariantRow[]>(
      `SELECT ${variantColumns}, (${variantSelectionCondition}) AS selectable
       FROM ${variantsWithMaterial}
       WHERE v.id IN (${databaseIdPlaceholders(variantIds)})
       ${lock ? `AND ${variantSelectionCondition} FOR SHARE` : ''}`,
      variantIds,
    );
    return rows.map(mapBomVariant);
  });
}

export async function lockBomMaterialIds(
  connection: Pick<PoolConnection, 'execute'>,
  materialIds: readonly string[],
): Promise<Set<string>> {
  if (materialIds.length === 0) return new Set();
  const [rows] = await connection.execute<(RowDataPacket & { id: string })[]>(
    `SELECT m.id FROM ${bomMaterialsWithCategory}
     WHERE m.id IN (${databaseIdPlaceholders(materialIds)}) AND ${bomMaterialSelectionCondition}
     FOR SHARE`,
    [...materialIds],
  );
  return new Set(rows.map((row) => row.id));
}

export function databaseIdPlaceholders(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}

export function mapBomMaterial(row: ProductBomMaterial): ProductBomMaterial {
  const { materialId, materialCode, materialName, unit } = row;
  return { materialId, materialCode, materialName, unit };
}

function mapBomVariant(row: BomVariantRow): BomMaterialVariantOption {
  return {
    ...mapBomMaterial(row),
    materialVariantId: row.materialVariantId,
    variantCode: row.variantCode,
    selectable: Number(row.selectable) === 1,
  };
}
