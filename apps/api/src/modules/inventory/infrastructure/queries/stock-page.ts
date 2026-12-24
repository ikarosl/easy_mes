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
  return readStockPage<T>(
    db,
    {
      countSql,
      sql: `${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
      values,
    },
    query,
  );
}

interface StockPageSql {
  countSql: string;
  countValues?: (string | number)[];
  sql: string;
  values: (string | number)[];
}

// 展示字段需要额外关联时，可把 LIMIT 和 OFFSET 放在关联前的子查询里。
export async function readStockPage<T>(
  db: PoolConnection,
  { countSql, sql, values, countValues = values }: StockPageSql,
  query: Pick<StockSearch, 'page' | 'pageSize'>,
): Promise<InventoryPage<T>> {
  const { page = 1, pageSize = 10 } = query;
  const [[count]] = await db.query<RowDataPacket[]>(countSql, countValues);
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.query<(RowDataPacket & T)[]>(sql, [
    ...values,
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { items, page, pageSize, total };
}
