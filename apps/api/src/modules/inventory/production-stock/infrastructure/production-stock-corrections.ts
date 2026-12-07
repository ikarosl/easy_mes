import type { InventoryDirection } from '@mes/contracts/inventory';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  lockTaskMaterialDemandsForStock,
  recordTaskMaterialIssue,
} from '../../../production/public.js';
import { assertUnreservedStock, readMaterialAllocationsForIssue } from '../../allocation/public.js';
import {
  invalidStockDraft,
  sortedStockIds,
  type StockOrderSnapshot,
} from '../../infrastructure/stock-write-shared.js';
import { lockProductionStockBatches } from './queries/production-issue-sources.js';
import {
  lockOriginalIssueDetails,
  readCurrentReturnSources,
} from './queries/production-stock-queries.js';

interface CorrectionSource extends RowDataPacket {
  originalTransactionId: string;
  originalIssueDetailId: string;
  batchId: string;
}

interface IssueCorrectionSource extends CorrectionSource {
  taskId: string;
  demandId: string;
  allocationId: string;
}

interface IssueDemandChange {
  taskId: string;
  demandId: string;
  quantityChange: number;
}

function addQuantity(quantities: Map<string, number>, id: string, quantity: number) {
  quantities.set(id, (quantities.get(id) ?? 0) + quantity);
}

async function readCorrectionSources(
  db: PoolConnection,
  sourceType: 'production_issue' | 'production_return',
  ids: readonly string[],
): Promise<CorrectionSource[]> {
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const table = sourceType === 'production_issue' ? 'outbound' : 'inbound';
  const issue = sourceType === 'production_issue';
  const [sources] = await db.execute<CorrectionSource[]>(
    `SELECT CAST(origin.id AS CHAR) AS originalTransactionId,
       CAST(${issue ? 'line.id' : 'line.original_issue_detail_id'} AS CHAR) AS originalIssueDetailId,
       CAST(line.batch_id AS CHAR) AS batchId
       ${
         issue
           ? `, CAST(line.production_task_id AS CHAR) AS taskId,
         CAST(a.demand_id AS CHAR) AS demandId, CAST(a.id AS CHAR) AS allocationId`
           : ''
       }
       FROM inventory_transaction origin
       JOIN ${table}_detail line ON line.id = origin.detail_id
       JOIN ${table}_order doc ON doc.id = line.${table}_id
       ${issue ? 'JOIN inventory_material_allocation a ON a.id = line.material_allocation_id AND a.batch_id = line.batch_id' : ''}
      WHERE origin.id IN (${placeholders}) AND origin.detail_type = '${table}_detail'
        AND origin.batch_id = line.batch_id AND origin.stock_status = 'available'
        AND doc.source_type = ? AND doc.status = 'completed'
        AND line.is_removed = 0 AND line.corrects_transaction_id IS NULL
        AND ${issue ? 'line.production_task_id' : 'line.original_issue_detail_id'} IS NOT NULL
      FOR SHARE OF doc`,
    [...ids, sourceType],
  );
  if (sources.length !== ids.length)
    invalidStockDraft('请选择有效的原领料或退料流水，不要选择历次更正。');
  return sources;
}

async function lockCorrectionDemands(
  sources: readonly IssueCorrectionSource[],
  quantities: ReadonlyMap<string, number>,
) {
  const byTask = new Map<string, Map<string, number>>();
  for (const source of sources) {
    let demands = byTask.get(source.taskId);
    if (!demands) {
      demands = new Map();
      byTask.set(source.taskId, demands);
    }
    addQuantity(demands, source.demandId, quantities.get(source.originalTransactionId)!);
  }
  const changes: IssueDemandChange[] = [];
  for (const taskId of sortedStockIds(byTask.keys())) {
    const demandChanges = byTask.get(taskId)!;
    const demandIds = sortedStockIds(demandChanges.keys());
    const task = await lockTaskMaterialDemandsForStock(taskId, demandIds);
    for (const demandId of demandIds) {
      const quantityChange = demandChanges.get(demandId)!;
      const demand = task.demands.get(demandId)!;
      const correctedQuantity = demand.issuedQuantity + quantityChange;
      if (correctedQuantity < 0 || correctedQuantity > demand.requestedQuantity) {
        throw new BusinessRuleError(
          'conflict',
          'TASK_MATERIAL_ISSUE_LIMIT',
          '更正后领料数量超过任务需求范围，请核对数量。',
        );
      }
      changes.push({ taskId, demandId, quantityChange });
    }
  }
  return changes;
}

