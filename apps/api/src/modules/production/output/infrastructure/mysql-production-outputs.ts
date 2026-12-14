import { productionOutputNo } from '@mes/contracts/production';
import { DatabaseError, withTransaction } from '@mes/database';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { hasProductionOutputInbound } from '../../../inventory/public.js';
import type { TrackingCommandContext } from '../../tracking/core/application/tracking.repository.js';
import {
  ProductionOutputs,
  type ConfirmOutputs,
  type ManualOutput,
  type OutputCandidateQuery,
  type ProductionOutputCandidate,
  type RevokeOutput,
} from '../application/production-outputs.js';
import { outputChanged, outputConflict } from '../domain/production-output.js';
import {
  listOutputCandidates,
  lockSelectedCards,
  readOutputTask,
  type OutputTaskRow,
} from './mysql-output-candidates.js';

interface LockedOutput extends RowDataPacket {
  taskId: string;
  cardId: string | null;
  cardNo: string | null;
  remark: string | null;
  quantity: number;
  status: 'confirmed' | 'revoked';
  version: number;
}

async function recordOutput(
  db: PoolConnection,
  task: OutputTaskRow,
  source: ProductionOutputCandidate | ManualOutput,
  actorId: string,
): Promise<string> {
  const { taskId, productId, productCode, productName, productSpec, unit } = task;
  const { quantity } = source;
  const { cardId, cardNo, trayNo } =
    'cardId' in source ? source : { cardId: null, cardNo: null, trayNo: null };
  const remark = 'remark' in source ? source.remark : null;
  try {
    await db.execute(
      `INSERT INTO production_output
        (task_id, card_id, card_no, product_id, product_code, product_name, product_spec, unit, quantity, remark, confirmed_by)
       VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED))`,
      [
        taskId,
        cardId,
        cardNo,
        productId,
        productCode,
        productName,
        productSpec,
        unit,
        quantity,
        remark,
        actorId,
      ],
    );
  } catch (error) {
    if (cardId && error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY')
      throw outputConflict(`追踪卡 ${cardNo} 已登记产出，请勿重复登记。`);
    throw error;
  }
  const [[{ id }]] = await db.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  if (cardId !== null) {
    await db.execute(
      `UPDATE production_tracking_card SET status = 'completed', version = version + 1
      WHERE id = CAST(? AS UNSIGNED)`,
      [cardId],
    );
  }
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production.output.confirm',
    targetId: id,
    before: null,
    after: {
      taskId,
      cardId,
      cardNo,
      trayNo,
      remark,
      productId,
      productCode,
      productName,
      productSpec,
      quantity,
      unit,
      status: 'confirmed',
      version: 1,
    },
  });
  return id;
}

async function revokeOutput(
  db: PoolConnection,
  outputId: string,
  input: RevokeOutput,
  actorId: string,
) {
  // 任务写入统一先锁任务。再与成品入库按相同顺序锁产出、核对入库明细。
  const [[task]] = await db.execute<RowDataPacket[]>(
    `SELECT t.id FROM production_output o JOIN production_task t ON t.id = o.task_id
      WHERE o.id = CAST(? AS UNSIGNED) FOR UPDATE OF t`,
    [outputId],
  );
  if (!task)
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_OUTPUT_NOT_FOUND',
      '找不到这条产出记录，请刷新后核对。',
    );
  const [[output]] = await db.execute<LockedOutput[]>(
    `SELECT task_id AS taskId, card_id AS cardId, card_no AS cardNo, quantity, remark, status, version
       FROM production_output WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [outputId],
  );
  if (output.version !== input.version) throw outputChanged('产出记录已更新，请刷新后核对。');
  if (output.status !== 'confirmed') throw outputConflict('这条产出已撤销，请刷新后核对。');
  if (await hasProductionOutputInbound(outputId))
    throw outputConflict(
      `产出 ${productionOutputNo(outputId)} 已入库，不能撤销。请在成品入库记录中核对。`,
    );

  if (output.cardId !== null) {
    const [restored] = await db.execute<ResultSetHeader>(
      `UPDATE production_tracking_card SET status = 'in_progress', version = version + 1
      WHERE id = CAST(? AS UNSIGNED) AND task_id = CAST(? AS UNSIGNED) AND status = 'completed' AND quantity = ?`,
      [output.cardId, output.taskId, output.quantity],
    );
    if (restored.affectedRows !== 1)
      throw outputConflict('追踪卡状态或数量与这条产出不符，不能撤销。请核对追踪卡详情。');
  }
  await db.execute(
    `UPDATE production_output SET status = 'revoked', revoked_by = CAST(? AS UNSIGNED),
            revoked_at = NOW(3), revoke_reason = ?, version = version + 1
      WHERE id = CAST(? AS UNSIGNED)`,
    [actorId, input.reason, outputId],
  );
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production.output.revoke',
    targetId: outputId,
    before: output,
    after: {
      ...output,
      status: 'revoked',
      version: output.version + 1,
      revokeReason: input.reason,
    },
  });
  return { id: outputId };
}

export class MysqlProductionOutputs extends ProductionOutputs {
  listCandidates(taskId: string, query: OutputCandidateQuery) {
    return withTransaction((db) => listOutputCandidates(db, taskId, query));
  }

  confirm(taskId: string, input: ConfirmOutputs, context: TrackingCommandContext) {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.output.confirm.v1',
        input: { taskId, ...input },
        decodeResult(value: unknown) {
          if (
            !value ||
            typeof value !== 'object' ||
            !('ids' in value) ||
            !Array.isArray(value.ids) ||
            value.ids.length !== ('cards' in input ? input.cards.length : 1) ||
            !value.ids.every(isDatabaseId)
          )
            throw new Error('产出登记结果无效');
          return { ids: value.ids };
        },
      },
      () =>
        withTransaction(async (db) => {
          const task = await readOutputTask(db, taskId, input.version);
          const sources =
            'cards' in input ? await lockSelectedCards(db, taskId, input.cards) : [input];
          const ids: string[] = [];
          for (const source of sources)
            ids.push(await recordOutput(db, task, source, context.actorId));
          return { ids };
        }),
    );
  }

  revoke(outputId: string, input: RevokeOutput, context: TrackingCommandContext) {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.output.revoke.v1',
        input: { outputId, ...input },
        decodeResult(value: unknown) {
          if (!value || typeof value !== 'object' || !('id' in value) || value.id !== outputId)
            throw new Error('产出撤销结果无效');
          return { id: outputId };
        },
      },
      () => withTransaction((db) => revokeOutput(db, outputId, input, context.actorId)),
    );
  }
}
