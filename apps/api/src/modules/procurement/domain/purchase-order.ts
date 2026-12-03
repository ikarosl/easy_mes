import {
  type PricingStatus,
  purchaseLineStatusLabels,
  purchaseOrderStatuses,
} from '@mes/contracts/procurement';
import {
  calculateAccruedPurchaseAmount,
  calculatePurchaseLineAmount,
  type PurchaseLineAmountInput,
  type PurchaseLineAmountResult,
} from '@mes/utils/procurement-amount';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

export const purchaseLineLimit = 100;
export const purchaseQuantityMax = 99_999_999;
export const purchaseTextMax = 2000;
export const purchaseVersionMax = 4_294_967_295;
export const purchaseBillingStatuses = [
  'calculated',
  'pending',
  'quantity_mismatch',
  'unpriced',
] as const;

export type PurchaseOrderStatus = (typeof purchaseOrderStatuses)[number];
export type PurchaseLineStatus = keyof typeof purchaseLineStatusLabels;
export type PurchaseAmountsInput = Omit<PurchaseLineAmountInput, 'plannedQuantity'>;

export interface PurchaseDraftLineInput extends PurchaseAmountsInput {
  materialVariantId: string;
  plannedQuantity: number;
  originOrderLineId?: string | null;
}

export interface PurchaseDraftInput {
  supplierId: string;
  remark?: string | null;
  lines: PurchaseDraftLineInput[];
}

export interface PurchaseAmountsCorrection extends PurchaseAmountsInput {
  id: string;
  version: number;
}

export interface PurchaseOrderSummary {
  id: string;
  purchaseNo: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  remark: string | null;
  createdAt: string;
  orderedAt: string | null;
  lineCount: number;
  version: number;
}

export interface PurchaseOrderLine {
  id: string;
  orderId: string;
  lineNo: number;
  materialVariantId: string;
  materialCode: string;
  materialName: string | null;
  variantCode: string;
  unit: string;
  plannedQuantity: number;
  giftQuantity: string;
  pricingStatus: PricingStatus;
  pricingNote: string | null;
  originOrderLineId: string | null;
  taxExclusiveAmount: string | null;
  taxInclusiveAmount: string | null;
  taxRatePercent: string;
  totalAmount: string | null;
  totalAmountSource: PurchaseLineAmountResult['totalAmountSource'];
  status: PurchaseLineStatus;
  version: number;
}

export interface PurchaseBilling {
  receivedQuantity: string;
  billableQuantity: string | null;
  billableAmount: string | null;
  billingStatus: (typeof purchaseBillingStatuses)[number];
}

export interface PurchaseLineDetails extends PurchaseOrderLine, PurchaseBilling {
  originOrderId: string | null;
  originPurchaseNo: string | null;
}

export interface PurchaseOrderDetails extends PurchaseOrderSummary {
  canCancel: boolean;
  lines: PurchaseLineDetails[];
}

export interface PurchaseOriginOption {
  id: string;
  lineNo: number;
  orderId: string;
  purchaseNo: string;
  supplierName: string;
  materialVariantId: string;
  materialCode: string;
  materialName: string | null;
  variantCode: string;
  unit: string;
  plannedQuantity: number;
}

export function purchaseOrderNotFound(): never {
  throw new BusinessRuleError('not-found', 'PURCHASE_ORDER_NOT_FOUND', '采购单不存在');
}

export function purchaseLineNotFound(): never {
  throw new BusinessRuleError('not-found', 'PURCHASE_ORDER_LINE_NOT_FOUND', '采购行不存在');
}

export function requirePurchaseState(
  actual: PurchaseOrderStatus,
  allowed: readonly PurchaseOrderStatus[],
): void {
  if (!allowed.includes(actual)) {
    throw new BusinessRuleError(
      'conflict',
      'INVALID_PURCHASE_STATE',
      '采购单状态已变化，请刷新后核对可办理的操作',
    );
  }
}

export function requirePurchaseLineState(
  actual: PurchaseLineStatus,
  expected: PurchaseLineStatus,
): void {
  if (actual !== expected) {
    throw new BusinessRuleError(
      'conflict',
      'INVALID_PURCHASE_STATE',
      '采购行状态已变化，请刷新后核对可办理的操作',
    );
  }
}

export function mayCancelPurchase(status: PurchaseOrderStatus): boolean {
  return status === 'draft' || status === 'ordered';
}

export function normalizePurchaseAmounts(input: PurchaseLineAmountInput): PurchaseLineAmountResult {
  try {
    return calculatePurchaseLineAmount(input);
  } catch (error) {
    if (error instanceof RangeError)
      throw new BusinessRuleError('invalid-input', 'INVALID_DOCUMENT', error.message);
    throw error;
  }
}

export function purchaseBilling(
  line: PurchaseOrderLine,
  receivedQuantity: string,
): PurchaseBilling {
  const billable = BigInt(receivedQuantity) - BigInt(line.giftQuantity);
  if (billable < 0n) {
    return {
      receivedQuantity,
      billableQuantity: null,
      billableAmount: null,
      billingStatus: 'quantity_mismatch',
    };
  }
  if (line.pricingStatus === 'pending') {
    return {
      receivedQuantity,
      billableQuantity: null,
      billableAmount: null,
      billingStatus: 'pending',
    };
  }
  const billableQuantity = billable.toString();
  const billableAmount = calculateAccruedPurchaseAmount(billableQuantity, line);
  return {
    receivedQuantity,
    billableQuantity,
    billableAmount,
    billingStatus: billableAmount === null ? 'unpriced' : 'calculated',
  };
}
