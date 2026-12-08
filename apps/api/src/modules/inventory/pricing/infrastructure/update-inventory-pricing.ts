import { withTransaction } from '@mes/database';
import { normalizeManualBatchUnitPrice } from '@mes/utils/procurement-amount';
import type { ResultSetHeader } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { lockEligiblePurchasePricingReference } from '../../../procurement/public.js';
import type {
  BatchPricingUpdate,
  BatchPricingUpdateContext,
  BatchPricingUpdateResult,
} from '../application/inventory-pricing.repository.js';
import {
  readBatchPhysicalPurchaseLineId,
  readPricingBatch,
} from './queries/batch-pricing-queries.js';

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
  const { version, purchaseOrderLineId, priceSource } = update;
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
  if (
    purchaseOrderLineId === undefined &&
    manualUnitPrice === undefined &&
    priceSource === undefined
  ) {
    invalidPriceUpdate('请填写要维护的批次取价字段');
  }
  return executeIdempotently(
    {
      ...context,
      scope: 'inventory.batch-pricing.update.v1',
      input: { batchId, version, purchaseOrderLineId, manualUnitPrice, priceSource },
      decodeResult,
    },
    () =>
      withTransaction(async (db) => {
        const batch = await readPricingBatch(db, batchId, true);
        requireBatchVersion(batch.version, version);
        if (version >= 4_294_967_295) {
          throw new BusinessRuleError('conflict', 'BATCH_VERSION_LIMIT', '库存批次版本已达上限');
        }
        const physicalPurchaseOrderLineId = await readBatchPhysicalPurchaseLineId(db, batchId);
        const before = { ...batch, physicalPurchaseOrderLineId };
        const after = {
          ...before,
          purchaseOrderLineId:
            purchaseOrderLineId === undefined ? before.purchaseOrderLineId : purchaseOrderLineId,
          manualUnitPrice: manualUnitPrice === undefined ? before.manualUnitPrice : manualUnitPrice,
          priceSource: priceSource === undefined ? before.priceSource : priceSource,
          version: version + 1,
        };
        if (
          physicalPurchaseOrderLineId !== null &&
          after.purchaseOrderLineId !== physicalPurchaseOrderLineId
        ) {
          throw new BusinessRuleError(
            'conflict',
            'BATCH_PURCHASE_SOURCE_FIXED',
            '采购入库批次须沿用原采购入库的采购行',
          );
        }
        if (after.purchaseOrderLineId && after.purchaseOrderLineId !== before.purchaseOrderLineId) {
          const quote = await lockEligiblePurchasePricingReference(after.purchaseOrderLineId);
          if (
            !quote ||
            quote.materialVariantId !== batch.materialVariantId ||
            quote.unit !== batch.unit
          ) {
            invalidPriceUpdate('请选择同一物料版本和单位的已下单采购行');
          }
        }
        if (after.priceSource === 'manual' && after.manualUnitPrice === null) {
          invalidPriceUpdate('采用手动单价前，请填写手动单价');
        }
        if (after.priceSource === 'purchase' && after.purchaseOrderLineId === null) {
          invalidPriceUpdate('采用采购单价前，请关联采购行');
        }
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE item_batch SET price_purchase_order_line_id = CAST(? AS UNSIGNED), manual_unit_price = ?,
           price_source = ?, version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [after.purchaseOrderLineId, after.manualUnitPrice, after.priceSource, batchId, version],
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
