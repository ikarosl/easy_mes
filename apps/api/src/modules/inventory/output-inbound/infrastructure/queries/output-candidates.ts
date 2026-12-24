import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  InventoryPage,
  OutputInboundCandidate,
  OutputInboundSource,
  StockSearch,
} from '../../../application/stock-queries.js';
import { searchText } from '../../../../../common/persistence/mysql-search.js';
import { pageOf } from '../../../infrastructure/queries/stock-page.js';

const outputColumns = `CAST(o.id AS CHAR) AS outputId, CAST(o.task_id AS CHAR) AS taskId,
  t.task_no AS taskNo, CAST(o.card_id AS CHAR) AS cardId, o.card_no AS cardNo, o.remark`;

export function listOutputInboundCandidates(
  query: StockSearch,
): Promise<InventoryPage<OutputInboundCandidate>> {
  const values: string[] = [];
  const keyword = searchText(
    ["CONCAT('CC', o.id)", 't.task_no', 'o.card_no', 'o.product_code', 'o.product_name'],
    query.keyword,
    values,
  );
  const sql = `SELECT ${outputColumns}, CAST(o.product_id AS CHAR) AS productId,
      o.product_code AS productCode, o.product_name AS productName, o.unit, o.quantity,
      o.confirmed_at AS confirmedAt, o.version
    FROM production_output o
    JOIN production_task t ON t.id = o.task_id
    LEFT JOIN inbound_detail d ON d.production_output_id = o.id
    WHERE o.status = 'confirmed' AND d.id IS NULL${keyword}`;
  return withTransaction(async (db) => {
    const page = await pageOf<OutputInboundCandidate>(
      db,
      sql,
      values,
      'o.confirmed_at DESC, o.id DESC',
      query,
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
