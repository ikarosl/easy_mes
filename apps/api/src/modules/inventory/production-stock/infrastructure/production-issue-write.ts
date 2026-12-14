import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  lockTaskMaterialDemandsForStock,
  recordTaskMaterialIssue,
} from '../../../production/public.js';
import {
  markMaterialAllocationsIssued,
  readMaterialAllocationsForIssue,
} from '../../allocation/public.js';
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
import { lockStockDraft } from '../../infrastructure/stock-write-shared.js';
import type { ProductionIssueInput } from '../application/production-stock.repository.js';
import {
  lockProductionStockBatches,
  readIssueAllocationReferences,
  readPendingIssueTaskId,
} from './queries/production-issue-sources.js';
import {
  productionDraftLines,
  validateProductionDraftIds,
} from './production-stock-write-shared.js';

const sourceType = 'production_issue';
const direction = 'outbound';

type IssueTask = Awaited<ReturnType<typeof lockTaskMaterialDemandsForStock>>;
type IssueAllocations = Awaited<ReturnType<typeof readIssueAllocationReferences>>;
interface IssueLine {
  allocationId: string;
  quantity: number;
}

export function createProductionIssue(
  input: ProductionIssueInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_issue.create.v1',
    input,
    context,
    null,
    async (db) => {
      const ids = input.lines.map((line) => line.allocationId);
      validateProductionDraftIds(input.taskId, ids, '分配');
      const references = await readAllocationReferences(db, ids);
      const task = await lockIssueDemands(input.taskId, references);
      const requestedLines = input.lines.map(({ allocationId, remark }) => {
        const reference = references.get(allocationId)!;
        return {
          allocationId,
          materialVariantId: task.demands.get(reference.demandId)!.materialVariantId,
          batchId: reference.batchId,
          quantity: reference.allocatedQuantity,
          remark,
        };
      });
      const lines = await prepareStockLines(
        db,
        direction,
        'material',
        requestedLines,
        [],
        sourceType,
      );
      const quantities = await readMaterialAllocationsForIssue(db, ids);
      verifyIssueQuantities(requestedLines, task, references, quantities, null);
      const id = await insertStockDraft(
        db,
        direction,
        'material',
        sourceType,
        null,
        cleanStockText(input.remark, '单据备注'),
        context.actorId,
        lines,
      );

      for (const [index, allocationId] of ids.entries()) {
        const [saved] = await db.execute<ResultSetHeader>(
          `UPDATE outbound_detail
         SET material_allocation_id = CAST(? AS UNSIGNED), production_task_id = CAST(? AS UNSIGNED),
             production_work_order_id = CAST(? AS UNSIGNED), production_product_id = CAST(? AS UNSIGNED)
         WHERE outbound_id = CAST(? AS UNSIGNED) AND line_no = ?`,
          [allocationId, task.taskId, task.workOrderId, task.productId, id, index + 1],
        );
        if (saved.affectedRows !== 1) throw new Error('未保存领料明细的生产来源');
      }
      await auditStockWrite(db, direction, sourceType, 'create', id, context.actorId, null);
      return id;
    },
  );
}