async function validateIssueCorrectionAllocations(
  db: PoolConnection,
  sources: readonly IssueCorrectionSource[],
  quantities: ReadonlyMap<string, number>,
) {
  const totals = new Map<string, number>();
  for (const source of sources) {
    addQuantity(totals, source.allocationId, quantities.get(source.originalTransactionId)!);
  }
  const allocations = await readMaterialAllocationsForIssue(db, sortedStockIds(totals.keys()));
  const unreservedByBatch = new Map<string, number>();
  for (const [id, quantity] of totals) {
    const allocation = allocations.get(id);
    if (!allocation || allocation.issuedQuantity + quantity < 0) issueCorrectionQuantityExceeded();
    if (quantity <= 0) continue;

    const closed = allocation.demandStatus === 'closed';
    // 已关闭需求只可更正原单，原分配未释放的差额仍是历史记账上限。
    const available = closed
      ? allocation.allocatedQuantity - allocation.releasedQuantity - allocation.issuedQuantity
      : allocation.reservedQuantity;
    if (quantity + allocation.pendingQuantity > available) issueCorrectionQuantityExceeded();

    // 仍有效的预留与对应的更正出库一起减少。已关闭需求补记使用批次未占用库存。
    addQuantity(unreservedByBatch, allocation.batchId, closed ? quantity : 0);
  }
  for (const batchId of sortedStockIds(unreservedByBatch.keys())) {
    await assertUnreservedStock(db, batchId, unreservedByBatch.get(batchId)!);
  }
}

function issueCorrectionQuantityExceeded(): never {
  throw new BusinessRuleError(
    'conflict',
    'PRODUCTION_ISSUE_QUANTITY_EXCEEDED',
    '更正数量超过原分配剩余可记账量，请核对该笔分配及待确认领料单。',
  );
}

/** 过账前锁住原领料行并核对可退余额。领料差额过账后同步需求履约。 */
export async function validateProductionStockCorrections(
  db: PoolConnection,
  direction: InventoryDirection,
  before: StockOrderSnapshot,
): Promise<((actorId: string) => Promise<void>) | undefined> {
  const { sourceType } = before.order;
  if (sourceType !== 'production_issue' && sourceType !== 'production_return') return;
  const stockSign = direction === 'inbound' ? 1 : -1;
  const sourceSign = sourceType === 'production_issue' ? -1 : 1;
  const quantities = new Map<string, number>();
  for (const line of before.lines) {
    if (line.isRemoved !== 0) continue;
    if (line.correctsTransactionId === null) invalidStockDraft('请选择数量更正对应的原流水');
    addQuantity(quantities, line.correctsTransactionId, sourceSign * stockSign * line.quantity);
  }
  const ids = sortedStockIds(quantities.keys());
  if (!ids.length) invalidStockDraft('库存数量更正须包含有效明细');
  const sources = await readCorrectionSources(db, sourceType, ids);
  const sourcesByTransaction = new Map(
    sources.map((source) => [source.originalTransactionId, source]),
  );
  for (const line of before.lines) {
    if (
      line.isRemoved === 0 &&
      sourcesByTransaction.get(line.correctsTransactionId!)?.batchId !== line.batchId
    ) {
      invalidStockDraft('库存更正必须使用原流水批次');
    }
  }
  const issueSources =
    sourceType === 'production_issue' ? (sources as IssueCorrectionSource[]) : [];
  const demandChanges = await lockCorrectionDemands(issueSources, quantities);

  const originalIssueIds = sortedStockIds(sources.map((source) => source.originalIssueDetailId));
  const batchIds = await lockOriginalIssueDetails(db, originalIssueIds);
  await lockProductionStockBatches(db, batchIds);
  if (issueSources.length) {
    await validateIssueCorrectionAllocations(db, issueSources, quantities);
  }
  const remainingChanges = new Map<string, number>();
  for (const source of sources) {
    const effect = quantities.get(source.originalTransactionId)!;
    addQuantity(
      remainingChanges,
      source.originalIssueDetailId,
      sourceType === 'production_issue' ? effect : -effect,
    );
  }
  const { sources: originalIssues, returnedByTransaction } = await readCurrentReturnSources(
    db,
    originalIssueIds,
  );
  if (sourceType === 'production_return') {
    for (const [transactionId, quantityChange] of quantities) {
      const returned = returnedByTransaction.get(transactionId);
      if (returned === undefined || returned + BigInt(quantityChange) < 0n) {
        throw new BusinessRuleError(
          'conflict',
          'STOCK_CORRECTION_LIMIT',
          '本单累计更正超过原退料流水的剩余可冲减数量，请核对历次更正。',
        );
      }
    }
  }
  for (const [detailId, quantityChange] of remainingChanges) {
    const original = originalIssues.get(detailId);
    if (!original || original.availableQuantity + BigInt(quantityChange) < 0n) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_RETURN_QUANTITY_EXCEEDED',
        '更正后原领料不足以覆盖已退数量和待确认退料，请核对相关单据。',
      );
    }
  }

  if (!demandChanges.length) return;
  return async (actorId) => {
    for (const { taskId, demandId, quantityChange } of demandChanges) {
      await recordTaskMaterialIssue(taskId, demandId, quantityChange, actorId, {
        correction: true,
      });
    }
  };
}
