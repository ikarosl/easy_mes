import { BusinessRuleError } from '../../../common/business-rule-error.js';
import type { PurchaseAmountsInput, PurchaseDraftInput } from './purchase-order.js';

export interface PurchaseDemandTask {
  taskId: string;
  taskNo: string;
  productModel: string | null;
  productCode: string | null;
  productName: string | null;
}

export interface DemandSource {
  demandId: string;
  taskNo: string;
  outstandingQuantity: string;
}

export interface PurchaseDemand {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  sources: DemandSource[];
  outstandingQuantity: string;
  availableQuantity: string;
  pendingQuantity: string;
  draftQuantity: string;
  suggestedQuantity: string;
  blockedReason: string | null;
  fingerprint: string;
}

export interface DemandPurchaseLine extends PurchaseAmountsInput {
  supplierId: string;
  materialCode: string;
  fingerprint: string;
  plannedQuantity: number;
}

export interface DemandPurchaseInput {
  taskId: string;
  lines: DemandPurchaseLine[];
}

export function groupDemandDrafts(lines: DemandPurchaseLine[], demands: PurchaseDemand[]) {
  const byCode = new Map(demands.map((d) => [d.materialCode, d]));
  const drafts = new Map<string, PurchaseDraftInput>();
  for (const line of lines) {
    const current = byCode.get(line.materialCode);
    if (!current || current.fingerprint !== line.fingerprint || current.blockedReason) {
      throw new BusinessRuleError(
        'conflict',
        'CONCURRENT_MODIFICATION',
        `物料“${line.materialCode}”的需求或供货情况已变化，请刷新后核对。`,
      );
    }
    const draft: PurchaseDraftInput = drafts.get(line.supplierId) ?? {
      supplierId: line.supplierId,
      remark: '按需求采购',
      lines: [],
    };
    if (draft.lines.some((item) => item.materialId === current.materialId)) {
      throw new BusinessRuleError(
        'invalid-input',
        'INVALID_DOCUMENT',
        '同一供应商的同一物料只能填写一次。',
      );
    }
    draft.lines.push({
      materialId: current.materialId,
      plannedQuantity: line.plannedQuantity,
      taxExclusiveAmount: line.taxExclusiveAmount,
      taxRatePercent: line.taxRatePercent,
    });
    drafts.set(line.supplierId, draft);
  }
  return [...drafts.values()];
}
