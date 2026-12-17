import { withTransaction } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { BusinessRuleError } from '../../../common/business-rule-error.js';
import type { CatalogPage, CatalogPageFilter } from '../application/ports/product.repository.js';
import { productVersionConflict } from '../domain/product.js';

interface CatalogPageQuery {
  columns: string;
  from: string;
  conditions: string[];
  parameters: (string | number)[];
  order: string;
  orderParameters?: string[];
}

export function queryCatalogPage<Row extends RowDataPacket, Item>(
  query: CatalogPageQuery,
  { page, pageSize }: CatalogPageFilter,
  map: (row: Row) => Item,
): Promise<CatalogPage<Item>> {
  const where = query.conditions.join(' AND ');
  return withTransaction(async (connection) => {
    const [[count]] = await connection.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total FROM ${query.from} WHERE ${where}`,
      query.parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

    const [rows] = await connection.execute<Row[]>(
      `SELECT ${query.columns} FROM ${query.from} WHERE ${where}
       ORDER BY ${query.order} LIMIT ? OFFSET ?`,
      [...query.parameters, ...(query.orderParameters ?? []), pageSize, (page - 1) * pageSize],
    );
    return { items: rows.map(map), total, page, pageSize };
  });
}

export function catalogLikePattern(value: string): string {
  return `%${value.replace(/[!%_]/g, '!$&')}%`;
}

export async function writeCatalog<T>(
  work: (connection: PoolConnection) => Promise<T>,
  duplicateCode?: () => BusinessRuleError,
): Promise<T> {
  try {
    return await withTransaction(work);
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'ER_DUP_ENTRY' && duplicateCode) throw duplicateCode();
    if (code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT')
      throw productVersionConflict();
    throw error;
  }
}
