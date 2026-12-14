import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { requirePurchaseSupplier, readPurchaseSourceLines } from '../../procurement/public.js';
import type { StockWriteContext } from '../application/inventory.repository.js';
import { readPricingBatch } from '../pricing/infrastructure/queries/batch-pricing-queries.js';
import { executeStockWrite } from './stock-write.js';
import { readPostedBatchPurchases } from './queries/posted-batch-purchases.js';

export function updateBatchSupplier(
  id: string,
  input: { version: number; supplierId: string | null },
  context: StockWriteContext,
) {
  return executeStockWrite('inventory.batch.supplier.v1', input, context, id, async (db) => {
    const batch = await readPricingBatch(db, id, true);
    if (batch.version !== input.version)
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        '库存批次已变化，请刷新后核对供应商',
      );
    if (batch.supplierId === input.supplierId) return id;
    if (input.supplierId) await requirePurchaseSupplier(db, input.supplierId);
    const owners = (await readPostedBatchPurchases(db, [id], true)).get(id);
    if (owners?.size) {
      const purchases = await readPurchaseSourceLines([...owners]);
      if (
        !input.supplierId ||
        purchases.size !== owners.size ||
        [...purchases.values()].some((p) => p.supplierId !== input.supplierId)
      )
        throw new BusinessRuleError(
          'conflict',
          'BATCH_PURCHASE_SUPPLIER_CONFLICT',
          '该批次已有采购入库记录，供应商须与对应采购行一致',
        );
    }
    await db.execute(
      'UPDATE item_batch SET supplier_id = CAST(? AS UNSIGNED), version = version + 1 WHERE id = CAST(? AS UNSIGNED)',
      [input.supplierId, id],
    );
    await writeTransactionalAudit(db, {
      actorId: context.actorId,
      action: 'inventory.batch.supplier',
      targetId: id,
      before: { supplierId: batch.supplierId, version: batch.version },
      after: { supplierId: input.supplierId, version: batch.version + 1 },
    });
    return id;
  });
}
