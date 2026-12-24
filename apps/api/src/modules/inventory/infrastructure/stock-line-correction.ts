import {
  inventoryMaxLength,
  inventoryMaxQuantity,
  isProductionStockSource,
  otherInboundPermissions,
  otherOutboundPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
  purchaseInboundPermissions,
  type InventoryDirection,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { textLength } from '@mes/contracts/text';
import { permissionMatches } from '@mes/utils';
import type { ResultSetHeader } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { lockStockItems } from '../../product/public.js';
import type {
  StockLineCorrectionInput,
  StockWriteContext,
  StockWriteResult,
} from '../application/inventory.repository.js';
import { prepareProductionStockCorrection } from '../production-stock/infrastructure/production-stock-corrections.js';
import { lockStockBatches } from './stock-write-draft.js';
import { appendStockTransaction, updateStockBalances } from './stock-write-ledger.js';
import {
  invalidStockDraft,
  lastStockInsertId,
  lockCompletedStockLine,
  requireStockVersion,
  stockTables,
} from './stock-write-shared.js';
import { executeStockWrite } from './stock-write.js';

export function correctStockLine(
  direction: InventoryDirection,
  orderId: string,
  lineId: string,
  input: StockLineCorrectionInput,
  context: StockWriteContext,
  sourceType: InventorySourceType,
): Promise<StockWriteResult> {
  if (!isDatabaseId(orderId) || !isDatabaseId(lineId)) invalidStockDraft('库存单据或明细 ID 无效');
  const { version, expectedEffectiveQuantity, quantity } = input;
  for (const value of [expectedEffectiveQuantity, quantity]) {
    if (!Number.isInteger(value) || value < 0 || value > inventoryMaxQuantity) {
      invalidStockDraft(`请输入 0 至 ${inventoryMaxQuantity} 的整数数量`);
    }
  }
  const reason = input.reason.trim();
  if (!reason || textLength(reason) > inventoryMaxLength.reason) {
    invalidStockDraft(`更正原因须为 1 至 ${inventoryMaxLength.reason} 个字符`);
  }
  const effectiveChange = quantity - expectedEffectiveQuantity;
  if (effectiveChange === 0) invalidStockDraft('数量与更正前相同');
  const stockChange = direction === 'inbound' ? effectiveChange : -effectiveChange;
  requireCorrectionPermissions(
    direction,
    stockChange > 0 ? 'inbound' : 'outbound',
    sourceType,
    context.permissions,
  );

  const scope = `inventory.${sourceType}_${direction}.correct_line.v1`;
  return executeStockWrite(scope, { ...input, lineId }, context, orderId, async (db) => {
    if (direction === 'inbound' && (sourceType === 'purchase' || sourceType === 'other')) {
      // 与批次单价维护一致，先锁批次，再锁已确认的入库行。
      await db.execute(
        `SELECT b.id FROM inbound_detail d JOIN inbound_order o ON o.id = d.inbound_id
         JOIN item_batch b ON b.id = d.batch_id
         WHERE d.id = CAST(? AS UNSIGNED) AND o.id = CAST(? AS UNSIGNED)
           AND o.source_type = ? AND o.status = 'completed' AND d.is_removed = 0 FOR UPDATE OF b`,
        [lineId, orderId, sourceType],
      );
    }
    const validateProduction = isProductionStockSource(sourceType)
      ? await prepareProductionStockCorrection(db, sourceType, orderId, lineId)
      : undefined;
    const { order, line } = await lockCompletedStockLine(
      db,
      direction,
      orderId,
      lineId,
      version,
      sourceType,
    );
    if (line.effectiveQuantity !== expectedEffectiveQuantity) {
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        '单据行的数量已变化，请刷新原单后核对再更正',
      );
    }
    const batchId = line.batchId;
    if (batchId === null) invalidStockDraft('已确认明细缺少库存批次，请先核对原单');

    const afterPosting = await validateProduction?.(line, effectiveChange);
    const batches = await lockStockBatches(db, [batchId], sourceType === 'production_return');
    const batch = batches.get(batchId)!;
    const itemId = order.kind === 'material' ? line.materialId : line.productId;
    if (
      itemId === null ||
      batch.materialId !== line.materialId ||
      batch.productId !== line.productId ||
      batch.code !== line.code ||
      batch.unit !== line.unit
    ) {
      invalidStockDraft('明细与原库存批次不一致，请核对原单');
    }
    await lockStockItems(order.kind, [{ id: itemId, requireEnabled: false }]);
    await updateStockBalances(
      db,
      [
        {
          batchId,
          batchStatus: batch.batchStatus,
          materialId: line.materialId,
          quantityChange: stockChange,
        },
      ],
      stockChange < 0 && order.kind === 'material',
    );

    const { order: orderTable, detail } = stockTables[direction];
    await db.execute(
      `INSERT INTO inventory_quantity_correction
         (original_detail_type, original_detail_id, from_quantity, to_quantity, reason,
          corrected_by, corrected_at)
       VALUES (?, CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
      [detail, lineId, expectedEffectiveQuantity, quantity, reason, context.actorId],
    );
    const correctionId = await lastStockInsertId(db);
    await appendStockTransaction(
      db,
      'quantity_correction',
      { batchId, quantityChange: stockChange, detailId: correctionId },
      context.actorId,
    );
    const [updated] = await db.execute<ResultSetHeader>(
      `UPDATE ${detail} SET effective_quantity = ?
       WHERE id = CAST(? AS UNSIGNED) AND effective_quantity = ?`,
      [quantity, lineId, expectedEffectiveQuantity],
    );
    requireStockVersion(updated.affectedRows, 1);
    const [advanced] = await db.execute<ResultSetHeader>(
      `UPDATE ${orderTable} SET version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [orderId, version],
    );
    requireStockVersion(advanced.affectedRows, 1);
    await afterPosting?.(context.actorId);
    await writeTransactionalAudit(db, {
      actorId: context.actorId,
      action: `inventory.${sourceType}_${direction}.correct_line`,
      targetId: orderId,
      before: { lineId, version, effectiveQuantity: expectedEffectiveQuantity },
      after: {
        lineId,
        correctionId,
        version: version + 1,
        effectiveQuantity: quantity,
        reason,
        batchId,
        quantityChange: stockChange,
      },
    });
    return correctionId;
  });
}

function requireCorrectionPermissions(
  originalDirection: InventoryDirection,
  stockDirection: InventoryDirection,
  sourceType: InventorySourceType,
  permissions: readonly string[],
): void {
  if (sourceType === 'production_output') {
    invalidStockDraft('产出入库后不能更改入库量。核实差异后，请用其他入库或其他出库调整库存。');
  }
  if (sourceType === 'shipment') {
    invalidStockDraft('发货出库单确认后不能直接更改出库量。');
  }
  const otherPermissions = { inbound: otherInboundPermissions, outbound: otherOutboundPermissions };
  const documentPermissions = {
    other: otherPermissions[originalDirection],
    purchase: purchaseInboundPermissions,
    production_issue: productionIssuePermissions,
    production_return: productionReturnPermissions,
  }[sourceType];
  const movementPermissions =
    sourceType === 'other' ? otherPermissions[stockDirection] : documentPermissions;
  if (
    ![documentPermissions.view, movementPermissions.create, movementPermissions.confirm].every(
      (permission) => permissionMatches(permissions, permission),
    )
  ) {
    throw new BusinessRuleError(
      'forbidden',
      'STOCK_CORRECTION_FORBIDDEN',
      '数量更正需要原单查看权限以及差额出入库的制单和确认权限',
    );
  }
}
