import { otherInboundPermissions, purchaseInboundPermissions } from '@mes/contracts/inventory';
import { permissionMatches } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import type {
  BatchDetailsInput,
  StockVersionInput,
  StockWriteContext,
} from '../application/inventory.repository.js';
import type { BatchDetails } from '../application/stock-queries.js';
import { readPostedBatchPurchases } from './queries/posted-batch-purchases.js';
import { executeStockWrite } from './stock-write.js';

export function updateBatchDetails(
  id: string,
  input: BatchDetailsInput & StockVersionInput,
  context: StockWriteContext,
) {
  return executeStockWrite('inventory.batch.details.v1', input, context, id, async (db) => {
    const [[batch]] = await db.execute<(RowDataPacket & BatchDetails & { version: number })[]>(
      `SELECT version, storage_location AS storageLocation, expires_on AS expiresOn,
       batch_parameter AS batchParameter, batch_remark AS batchRemark
       FROM item_batch WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
      [id],
    );
    if (!batch) throw new BusinessRuleError('not-found', 'STOCK_BATCH_NOT_FOUND', '库存批次不存在');
    const owners = await readPostedBatchPurchases(db, [id], true);
    const permission = owners.has(id)
      ? purchaseInboundPermissions.confirm
      : otherInboundPermissions.confirm;
    if (!permissionMatches(context.permissions, permission)) {
      throw new BusinessRuleError(
        'forbidden',
        'BATCH_DETAILS_FORBIDDEN',
        '维护批次资料需要对应入库类型的确认记账权限',
      );
    }
    if (batch.version !== input.version) {
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        '库存批次已变化，请刷新后核对批次资料',
      );
    }
    const after = {
      storageLocation:
        input.storageLocation === undefined ? batch.storageLocation : input.storageLocation || null,
      expiresOn: input.expiresOn === undefined ? batch.expiresOn : input.expiresOn,
      batchParameter:
        input.batchParameter === undefined ? batch.batchParameter : input.batchParameter || null,
      batchRemark: input.batchRemark === undefined ? batch.batchRemark : input.batchRemark || null,
      version: batch.version + 1,
    };
    if (
      after.storageLocation === batch.storageLocation &&
      after.expiresOn === batch.expiresOn &&
      after.batchParameter === batch.batchParameter &&
      after.batchRemark === batch.batchRemark
    )
      return id;
    await db.execute(
      `UPDATE item_batch SET storage_location = ?, expires_on = ?, batch_parameter = ?, batch_remark = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [
        after.storageLocation,
        after.expiresOn,
        after.batchParameter,
        after.batchRemark,
        id,
        batch.version,
      ],
    );
    await writeTransactionalAudit(db, {
      actorId: context.actorId,
      action: 'inventory.batch.details',
      targetId: id,
      before: batch,
      after,
    });
    return id;
  });
}
