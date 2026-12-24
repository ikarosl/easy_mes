import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { workOrderPageDefaults } from '../../../application/work-order.service.js';
import type {
  TrackingEventPage,
  TrackingEventPagination,
} from '../application/tracking-events.repository.js';

export type TrackingQueryConnection = Pick<Pool, 'execute' | 'query'>;

export interface TrackingPersonnelSnapshot {
  id: string;
  code: string;
  name: string;
}

export function escapeTrackingSearch(keyword: string): string {
  return keyword.replaceAll(/[!%_]/g, (character) => `!${character}`);
}

export function trackingIdPlaceholders(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}

export async function insertedTrackingId(connection: PoolConnection): Promise<string> {
  const [[row]] = await connection.execute<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  if (!row) throw new Error('读取追踪记录的新增 ID 失败');
  return row.id;
}

export async function queryTrackingPage<T extends RowDataPacket>(
  connection: TrackingQueryConnection,
  query: TrackingEventPagination,
  statement: { from: string; countFrom?: string; select: string; order: string },
  values: (string | number)[],
  orderValues: (string | number)[] = [],
): Promise<TrackingEventPage<T>> {
  const page = query.page ?? workOrderPageDefaults.page;
  const pageSize = query.pageSize ?? workOrderPageDefaults.pageSize;
  const offset = (page - 1) * pageSize;
  const [[count]] = await connection.execute<(RowDataPacket & { total: string | number })[]>(
    `SELECT COUNT(*) AS total ${statement.countFrom ?? statement.from}`,
    values,
  );
  const total = Number(count?.total ?? 0);
  if (offset >= total) return { items: [], total, page, pageSize };
  const [items] = await connection.execute<T[]>(
    `SELECT ${statement.select} ${statement.from} ORDER BY ${statement.order} LIMIT ? OFFSET ?`,
    [...values, ...orderValues, pageSize, offset],
  );
  return { items, total, page, pageSize };
}