export function confirmProductionIssue(
  id: string,
  input: StockVersionInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_issue.confirm.v1',
    input,
    context,
    id,
    async (db) => {
      const taskId = await lockIssueTaskForOrder(db, id);
      const before = await lockStockDraft(db, direction, id, input.version, sourceType);
      const lines = productionDraftLines(before).map((line) => {
        if (!line.materialAllocationId || line.productionTaskId !== taskId)
          issueSourceUnavailable();
        return { ...line, allocationId: line.materialAllocationId };
      });
      if (taskId === undefined) issueSourceUnavailable();
      const ids = lines.map((line) => line.allocationId);
      validateProductionDraftIds(taskId, ids, '分配');
      const references = await readAllocationReferences(db, ids);
      const task = await lockIssueDemands(taskId, references);
      for (const line of lines) {
        const reference = references.get(line.allocationId)!;
        if (
          line.productionWorkOrderId !== task.workOrderId ||
          line.productionProductId !== task.productId ||
          line.batchId !== reference.batchId ||
          line.materialVariantId !== task.demands.get(reference.demandId)!.materialVariantId
        )
          issueSourceUnavailable();
      }

      await lockProductionStockBatches(
        db,
        [...references.values()].map((row) => row.batchId),
      );
      const quantities = await readMaterialAllocationsForIssue(db, ids);
      const totals = verifyIssueQuantities(lines, task, references, quantities, id);
      const postings = await postStockDraft(db, direction, before, context.actorId);
      await markMaterialAllocationsIssued(db, ids);
      for (const [demandId, quantity] of totals) {
        await recordTaskMaterialIssue(task.taskId, demandId, quantity, context.actorId);
      }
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

export function cancelProductionIssue(
  id: string,
  input: StockCancelInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(
    'inventory.production_issue.cancel.v1',
    input,
    context,
    id,
    async (db) => {
      await lockIssueTaskForOrder(db, id);
      const before = await lockStockDraft(db, direction, id, input.version, sourceType);
      productionDraftLines(before);
      const reason = cleanStockText(input.reason, '取消原因', true);
      await cancelStockDraft(db, direction, before, reason, context.actorId);
      await auditStockWrite(db, direction, sourceType, 'cancel', id, context.actorId, before);
      return id;
    },
  );
}

async function lockIssueTaskForOrder(db: PoolConnection, orderId: string) {
  // 单据的任务快照保存后固定。先锁任务，使任务收尾和该单确认或取消串行。
  const taskId = await readPendingIssueTaskId(db, orderId);
  if (taskId !== undefined) await lockTaskMaterialDemandsForStock(taskId, []);
  return taskId;
}

async function readAllocationReferences(db: PoolConnection, ids: readonly string[]) {
  const references = await readIssueAllocationReferences(db, ids);
  if (references.size !== ids.length) issueSourceUnavailable();
  return references;
}

async function lockIssueDemands(taskId: string, references: IssueAllocations): Promise<IssueTask> {
  const task = await lockTaskMaterialDemandsForStock(
    taskId,
    [...references.values()].map((line) => line.demandId),
  );
  if (
    (task.status !== 'pending' && task.status !== 'doing') ||
    [...task.demands.values()].some(
      (demand) => demand.status !== 'open' || demand.requestedForProductId !== task.productId,
    )
  ) {
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_ISSUE_TASK_UNAVAILABLE',
      '任务或用料需求已变化，请刷新后选择可办理领料的分配。',
    );
  }
  return task;
}

function verifyIssueQuantities(
  lines: readonly IssueLine[],
  task: IssueTask,
  references: IssueAllocations,
  quantities: Awaited<ReturnType<typeof readMaterialAllocationsForIssue>>,
  pendingOrderId: string | null,
) {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const reference = references.get(line.allocationId)!;
    const allocation = quantities.get(line.allocationId);
    if (!allocation || allocation.status !== 'allocated') issueSourceUnavailable();
    if (pendingOrderId === null && allocation.pendingOrderId !== null) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_ISSUE_ALLOCATION_PENDING',
        `这笔分配已列入待确认的领料单 ${allocation.pendingOrderNo}，不能重复开单。请仓管员核对原单。已按单发料的，在原单确认领料出库。整单未发料且开错单的，等仓管员取消原单后再重开。`,
      );
    }
    if (allocation.pendingOrderId !== pendingOrderId) issueSourceUnavailable();
    if (line.quantity !== allocation.allocatedQuantity) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_ISSUE_QUANTITY_MUST_MATCH_ALLOCATION',
        '领料数量须等于整笔分配数量，请刷新后核对。',
      );
    }
    const demandTotal = (totals.get(reference.demandId) ?? 0) + line.quantity;
    const demand = task.demands.get(reference.demandId)!;
    if (demandTotal > demand.requestedQuantity - demand.issuedQuantity) {
      throw new BusinessRuleError(
        'conflict',
        'TASK_MATERIAL_ISSUE_LIMIT',
        '领料数量超过本行需求未领取量，请核对数量。',
      );
    }
    totals.set(reference.demandId, demandTotal);
  }
  return totals;
}

function issueSourceUnavailable(): never {
  throw new BusinessRuleError(
    'conflict',
    'PRODUCTION_ISSUE_SOURCE_UNAVAILABLE',
    '领料明细的任务、分配或批次已变化，请刷新后核对。',
  );
}
