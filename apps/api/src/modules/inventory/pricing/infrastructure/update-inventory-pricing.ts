import { withTransaction } from '@mes/database';
import { normalizeManualBatchUnitPrice } from '@mes/utils/procurement-amount';
import type { ResultSetHeader } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  BatchPricingUpdate,
  BatchPricingUpdateContext,
  BatchPricingUpdateResult,
} from '../application/inventory-pricing.repository.js';
import { readResolvedPricingBatch } from './queries/batch-pricing-queries.js';

function invalidPriceUpdate(message: string): never {
  throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);
}

function requireBatchVersion(actual: number, expected: number): void {
  if (actual !== expected) {
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '库存批次已变化，请刷新后核对单价',
    );
  }
}

function decodeResult(result: unknown): BatchPricingUpdateResult {
  if (
    typeof result !== 'object' ||
    result === null ||
    !('id' in result) ||
    !isDatabaseId(result.id) ||
    !('version' in result) ||
    typeof result.version !== 'number' ||
    !Number.isInteger(result.version) ||
    result.version < 1 ||
    result.version > 4_294_967_295
  )
    throw new Error('批次取价保存结果无效');
  return { id: result.id, version: result.version };
}

export function updateBatchPricing(
  batchId: string,
  update: BatchPricingUpdate,
  context: BatchPricingUpdateContext,
): Promise<BatchPricingUpdateResult> {
  const { version, priceSource } = update;
  let manualUnitPrice: BatchPricingUpdate['manualUnitPrice'];
  try {
    manualUnitPrice =
      update.manualUnitPrice === undefined
        ? undefined
        : normalizeManualBatchUnitPrice(update.manualUnitPrice);
  } catch (error) {
    if (error instanceof RangeError) invalidPriceUpdate(error.message);
    throw error;
  }
  if (manualUnitPrice === undefined && priceSource === undefined) {
    invalidPriceUpdate('请填写要维护的批次取价字段');
  }
  return executeIdempotently(
    {
      ...context,
      scope: 'inventory.batch-pricing.update.v1',
      input: { batchId, version, manualUnitPrice, priceSource },
      decodeResult,
    },
    () =>
      withTransaction(async (db) => {
        const before = await readResolvedPricingBatch(db, batchId, true);
        requireBatchVersion(before.version, version);
        if (version >= 4_294_967_295) {
          throw new BusinessRuleError('conflict', 'BATCH_VERSION_LIMIT', '库存批次版本已达上限');
        }
        const after = {
          ...before,
          manualUnitPrice: manualUnitPrice === undefined ? before.manualUnitPrice : manualUnitPrice,
          priceSource: priceSource === undefined ? before.priceSource : priceSource,
          version: version + 1,
        };
        if (!before.purchaseOrderLineId) {
          if (priceSource === 'purchase') invalidPriceUpdate('其他入库批次只能使用手动单价');
          after.priceSource =
            after.manualUnitPrice === null && priceSource !== 'manual' ? null : 'manual';
        }
        if (after.priceSource === 'manual' && after.manualUnitPrice === null) {
          invalidPriceUpdate('采用手动单价前，请填写手动单价');
        }
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE item_batch SET manual_unit_price = ?,
           price_source = ?, version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [after.manualUnitPrice, after.priceSource, batchId, version],
        );
        requireBatchVersion(updated.affectedRows, 1);
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: 'inventory.batch-pricing.update',
          targetId: batchId,
          before,
          after,
        });
        return { id: batchId, version: after.version };
      }),
  );
}
