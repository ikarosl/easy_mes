import { productionNumberPrefixes, productionOutputNo } from '@mes/contracts/production';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  InventoryPage,
  OutputInboundCandidate,
  OutputInboundSource,
  OutputInboundSearch,
} from '../../../application/stock-queries.js';
import {
  numberFilter,
  searchText,
  trackingCardFilter,
} from '../../../../../common/persistence/mysql-search.js';
import { pageOf } from '../../../infrastructure/queries/stock-page.js';

const outputColumns = `CAST(o.id AS CHAR) AS outputId, CAST(o.task_id AS CHAR) AS taskId,
  t.task_no AS taskNo, CAST(o.card_id AS CHAR) AS cardId, o.card_no AS cardNo, o.remark`;

function outputFilter(term: string | undefined, values: string[]) {
  if (!term) return '';
  const prefix = productionOutputNo('');
  const outputNo = term.toUpperCase();
  if (outputNo.startsWith(prefix)) {
    const id = outputNo.slice(prefix.length);
    if (isDatabaseId(id)) {
      values.push(id);
      return ' AND o.id = CAST(? AS UNSIGNED)';
    }
    return outputNo === prefix ? '' : ' AND FALSE';
  }
  return searchText([`CONCAT('${prefix}', o.id)`], term, values);
}

export function listOutputInboundCandidates(
  query: OutputInboundSearch,
): Promise<InventoryPage<OutputInboundCandidate>> {
  const values: string[] = [];
  const taskJoin = ' JOIN production_task t ON t.id = o.task_id';
  const base = 'FROM production_output o';
  const conditions =
    ` LEFT JOIN inbound_detail d ON d.production_output_id = o.id
    WHERE o.status = 'confirmed' AND d.id IS NULL` +
    outputFilter(query.outputNo, values) +
    numberFilter('t.task_no', productionNumberPrefixes.production_batch, query.taskNo, values) +
    trackingCardFilter('o.card_no', query.cardNo, values) +
    searchText(['o.product_code', 'o.product_name'], query.productKeyword, values);
  const countSql = `SELECT COUNT(*) AS total ${base}${query.taskNo ? taskJoin : ''}${conditions}`;
  const sql = `SELECT ${outputColumns}, CAST(o.product_id AS CHAR) AS productId,
      o.product_code AS productCode, o.product_name AS productName, o.unit, o.quantity,
      o.confirmed_at AS confirmedAt, o.version
    ${base}${taskJoin}${conditions}`;
  return withTransaction(async (db) => {
    const page = await pageOf<OutputInboundCandidate>(
      db,
      sql,
      values,
      'o.confirmed_at DESC, o.id DESC',
      query,
      countSql,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        confirmedAt: beijingWallDateTimeToISOString(row.confirmedAt),
      })),
    };
  });
}

export async function readOutputSources(
  db: PoolConnection,
  orderId: string,
): Promise<Map<string, OutputInboundSource>> {
  const [rows] = await db.execute<(RowDataPacket & OutputInboundSource & { lineId: string })[]>(
    `SELECT CAST(d.id AS CHAR) AS lineId, ${outputColumns}
     FROM inbound_detail d
     JOIN production_output o ON o.id = d.production_output_id
     JOIN production_task t ON t.id = o.task_id
     WHERE d.inbound_id = CAST(? AS UNSIGNED) AND d.is_removed = 0`,
    [orderId],
  );
  return new Map(rows.map(({ lineId, ...source }) => [lineId, source]));
}
