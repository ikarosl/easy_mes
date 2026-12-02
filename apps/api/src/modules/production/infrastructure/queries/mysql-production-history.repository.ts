import {
  taskHistoryActions,
  trackingMarkAuditActions,
  trackingScrapCorrectionAuditAction,
  workOrderHistoryActions,
} from '@mes/contracts/production';
import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import {
  ProductionHistoryRepository,
  type ProductionHistoryRecord,
  type ProductionHistoryTarget,
} from '../../application/ports/production-history.repository.js';
import type {
  WorkOrderPage,
  WorkOrderPagination,
} from '../../application/ports/work-order.repository.js';

interface HistoryRow extends RowDataPacket {
  id: string;
  action: string;
  actor_id: string;
  created_at: string;
  before_data: string | null;
  after_data: string;
}

const historySources = {
  'work-order': { table: 'production_work_order', actions: Object.keys(workOrderHistoryActions) },
  task: { table: 'production_task', actions: Object.keys(taskHistoryActions) },
  'tracking-item-mark': {
    table: 'production_tracking_item_mark',
    actions: Object.values(trackingMarkAuditActions),
  },
  'tracking-scrap': {
    table: 'production_tracking_abnormality',
    actions: [trackingScrapCorrectionAuditAction],
  },
};

@Injectable()
export class MysqlProductionHistoryRepository extends ProductionHistoryRepository {
  list(
    target: ProductionHistoryTarget,
    id: string,
    { page, pageSize }: WorkOrderPagination,
  ): Promise<WorkOrderPage<ProductionHistoryRecord> | null> {
    const { table, actions } = historySources[typeof target === 'string' ? target : target.kind];
    const placeholders = actions.map(() => '?').join(', ');
    // 先用联合索引匹配，再按字节核对编码，避免排序规则忽略大小写或重音差异。
    const where = `WHERE target_id = CAST(? AS UNSIGNED) AND action IN (${placeholders})
      AND CAST(action AS BINARY) IN (${placeholders})`;
    const parameters = [id, ...actions, ...actions];

    return withTransaction(async (connection) => {
      const [[record]] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM ${table} WHERE id = CAST(? AS UNSIGNED)${
          typeof target === 'string'
            ? ''
            : " AND card_id = CAST(? AS UNSIGNED) AND resolution = 'scrap'"
        }`,
        typeof target === 'string' ? [id] : [id, target.cardId],
      );
      if (!record) return null;

      const [[count]] = await connection.execute<(RowDataPacket & { total: string })[]>(
        `SELECT COUNT(*) AS total FROM operation_log ${where}`,
        parameters,
      );
      const total = Number(count.total);
      if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

      const [rows] = await connection.execute<HistoryRow[]>(
        `SELECT id, actor_id, action, created_at,
                CAST(before_data AS CHAR CHARACTER SET utf8mb4) AS before_data,
                CAST(after_data AS CHAR CHARACTER SET utf8mb4) AS after_data
         FROM operation_log
         ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...parameters, pageSize, (page - 1) * pageSize],
      );
      const items = rows.map((row) => ({
        id: String(row.id),
        action: row.action,
        actorId: String(row.actor_id),
        createdAt: beijingWallDateTimeToISOString(row.created_at),
        beforeData: row.before_data,
        afterData: row.after_data,
      }));
      return { items, total, page, pageSize };
    });
  }
}
