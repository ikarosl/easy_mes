import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection } from 'mysql2/promise';
import type {
  AbnormalityQuery,
  AbnormalityDetailsQuery,
  DashboardAbnormalityItem,
  DashboardAbnormalityDetail,
} from '../../application/dashboard-queries.js';
import { paged, readRows, scopeFor, dashboardSource, inRange } from './dashboard-scope.js';

const stepJoin = 'LEFT JOIN production_task_step s ON s.id=a.task_step_id AND s.task_id=c.task_id';
function sourceFor(query: AbnormalityQuery) {
  return `FROM production_tracking_abnormality a JOIN production_tracking_card c ON c.id=a.card_id
          JOIN ${dashboardSource(query)} ON d.taskId=c.task_id`;
}
const labels = `production_tracking_abnormality_label_assignment x
 JOIN production_tracking_abnormality_label l ON l.id=x.label_id`;
function scopeForAbnormalities(query: AbnormalityQuery) {
  const scope = scopeFor(query);
  scope.match(`a.quantity>0 AND ${inRange('a.created_at')}`, query.startDate, query.endDate);
  return scope;
}

export async function abnormalities(db: PoolConnection, query: AbnormalityQuery) {
  const { sql, values } = scopeForAbnormalities(query);
  const source = sourceFor(query);
  const [overall] = await readRows<{ total: string }>(
    db,
    `SELECT COUNT(*) total ${source} WHERE ${sql}`,
    values,
  );
  // 同名发现工序跨任务合并，取组内一个工序 ID 供明细定位原文。
  const byStep = query.groupBy === 'step';
  const groups = byStep
    ? `${source} ${stepJoin} WHERE ${sql} GROUP BY CAST(s.step_name AS BINARY)`
    : `${source} JOIN ${labels} ON x.abnormality_id=a.id WHERE ${sql} GROUP BY l.id`;
  const columns = byStep
    ? `COALESCE(CAST(MIN(s.id) AS CHAR),'unassigned') \`key\`,COALESCE(MAX(s.step_name),'未指定工序') label`
    : 'CAST(l.id AS CHAR) `key`,l.label';
  const page = await paged<DashboardAbnormalityItem>(
    db,
    query,
    `SELECT ${columns}, COUNT(*) count ${groups}`,
    values,
    'count DESC, `key`',
    `SELECT COUNT(*) total FROM (SELECT 1 ${groups}) ranked`,
  );
  return {
    ...page,
    abnormalityCount: Number(overall?.total ?? 0),
    items: page.items.map((row) => ({ ...row, count: Number(row.count) })),
  };
}
export async function abnormalityDetails(db: PoolConnection, query: AbnormalityDetailsQuery) {
  const scope = scopeForAbnormalities(query);
  if (query.groupBy === 'reason')
    scope.match(
      `EXISTS(SELECT 1 FROM production_tracking_abnormality_label_assignment x
 WHERE x.abnormality_id=a.id AND x.label_id=CAST(? AS UNSIGNED))`,
      query.groupKey,
    );
  else if (query.groupKey === 'unassigned') scope.match('s.id IS NULL');
  else
    scope.match(
      `CAST(s.step_name AS BINARY)=(SELECT CAST(step_name AS BINARY) FROM production_task_step WHERE id=CAST(? AS UNSIGNED))`,
      query.groupKey,
    );
  type Row = Omit<DashboardAbnormalityDetail, 'description'> & {
    resolution: string;
    quantity: number;
    unit: string;
  };
  const source = sourceFor(query);
  const page = await paged<Row>(
    db,
    query,
    `SELECT a.id,c.id cardId,c.card_no cardNo,d.taskId,d.taskNo,s.step_name stepName,
 a.created_at createdAt,a.resolution,a.quantity,d.unit ${source} ${stepJoin} WHERE ${scope.sql}`,
    scope.values,
    'a.created_at DESC,a.id DESC',
    `SELECT COUNT(*) total ${source} ${query.groupBy === 'step' ? stepJoin : ''} WHERE ${scope.sql}`,
  );
  const byId = new Map<string, string[]>();
  if (page.items.length) {
    const rows = await readRows<{ id: string; label: string }>(
      db,
      `SELECT x.abnormality_id id,l.label FROM ${labels}
 WHERE x.abnormality_id IN (${page.items.map(() => 'CAST(? AS UNSIGNED)').join(',')}) ORDER BY x.abnormality_id,x.label_order`,
      page.items.map((row) => row.id),
    );
    for (const row of rows) {
      const tags = byId.get(row.id) ?? [];
      tags.push(row.label);
      byId.set(row.id, tags);
    }
  }
  return {
    ...page,
    items: page.items.map(({ resolution, quantity, unit, ...row }) => ({
      ...row,
      createdAt: beijingWallDateTimeToISOString(row.createdAt),
      description: [
        (resolution === 'scrap' ? '报废' : '返修') + ' ' + quantity + ' ' + unit,
        ...(byId.get(row.id) ?? []),
      ].join(' · '),
    })),
  };
}
