import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

function like(value: string) {
  return '%' + value.replace(/[!%_]/g, '!$&') + '%';
}

export function searchText(
  columns: string[],
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  values.push(...columns.map(() => like(term)));
  return ' AND (' + columns.map((column) => column + " LIKE ? ESCAPE '!'").join(' OR ') + ')';
}

export function numberFilter(
  column: string,
  prefix: string,
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  const number = term.toUpperCase();
  if (number.startsWith(prefix) && /^\d{8}-[1-9]\d*$/.test(number.slice(prefix.length))) {
    values.push(number);
    return ` AND ${column} = ?`;
  }
  // 输入八位日期时补齐该字段的编号前缀，其他片段仍可从编号中间匹配。
  if (/^\d{8}$/.test(number)) {
    values.push(`${prefix}${number}-%`);
  } else if (number.startsWith(prefix) && /^[\d-]*$/.test(number.slice(prefix.length))) {
    values.push(number + '%');
  } else {
    return searchText([column], term, values);
  }
  return ` AND ${column} LIKE ? ESCAPE '!'`;
}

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
