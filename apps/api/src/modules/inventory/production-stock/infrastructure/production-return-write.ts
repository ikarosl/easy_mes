import type { ResultSetHeader } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { lockTaskMaterialDemandsForStock } from '../../../production/public.js';
import type {
  StockCancelInput,
  StockVersionInput,
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import {
  auditStockWrite,
  cancelStockDraft,
  executeStockWrite,
  insertStockDraft,
  postStockDraft,
} from '../../infrastructure/stock-write.js';
import { cleanStockText, prepareStockLines } from '../../infrastructure/stock-write-draft.js';
import { lockStockDraft, type StockLineRow } from '../../infrastructure/stock-write-shared.js';
import type { ProductionReturnInput } from '../application/production-stock.repository.js';
import { lockProductionStockBatches } from './queries/production-issue-sources.js';
import {
  lockOriginalIssueDetails,
  readCurrentReturnSources,
} from './queries/production-stock-queries.js';
import {
  productionDraftLines,
  validateProductionDraftIds,
} from './production-stock-write-shared.js';

const sourceType = 'production_return';
const direction = 'inbound';

export function createProductionReturn(
  input: ProductionReturnInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_return.create.v1',
    input,
    context,
    null,
    async (db) => {
      const ids = input.lines.map((line) => line.originalIssueDetailId);
      validateProductionDraftIds(input.taskId, ids, '原领料明细');
      await lockTaskMaterialDemandsForStock(input.taskId, []);
      const batchIds = await lockOriginalIssueDetails(db, ids);
      await lockProductionStockBatches(db, batchIds);
      const { sources } = await readCurrentReturnSources(db, ids);
      const selected = input.lines.map((line) => {
        const source = sources.get(line.originalIssueDetailId);
        if (!source || source.taskId !== input.taskId) {
          throw new BusinessRuleError(
            'conflict',
            'PRODUCTION_RETURN_SOURCE_UNAVAILABLE',
            '所选明细须属于本任务已确认的生产领料单，请刷新候选。',
          );
        }
        if (BigInt(line.quantity) > source.availableQuantity) returnQuantityExceeded();
        return source;
      });
      const lines = await prepareStockLines(
        db,
        direction,
        'material',
        input.lines.map((line, index) => ({
          materialVariantId: selected[index].materialVariantId,
          batchId: selected[index].batchId,
          targetMode: 'existing',
          quantity: line.quantity,
          remark: line.remark,
        })),
        [],
        sourceType,
      );
      const id = await insertStockDraft(
        db,
        direction,
        'material',
        sourceType,
        null,
        cleanStockText(input.remark, '单据备注'),
        context.actorId,
        lines.map((line, index) => ({ ...line, name: selected[index].name })),
      );
      for (const [index, originalIssueDetailId] of ids.entries()) {
        const [saved] = await db.execute<ResultSetHeader>(
          `UPDATE inbound_detail SET original_issue_detail_id = CAST(? AS UNSIGNED)
          WHERE inbound_id = CAST(? AS UNSIGNED) AND line_no = ?`,
          [originalIssueDetailId, id, index + 1],
        );
        if (saved.affectedRows !== 1) throw new Error('未保存退料明细的原领料来源');
      }
      await auditStockWrite(db, direction, sourceType, 'create', id, context.actorId, null);
      return id;
    },
  );
}

export function confirmProductionReturn(
  id: string,
  input: StockVersionInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_return.confirm.v1',
    input,
    context,
    id,
    async (db) => {
      const before = await lockStockDraft(db, direction, id, input.version, sourceType);
      const lines = productionDraftLines(before);
      const originalIds = pendingReturnOriginalIds(lines);
      const batchIds = await lockOriginalIssueDetails(db, originalIds);
      await lockProductionStockBatches(db, batchIds);
      const { sources } = await readCurrentReturnSources(db, originalIds);
      const taskIds = new Set<string>();
      for (const line of lines) {
        const source = sources.get(line.originalIssueDetailId!);
        if (
          !source ||
          line.batchId !== source.batchId ||
          line.materialVariantId !== source.materialVariantId ||
          line.code !== source.code ||
          line.unit !== source.unit
        ) {
          throw new BusinessRuleError(
            'conflict',
            'PRODUCTION_RETURN_SOURCE_UNAVAILABLE',
            '退料明细与原领料不一致，请核对来源。',
          );
        }
        taskIds.add(source.taskId);
        // 保存单据已占用本次退料数量。确认时核对全部占用，已办额度只结转一次。
        if (source.availableQuantity < 0n) returnQuantityExceeded();
      }
      if (taskIds.size !== 1) throw new Error('同一退料单的来源须属于一张任务');
      const postings = await postStockDraft(db, direction, before, context.actorId);
      await auditStockWrite(
        db,
        direction,
        sourceType,
        'confirm',
        id,
        context.actorId,
        before,
        postings,
      );
      return id;
    },
  );
}

export function cancelProductionReturn(
  id: string,
  input: StockCancelInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_return.cancel.v1',
    input,
    context,
    id,
    async (db) => {
      const before = await lockStockDraft(db, direction, id, input.version, sourceType);
      const originalIds = pendingReturnOriginalIds(productionDraftLines(before));
      await lockOriginalIssueDetails(db, originalIds);
      const reason = cleanStockText(input.reason, '取消原因', true);
      await cancelStockDraft(db, direction, before, reason, context.actorId);
      await auditStockWrite(db, direction, sourceType, 'cancel', id, context.actorId, before);
      return id;
    },
  );
}

function pendingReturnOriginalIds(lines: StockLineRow[]) {
  const ids = lines.map((line) => {
    if (line.originalIssueDetailId === null) throw new Error('生产退料单缺少原领料明细');
    return line.originalIssueDetailId;
  });
  if (new Set(ids).size !== ids.length) throw new Error('同一原领料明细在本单重复');
  return ids;
}

function returnQuantityExceeded(): never {
  throw new BusinessRuleError(
    'conflict',
    'PRODUCTION_RETURN_QUANTITY_EXCEEDED',
    '退料数量超过原领料明细剩余可退量，请刷新后核对已退和待确认退料。',
  );
}
