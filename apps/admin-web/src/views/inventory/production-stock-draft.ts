import { inventoryMaxLines, inventoryMaxQuantity } from '@mes/contracts/inventory';

export type ProductionStockSourceType = 'production_issue' | 'production_return';

export interface ProductionStockCandidate {
  id: string;
  batchCode: string;
  code: string;
  name: string;
  unit: string;
  availableQuantity: string;
  demandId?: string;
  originalIssue?: {
    orderNo: string;
    lineNo: number;
    issuedQuantity: string;
    returnedQuantity: string;
    pendingReturnQuantity: string;
  };
}

interface ProductionStockDraftLine {
  candidate: ProductionStockCandidate;
  quantity?: number;
}

export interface ProductionStockDraft {
  taskId: string | null;
  taskLabel: string;
  remark: string;
  lines: ProductionStockDraftLine[];
}

export function newProductionStockDraft(): ProductionStockDraft {
  return { taskId: null, taskLabel: '', remark: '', lines: [] };
}

export function productionStockQuantityLimit(candidate: ProductionStockCandidate): number {
  return Math.min(inventoryMaxQuantity, Number(candidate.availableQuantity));
}

export function productionStockQuantityError(line: ProductionStockDraftLine): string {
  const { candidate, quantity } = line;
  if (!Number.isInteger(quantity) || quantity === undefined || quantity <= 0) {
    return '请填写大于零的整数。';
  }
  if (quantity > productionStockQuantityLimit(candidate)) {
    return candidate.originalIssue ? '本次数量超过可退数量。' : '本次数量超过可领数量。';
  }
  return '';
}

export function productionStockDraftBody(draft: ProductionStockDraft) {
  const { taskId, lines } = draft;
  if (!taskId || !lines.length || lines.length > inventoryMaxLines) return;
  if (lines.some(productionStockQuantityError)) return;
  return {
    taskId,
    remark: draft.remark.trim() || undefined,
    lines: lines.map(({ candidate, quantity }) => ({ id: candidate.id, quantity: quantity! })),
  };
}
