import { randomUUID } from 'node:crypto';
import { productionOutputNo } from '@mes/contracts/production';
import { outputInboundLimit } from '@mes/contracts/inventory';
import { toBeijingISOString } from '@mes/utils';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  lockProductionOutputsForStock,
  type ProductionOutputForStock,
} from '../../../production/public.js';
import type {
  ConfirmOutputInboundInput,
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import {
  auditStockWrite,
  executeStockWrite,
  insertStockDraft,
  postStockDraft,
} from '../../infrastructure/stock-write.js';
import { prepareStockLines } from '../../infrastructure/stock-write-draft.js';
import {
  invalidStockDraft,
  lockStockDraft,
  sortedStockIds,
} from '../../infrastructure/stock-write-shared.js';
import { findReceivedOutputId } from './queries/output-inbounds.js';

async function lockSelectedOutputs(input: ConfirmOutputInboundInput) {
  if (!input.outputs.length || input.outputs.length > outputInboundLimit) {
    invalidStockDraft(`一次请选择 1 至 ${outputInboundLimit} 笔产出入库。`);
  }
  const versions = new Map(input.outputs.map(({ outputId, version }) => [outputId, version]));
  if (versions.size !== input.outputs.length) invalidStockDraft('同一笔产出不能重复选择。');
  const outputs = await lockProductionOutputsForStock(sortedStockIds(versions.keys()));
  const first = outputs[0];
  for (const output of outputs) {
    if (versions.get(output.id) !== output.version) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_OUTPUT_CHANGED',
        `产出 ${productionOutputNo(output.id)} 已变更，请刷新后重新勾选。`,
      );
    }
    if (output.taskId !== first.taskId) {
      invalidStockDraft('不同任务的产出请分开入库。');
    }
    if (output.productId !== first.productId || output.unit !== first.unit) {
      invalidStockDraft('产品或单位不同的产出请分开入库。');
    }
  }
  return outputs;
}

async function linkOutputLines(
  db: PoolConnection,
  orderId: string,
  outputs: readonly ProductionOutputForStock[],
): Promise<void> {
  const ids = outputs.map(({ id }) => id);
  const receivedId = await findReceivedOutputId(ids);
  if (receivedId) {
    const output = outputs.find(({ id }) => id === receivedId)!;
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_OUTPUT_ALREADY_RECEIVED',
      `产出 ${productionOutputNo(output.id)} 已入库。本次均未入库，请刷新后重新勾选。`,
    );
  }

  // 新单从第 1 行按传入顺序制单。按相同行号关联每笔产出，不能假定自增 ID 连续。
  const cases = ids.map((_, index) => `WHEN ${index + 1} THEN CAST(? AS UNSIGNED)`).join(' ');
  const [linked] = await db.execute<ResultSetHeader>(
    `UPDATE inbound_detail SET production_output_id = CASE line_no ${cases} END
     WHERE inbound_id = CAST(? AS UNSIGNED)`,
    [...ids, orderId],
  );
  if (linked.affectedRows !== ids.length) throw new Error('产出笔数与入库明细行数不一致');
}

export function confirmOutputInbound(
  input: ConfirmOutputInboundInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  const source = 'production_output';
  return executeStockWrite(
    'inventory.production_output_inbound.confirm.v2',
    input,
    context,
    null,
    async (db) => {
      const outputs = await lockSelectedOutputs(input);
      const newBatchKey = randomUUID();
      const receivedAt = toBeijingISOString(Date.now());
      const lines = await prepareStockLines(
        db,
        'inbound',
        'finished_product',
        outputs.map(({ productId, quantity }) => ({
          productId,
          quantity,
          targetMode: 'new',
          newBatchKey,
          receivedAt,
        })),
        [],
        source,
      );
      for (const [index, line] of lines.entries()) {
        const output = outputs[index];
        if (line.code !== output.productCode || line.unit !== output.unit) {
          invalidStockDraft(
            `产出 ${productionOutputNo(output.id)} 的产品编码或单位与档案不一致，请联系生产人员核对。`,
          );
        }
        line.name = output.productName;
      }
      // 制单和记账在同一笔事务内。先取得入库单号，再锁定入库明细，避免不同盘同时锁住同一段空索引。
      const id = await insertStockDraft(
        db,
        'inbound',
        'finished_product',
        source,
        null,
        null,
        context.actorId,
        lines,
      );
      await linkOutputLines(db, id, outputs);
      const order = await lockStockDraft(db, 'inbound', id, 1, source);
      const postings = await postStockDraft(db, 'inbound', order, context.actorId);
      await auditStockWrite(db, 'inbound', source, 'confirm', id, context.actorId, null, postings);
      return id;
    },
  );
}
