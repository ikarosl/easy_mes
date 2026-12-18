import { getPool, withActiveConnection } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { BomMaterialFilter } from '../application/ports/product-bom.repository.js';
import type { CatalogPage } from '../application/ports/product.repository.js';
import type { ProductBomMaterial } from '../domain/product-bom.js';
import { normalizeProductSpecValues } from '../domain/product-spec-values.js';
import { catalogLikePattern, queryCatalogPage } from './mysql-product-catalog.js';

export interface BomMaterialRow extends RowDataPacket, ProductBomMaterial {
  spec_values?: unknown;
}

export const bomMaterialsWithCategory =
  'materials AS m JOIN item_categories AS c ON c.id = m.category_id';
export const bomMaterialSelectionCondition =
  "m.status = 1 AND c.status = 1 AND c.item_kind = 'material'";
export function bomMaterialColumns(includeSpecs = false): string {
  return `m.id AS materialId, m.material_code AS materialCode,
    m.material_name AS materialName, m.unit${includeSpecs ? ', m.spec_values' : ''}`;
}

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
      columns: bomMaterialColumns(filter.includeSpecs),
      from: bomMaterialsWithCategory,
      conditions,
      parameters,
      order: 'm.material_code, m.id',
    },
    filter,
    mapBomMaterial,
  );
}

export function getBomMaterials(
  ids: readonly string[],
  lock: boolean,
): Promise<ProductBomMaterial[]> {
  const materialIds = [...new Set(ids)];
  if (materialIds.length === 0) return Promise.resolve([]);
  const pool = getPool();
  return withActiveConnection(pool, async (connection) => {
    if (lock && connection === pool) throw new Error('必须在业务事务内锁定物料');
    const [rows] = await connection.execute<BomMaterialRow[]>(
      `SELECT ${bomMaterialColumns()}
       FROM ${bomMaterialsWithCategory}
       WHERE m.id IN (${databaseIdPlaceholders(materialIds)})
       ${lock ? `AND ${bomMaterialSelectionCondition} FOR SHARE` : ''}`,
      materialIds,
    );
    return rows.map(mapBomMaterial);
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

export function mapBomMaterial(row: BomMaterialRow): ProductBomMaterial {
  const { materialId, materialCode, materialName, unit } = row;
  const material: ProductBomMaterial = { materialId, materialCode, materialName, unit };
  if (row.spec_values !== undefined) {
    material.specValues = normalizeProductSpecValues(
      typeof row.spec_values === 'string' ? JSON.parse(row.spec_values) : row.spec_values,
    );
  }
  return material;
}
