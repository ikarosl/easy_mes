import { inventoryMaxLines, inventoryMaxQuantity } from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { lockTaskMaterialDemandsForStock } from '../../../production/public.js';
import { lockStockItems } from '../../../product/public.js';
import { lastStockInsertId, sortedStockIds } from '../../infrastructure/stock-write-shared.js';
import type {
  AllocateMaterial,
  MaterialAllocationContext,
  ReleaseMaterialAllocation,
} from '../application/material-allocation.repository.js';
import {
  readCurrentAvailableStock,
  readCurrentBatchReservedQuantity,
  readMaterialAllocationsForIssue,
  readMaterialDemandAllocations,
} from './mysql-material-allocation-facts.js';

interface AllocationBatchRow extends RowDataPacket {
  batchCode: string;
  materialVariantId: string | null;
  productId: string | null;
  unit: string;
  status: string;
}

async function lockBatch(db: PoolConnection, batchId: string): Promise<AllocationBatchRow> {
  const [[row]] = await db.execute<AllocationBatchRow[]>(
    `SELECT batch_code AS batchCode, CAST(material_variant_id AS CHAR) AS materialVariantId,
            CAST(product_id AS CHAR) AS productId, unit_snapshot AS unit, batch_status AS status
       FROM item_batch WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [batchId],
  );
  if (!row)
    throw new BusinessRuleError(
      'not-found',
      'STOCK_BATCH_UNAVAILABLE',
      '库存批次不存在，请刷新后重新选择。',
    );
  return row;
}

function requireQuantity(quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > inventoryMaxQuantity) {
    throw new BusinessRuleError(
      'invalid-input',
      'MATERIAL_ALLOCATION_QUANTITY_INVALID',
      '请输入允许范围内的整数数量。',
    );
  }
}

function versionConflict(label: string): never {
  throw new BusinessRuleError(
    'conflict',
    'CONCURRENT_MODIFICATION',
    `${label}已变化，请刷新后核对数量。`,
  );
}

export function allocateMaterial(input: AllocateMaterial, context: MaterialAllocationContext) {
  return executeIdempotently(
    {
      ...context,
      input: JSON.parse(JSON.stringify(input)),
      scope: 'inventory.material-allocation.allocate.v1',
      decodeResult(value): { ids: string[] } {
        if (
          value &&
          typeof value === 'object' &&
          'ids' in value &&
          Array.isArray(value.ids) &&
          value.ids.every(isDatabaseId)
        ) {
          return { ids: value.ids };
        }
        throw new Error('分配保存结果格式无效');
      },
    },
    () =>
      withTransaction(async (db) => {
        const { taskId, demandId, version, lines } = input;
        const quantities = new Map(lines.map(({ batchId, quantity }) => [batchId, quantity]));
        if (!lines.length || lines.length > inventoryMaxLines || quantities.size !== lines.length) {
          throw new BusinessRuleError(
            'invalid-input',
            'MATERIAL_ALLOCATION_BATCHES_INVALID',
            '至少选择一个库存批次，同一批次只能填一行。',
          );
        }
        for (const quantity of quantities.values()) requireQuantity(quantity);
        const task = await lockTaskMaterialDemandsForStock(taskId, [demandId]);
        const demand = task.demands.get(demandId)!;
        if (demand.version !== version) versionConflict('物料需求');
        if (
          (task.status !== 'pending' && task.status !== 'doing') ||
          demand.status !== 'open' ||
          demand.requestedForProductId !== task.productId
        ) {
          throw new BusinessRuleError(
            'conflict',
            'TASK_MATERIAL_DEMAND_NOT_OPEN',
            '只能为已下达或正在执行的任务分配当前产品所需的物料。',
          );
        }

        const batchIds = sortedStockIds(quantities.keys());
        const batches = new Map<string, AllocationBatchRow>();
        for (const batchId of batchIds) {
          const batch = await lockBatch(db, batchId);
          if (
            batch.status !== 'available' ||
            batch.materialVariantId !== demand.materialVariantId ||
            batch.productId !== null ||
            batch.unit !== demand.unit
          ) {
            throw new BusinessRuleError(
              'conflict',
              'STOCK_BATCH_UNAVAILABLE',
              '请选择与需求的物料版本、单位相同的可用批次。',
            );
          }
          batches.set(batchId, batch);
        }
        await lockStockItems('material', [{ id: demand.materialVariantId, requireEnabled: true }]);

        const current = await readMaterialDemandAllocations(db, [demandId]);
        const reserved = [...current.values()].reduce(
          (total, row) => total + row.reservedQuantity,
          0,
        );
        const requested = lines.reduce((total, row) => total + row.quantity, 0);
        if (requested + reserved > demand.requestedQuantity - demand.issuedQuantity) {
          throw new BusinessRuleError(
            'conflict',
            'MATERIAL_ALLOCATION_EXCEEDS_DEMAND',
            '分配数量超过需求的剩余可分配量，请刷新后核对。',
          );
        }
        for (const batchId of batchIds) {
          const balance = BigInt(await readCurrentAvailableStock(db, batchId));
          const reserved = await readCurrentBatchReservedQuantity(db, batchId);
          if (BigInt(quantities.get(batchId)!) > balance - reserved) {
            throw new BusinessRuleError(
              'conflict',
              'INSUFFICIENT_UNRESERVED_STOCK',
              `批次 ${batches.get(batchId)!.batchCode} 可分配的库存不足，请减少数量。`,
            );
          }
        }

        const ids: string[] = [];
        for (const { batchId, quantity } of lines) {
          await db.execute(
            `INSERT INTO inventory_material_allocation
               (demand_id, batch_id, allocated_quantity, status, created_by)
             VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, 'allocated', CAST(? AS UNSIGNED))`,
            [demandId, batchId, quantity, context.actorId],
          );
          const id = await lastStockInsertId(db);
          ids.push(id);
          await writeTransactionalAudit(db, {
            actorId: context.actorId,
            action: 'inventory.material-allocation.allocate',
            targetId: id,
            before: null,
            after: { taskId, demandId, batchId, status: 'allocated', allocatedQuantity: quantity },
          });
        }
        return { ids };
      }),
  );
}

export function releaseMaterialAllocation(
  allocationId: string,
  input: ReleaseMaterialAllocation,
  context: MaterialAllocationContext,
) {
  return executeIdempotently(
    {
      ...context,
      input: { allocationId, ...input },
      scope: 'inventory.material-allocation.release.v1',
      decodeResult(value): { id: string } {
        if (value && typeof value === 'object' && 'id' in value && isDatabaseId(value.id))
          return { id: value.id };
        throw new Error('分配释放保存结果格式无效');
      },
    },
    () =>
      withTransaction(async (db) => {
        const reason = input.reason?.trim() || null;
        await lockTaskMaterialDemandsForStock(input.taskId, [input.demandId]);
        const [[source]] = await db.execute<(RowDataPacket & { batchId: string })[]>(
          `SELECT CAST(batch_id AS CHAR) AS batchId FROM inventory_material_allocation
          WHERE id = CAST(? AS UNSIGNED) AND demand_id = CAST(? AS UNSIGNED)`,
          [allocationId, input.demandId],
        );
        if (!source)
          throw new BusinessRuleError(
            'not-found',
            'MATERIAL_ALLOCATION_NOT_FOUND',
            '分配记录不存在，请刷新后重试。',
          );
        await lockBatch(db, source.batchId);
        const row = (await readMaterialAllocationsForIssue(db, [allocationId])).get(allocationId)!;
        if (row.version !== input.version) versionConflict('分配记录');
        if (row.status !== 'allocated') {
          throw new BusinessRuleError(
            'conflict',
            'MATERIAL_ALLOCATION_RELEASE_UNAVAILABLE',
            '只能释放仍有效的库存分配，请刷新后核对该笔状态。',
          );
        }
        if (row.pendingOrderId !== null) {
          throw new BusinessRuleError(
            'conflict',
            'MATERIAL_ALLOCATION_ISSUE_PENDING',
            `领料单 ${row.pendingOrderNo} 待确认，这笔预留暂不能释放。请仓管员核对原单。已按单发料的，确认领料出库，无需释放。整单未发料且不再领用的，等仓管员取消该单后再释放预留。`,
          );
        }
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE inventory_material_allocation
            SET status = 'released', released_by = CAST(? AS UNSIGNED), released_at = CURRENT_TIMESTAMP(3),
                version = version + 1
            WHERE id = CAST(? AS UNSIGNED) AND version = ? AND status = 'allocated'`,
          [context.actorId, allocationId, row.version],
        );
        if (updated.affectedRows !== 1) versionConflict('分配记录');
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: 'inventory.material-allocation.release',
          targetId: allocationId,
          before: {
            demandId: row.demandId,
            batchId: row.batchId,
            status: row.status,
          },
          after: {
            demandId: row.demandId,
            batchId: row.batchId,
            status: 'released',
            quantity: row.allocatedQuantity,
            reason,
          },
        });
        return { id: allocationId };
      }),
  );
}

/** 领料单入账时已持有任务、批次锁，并已核对同一张待确认单。 */
export async function markMaterialAllocationsIssued(db: PoolConnection, ids: readonly string[]) {
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE inventory_material_allocation SET status = 'issued', version = version + 1
     WHERE status = 'allocated' AND id IN (${placeholders})`,
    [...ids],
  );
  if (updated.affectedRows !== ids.length) versionConflict('分配记录');
}
