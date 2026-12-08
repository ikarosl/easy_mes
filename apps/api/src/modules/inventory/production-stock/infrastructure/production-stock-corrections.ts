import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  lockTaskMaterialDemandsForStock,
  recordTaskMaterialIssue,
} from '../../../production/public.js';
import { assertUnreservedStock, readMaterialAllocationsForIssue } from '../../allocation/public.js';
import { invalidStockDraft, type StockLineRow } from '../../infrastructure/stock-write-shared.js';
import { lockProductionStockBatches } from './queries/production-issue-sources.js';
import {
  lockOriginalIssueDetails,
  readCurrentReturnSources,
} from './queries/production-stock-queries.js';

type ProductionStockSource = 'production_issue' | 'production_return';
type ValidateProductionStockCorrection = (
  line: StockLineRow,
  quantityChange: number,
) => Promise<((actorId: string) => Promise<void>) | undefined>;

interface CorrectionSource extends RowDataPacket {
  originalIssueDetailId: string;
  batchId: string;
  taskId: string;
  demandId: string;
  allocationId: string;
}

async function readCorrectionSource(
  db: PoolConnection,
  sourceType: ProductionStockSource,
  orderId: string,
  lineId: string,
): Promise<CorrectionSource | undefined> {
  const selectedReturn =
    sourceType === 'production_return'
      ? `JOIN inbound_detail returned ON returned.original_issue_detail_id = issued.id
           AND returned.batch_id = issued.batch_id AND returned.is_removed = 0
         JOIN inbound_order return_order ON return_order.id = returned.inbound_id
           AND return_order.source_type = 'production_return'`
      : '';
  const selected = sourceType === 'production_issue' ? 'issued' : 'returned';
  const orderColumn = sourceType === 'production_issue' ? 'outbound_id' : 'inbound_id';
  const [[source]] = await db.execute<CorrectionSource[]>(
    `SELECT CAST(issued.id AS CHAR) AS originalIssueDetailId, CAST(issued.batch_id AS CHAR) AS batchId,
       CAST(issued.production_task_id AS CHAR) AS taskId, CAST(a.demand_id AS CHAR) AS demandId,
       CAST(a.id AS CHAR) AS allocationId
     FROM outbound_detail issued
     JOIN outbound_order issue_order ON issue_order.id = issued.outbound_id
       AND issue_order.source_type = 'production_issue'
     JOIN inventory_material_allocation a ON a.id = issued.material_allocation_id
       AND a.batch_id = issued.batch_id
     ${selectedReturn}
     WHERE ${selected}.${orderColumn} = CAST(? AS UNSIGNED) AND ${selected}.id = CAST(? AS UNSIGNED)
       AND issued.is_removed = 0 AND issued.production_task_id IS NOT NULL`,
    [orderId, lineId],
  );
  return source;
}

/** 先锁任务、需求和原领料行，与退料及任务收尾串行，再由总账锁定原单并核对版本。 */
export async function prepareProductionStockCorrection(
  db: PoolConnection,
  sourceType: ProductionStockSource,
  orderId: string,
  lineId: string,
): Promise<ValidateProductionStockCorrection> {
  const source = await readCorrectionSource(db, sourceType, orderId, lineId);
  if (!source) return async () => invalidStockDraft('生产明细缺少有效的原领料来源，请核对单据。');

  const issue = sourceType === 'production_issue';
  const task = await lockTaskMaterialDemandsForStock(source.taskId, issue ? [source.demandId] : []);
  await lockOriginalIssueDetails(db, [source.originalIssueDetailId]);

  return async (line, quantityChange) => {
    const sourceMatches = issue
      ? line.id === source.originalIssueDetailId &&
        line.materialAllocationId === source.allocationId &&
        line.productionTaskId === source.taskId
      : line.originalIssueDetailId === source.originalIssueDetailId;
    if (!sourceMatches || line.batchId !== source.batchId) {
      invalidStockDraft('生产明细与原领料来源不一致，请刷新后核对单据。');
    }

    await lockProductionStockBatches(db, [source.batchId]);
    const sources = await readCurrentReturnSources(db, [source.originalIssueDetailId]);
    const original = sources.get(source.originalIssueDetailId);
    const returnableChange = issue ? quantityChange : -quantityChange;
    if (!original || original.availableQuantity + BigInt(returnableChange) < 0n) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_RETURN_QUANTITY_EXCEEDED',
        '更正后原领料不足以覆盖已退数量和待确认退料，请核对相关单据。',
      );
    }

    if (!issue) return;
    const demand = task.demands.get(source.demandId)!;
    const issuedQuantity = demand.issuedQuantity + quantityChange;
    if (issuedQuantity < 0 || issuedQuantity > demand.requestedQuantity) {
      throw new BusinessRuleError(
        'conflict',
        'TASK_MATERIAL_ISSUE_LIMIT',
        '更正后领料数量超过任务需求范围，请核对数量。',
      );
    }
    await validateIssueCorrectionAllocation(db, source, quantityChange);

    return async (actorId) => {
      await recordTaskMaterialIssue(source.taskId, source.demandId, quantityChange, actorId, {
        correction: true,
      });
    };
  };
}

async function validateIssueCorrectionAllocation(
  db: PoolConnection,
  source: CorrectionSource,
  quantityChange: number,
) {
  const allocations = await readMaterialAllocationsForIssue(db, [source.allocationId]);
  const allocation = allocations.get(source.allocationId);
  if (!allocation || allocation.issuedQuantity + quantityChange < 0) issueCorrectionExceeded();
  if (quantityChange <= 0) return;

  const closed = allocation.demandStatus === 'closed';
  const remaining = closed
    ? allocation.allocatedQuantity - allocation.releasedQuantity - allocation.issuedQuantity
    : allocation.reservedQuantity;
  if (quantityChange + allocation.pendingQuantity > remaining) issueCorrectionExceeded();
  if (closed) await assertUnreservedStock(db, source.batchId, quantityChange);
}

function issueCorrectionExceeded(): never {
  throw new BusinessRuleError(
    'conflict',
    'PRODUCTION_ISSUE_QUANTITY_EXCEEDED',
    '更正数量超过原分配剩余可记账量，请核对该笔分配及待确认领料单。',
  );
}
