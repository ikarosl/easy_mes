import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

export async function pageOf<T>(
  db: PoolConnection,
  sql: string,
  values: (string | number)[],
  order: string,
  query: Pick<StockSearch, 'page' | 'pageSize'>,
  countSql = `SELECT COUNT(*) AS total FROM (${sql}) matching_rows`,
): Promise<InventoryPage<T>> {
  const { page = 1, pageSize = 10 } = query;
  const [[count]] = await db.query<RowDataPacket[]>(countSql, values);
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.query<(RowDataPacket & T)[]>(
    `${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { items, page, pageSize, total };
}
