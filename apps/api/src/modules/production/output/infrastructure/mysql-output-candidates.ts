import type { TaskStatus, TrackingCardStatus, WorkOrderType } from '@mes/contracts/production';
import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { trackingTaskNotFound } from '../../tracking/core/domain/tracking.js';
import { cardReadyForOutputSql } from '../../tracking/core/infrastructure/mysql-tracking-output-condition.js';
import type {
  OutputCandidateQuery,
  OutputCard,
  OutputTask,
  ProductionOutputCandidate,
} from '../application/production-outputs.js';
import {
  outputChanged,
  requireOutputTask,
  requireOutputCard,
} from '../domain/production-output.js';

export interface OutputTaskRow extends RowDataPacket, OutputTask {
  taskType: WorkOrderType;
  status: TaskStatus;
  productId: string;
  productSpec: string | null;
}

interface CardRow extends RowDataPacket, ProductionOutputCandidate {
  status: TrackingCardStatus;
  ready: number | string;
}

export async function readOutputTask(db: PoolConnection, taskId: string, expectedVersion?: number) {
  const [[task]] = await db.execute<OutputTaskRow[]>(
    `SELECT id AS taskId, task_no AS taskNo, task_type AS taskType, status, product_id AS productId,
            product_code AS productCode, product_name AS productName, product_spec AS productSpec,
            unit, planned_quantity AS plannedQuantity, version
       FROM production_task WHERE id = CAST(? AS UNSIGNED)${expectedVersion === undefined ? '' : ' FOR UPDATE'}`,
    [taskId],
  );
  if (!task) throw trackingTaskNotFound();
  if (expectedVersion !== undefined && task.version !== expectedVersion)
    throw outputChanged('任务已更新，请刷新后重新核对产品和随卡工序。');
  requireOutputTask(task.taskType, task.status);
  return task;
}

const candidateColumns = `c.id AS cardId, c.card_no AS cardNo, c.version, c.quantity,
  CONCAT('p-', tray.id) AS trayNo`;
const inspectColumns = `${candidateColumns}, c.status, (${cardReadyForOutputSql}) AS ready`;
const candidateFrom = `FROM production_tracking_card c
  LEFT JOIN production_baking_tray tray ON tray.card_id = c.id
  WHERE c.task_id = CAST(? AS UNSIGNED)`;

async function scanCard(db: PoolConnection, taskId: string, scan: string) {
  const trayId = /^p-([1-9][0-9]{0,19})$/iu.exec(scan)?.[1];
  const byTray = isDatabaseId(trayId);
  const [[card]] = await db.execute<CardRow[]>(
    `SELECT ${inspectColumns} ${candidateFrom}
     AND ${byTray ? 'tray.id = CAST(? AS UNSIGNED)' : 'c.card_no = ?'}`,
    [taskId, byTray ? trayId : normalizeTrackingCardNo(scan)],
  );
  if (!card)
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_OUTPUT_CARD_NOT_FOUND',
      byTray
        ? '本任务没有追踪卡绑定这个烤盘。请核对任务，扫追踪卡号或从列表选卡。'
        : '本任务没有这张追踪卡，请核对任务和追踪卡号。',
    );
  requireOutputCard({ ...card, ready: Number(card.ready) === 1 });
  const { cardId, cardNo, version, quantity, trayNo } = card;
  return { cardId, cardNo, version, quantity, trayNo };
}

export async function listOutputCandidates(
  db: PoolConnection,
  taskId: string,
  { page, pageSize, scan }: OutputCandidateQuery,
) {
  const { taskNo, productCode, productName, unit, plannedQuantity, version } = await readOutputTask(
    db,
    taskId,
  );
  const task = {
    taskId,
    taskNo,
    productCode,
    productName,
    unit,
    plannedQuantity,
    version,
    page,
    pageSize,
  };
  if (scan) {
    const card = await scanCard(db, taskId, scan);
    return { ...task, total: 1, items: page === 1 ? [card] : [] };
  }
  const from = `${candidateFrom} AND c.quantity > 0 AND ${cardReadyForOutputSql}`;
  const [[count]] = await db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total ${from}`, [taskId]);
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { ...task, total, items: [] };
  const [items] = await db.query<(RowDataPacket & ProductionOutputCandidate)[]>(
    `SELECT ${candidateColumns} ${from} ORDER BY c.id LIMIT ? OFFSET ?`,
    [taskId, pageSize, (page - 1) * pageSize],
  );
  return { ...task, total, items };
}

/** 任务锁保护随卡工序和报工。烤盘允许单独解绑，需一并锁定当前绑定。 */
export async function lockSelectedCards(
  db: PoolConnection,
  taskId: string,
  selected: OutputCard[],
) {
  const ids = selected.map((card) => card.cardId);
  if (new Set(ids).size !== ids.length)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '同一张追踪卡只能选一次。');
  const [rows] = await db.execute<CardRow[]>(
    `SELECT ${inspectColumns} ${candidateFrom}
       AND c.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
     ORDER BY c.id FOR UPDATE`,
    [taskId, ...ids],
  );
  const cards = new Map(rows.map((card) => [card.cardId, card]));
  return selected.map((item) => {
    const card = cards.get(item.cardId);
    if (!card)
      throw new BusinessRuleError(
        'not-found',
        'PRODUCTION_OUTPUT_CARD_NOT_FOUND',
        '有追踪卡不属于本任务或已不存在，请刷新后重新选盘。',
      );
    requireOutputCard({ ...card, ready: Number(card.ready) === 1 }, item);
    return card;
  });
}
