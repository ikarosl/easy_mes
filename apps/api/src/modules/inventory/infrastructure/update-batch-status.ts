import {
  inventoryBatchStatuses,
  otherInboundPermissions,
  purchaseInboundPermissions,
  type InventoryBatchStatus,
} from '@mes/contracts/inventory';
import { permissionMatches } from '@mes/utils';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import type { StockWriteContext } from '../application/inventory.repository.js';
import { readPostedBatchPurchases } from './queries/posted-batch-purchases.js';
import { executeStockWrite } from './stock-write.js';

interface BatchStatusRow extends RowDataPacket {
  materialId: string | null;
  batchStatus: InventoryBatchStatus;
  version: number;
}

interface BatchBalanceRow extends RowDataPacket {
  stockStatus: string;
  currentQuantity: string;
}

export function updateBatchStatus(
  id: string,
  input: { version: number; status: InventoryBatchStatus; reason: string },
  context: StockWriteContext,
) {
  return executeStockWrite('inventory.batch.status.v1', input, context, id, async (db) => {
    const [[batch]] = await db.execute<BatchStatusRow[]>(
      `SELECT CAST(material_id AS CHAR) AS materialId, batch_status AS batchStatus, version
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
        'BATCH_STATUS_FORBIDDEN',
        '维护批次状态需要对应入库类型的确认记账权限',
      );
    }
    if (batch.version !== input.version) {
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        '库存批次已变化，请刷新后核对批次状态',
      );
    }
    if (!inventoryBatchStatuses.includes(input.status)) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '批次状态无效');
    }
    const reason = input.reason.trim();
    if (!reason || Array.from(reason).length > 2000) {
      throw new BusinessRuleError(
        'invalid-input',
        'VALIDATION_ERROR',
        '状态变更原因须为 1 至 2000 个字符',
      );
    }
    if (batch.batchStatus === input.status) return id;
    if (batch.batchStatus === 'disabled') {
      throw new BusinessRuleError(
        'conflict',
        'BATCH_STATUS_IMMUTABLE',
        '停用批次不能恢复状态，请新建批次承接后续库存',
      );
    }

    const [balances] = await db.execute<BatchBalanceRow[]>(
      `SELECT stock_status AS stockStatus, CAST(current_quantity AS CHAR) AS currentQuantity
       FROM inventory_batch_balance
       WHERE batch_id = CAST(? AS UNSIGNED) FOR UPDATE`,
      [id],
    );
    if (batch.materialId !== null) {
      for (const balance of balances.sort((left, right) =>
        left.stockStatus.localeCompare(right.stockStatus),
      )) {
        const quantity = BigInt(balance.currentQuantity);
        if (quantity > 0n) {
          await moveMaterialBalance(
            db,
            batch.materialId,
            balance.stockStatus,
            batch.batchStatus,
            input.status,
            quantity,
          );
        }
      }
    }
    const [updated] = await db.execute<ResultSetHeader>(
      `UPDATE item_batch SET batch_status = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [input.status, id, batch.version],
    );
    if (updated.affectedRows !== 1) {
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        '库存批次已变化，请刷新后核对批次状态',
      );
    }
    await writeTransactionalAudit(db, {
      actorId: context.actorId,
      action: 'inventory.batch.status',
      targetId: id,
      before: { batchStatus: batch.batchStatus, version: batch.version },
      after: {
        batchStatus: input.status,
        version: batch.version + 1,
        reason,
        quantities: balances.map((balance) => ({
          stockStatus: balance.stockStatus,
          quantity: balance.currentQuantity,
        })),
      },
    });
    return id;
  });
}

async function moveMaterialBalance(
  db: PoolConnection,
  materialId: string,
  stockStatus: string,
  fromStatus: InventoryBatchStatus,
  toStatus: InventoryBatchStatus,
  quantity: bigint,
): Promise<void> {
  const [removed] = await db.execute<ResultSetHeader>(
    `UPDATE inventory_material_balance
     SET current_quantity = current_quantity - CAST(? AS SIGNED)
     WHERE material_id = CAST(? AS UNSIGNED) AND stock_status = ?
       AND batch_status = ? AND current_quantity >= CAST(? AS SIGNED)`,
    [quantity.toString(), materialId, stockStatus, fromStatus, quantity.toString()],
  );
  if (removed.affectedRows !== 1) {
    throw new BusinessRuleError(
      'conflict',
      'STOCK_BALANCE_MISMATCH',
      '物料余额与批次库存不一致，请先核对库存流水',
    );
  }
  await db.execute(
    `INSERT INTO inventory_material_balance
       (material_id, stock_status, batch_status, current_quantity)
     VALUES (CAST(? AS UNSIGNED), ?, ?, CAST(? AS SIGNED))
     ON DUPLICATE KEY UPDATE current_quantity = current_quantity + CAST(? AS SIGNED)`,
    [materialId, stockStatus, toStatus, quantity.toString(), quantity.toString()],
  );
}
