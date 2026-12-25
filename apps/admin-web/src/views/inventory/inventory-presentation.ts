import {
  inventoryBatchStatusLabels,
  inventoryOrderStatusLabels,
  inventoryStockStatusLabels,
  type InventoryBatchStatus,
  type InventoryDirection,
  type InventoryOrderStatus,
  type InventorySourceType,
  type InventoryStockStatus,
} from '@mes/contracts/inventory';
import { formatBeijingDateTime } from '@mes/utils';
import type { InventoryLineDto } from '../../api/generated/api.schemas';

export const inventoryDirectionLabels = { inbound: '入库', outbound: '出库' } as const;

export function inventoryOrderTypeLabel(
  direction: InventoryDirection,
  sourceType: InventorySourceType,
): string {
  const labels = {
    other: `其他${inventoryDirectionLabels[direction]}`,
    purchase: '采购入库',
    production_issue: '生产领料',
    production_return: '生产退料',
    production_output: '产出入库',
    shipment: '发货出库',
  } as const;
  return labels[sourceType];
}

export function inventoryOrderConfirmLabel(
  direction: InventoryDirection,
  sourceType?: string,
): string {
  if (direction === 'outbound' && sourceType === 'production_issue') return '确认领料出库';
  if (direction === 'outbound' && sourceType === 'shipment') return '确认发货出库';
  if (direction === 'inbound' && sourceType === 'production_return') return '确认退料入库';
  return `确认${inventoryDirectionLabels[direction]}`;
}

export const pendingOrderStatus = { inbound: 'pending', outbound: 'pending_picking' } as const;

export type PostedInventoryLine = InventoryLineDto & {
  batchId: string;
  transactionId: string;
  effectiveQuantity: number;
};

export function isPostedInventoryLine(line: InventoryLineDto): line is PostedInventoryLine {
  return Boolean(line.batchId && line.transactionId) && typeof line.effectiveQuantity === 'number';
}

const orderTags = {
  pending: 'warning',
  pending_picking: 'warning',
  completed: 'success',
  cancelled: 'info',
} as const;
const batchTags = { available: 'success', frozen: 'warning', disabled: 'info' } as const;

export function orderStatusMeta(value: string) {
  const status = value as InventoryOrderStatus;
  return { label: inventoryOrderStatusLabels[status] ?? value, type: orderTags[status] ?? 'info' };
}

export function batchStatusMeta(value: string) {
  const status = value as InventoryBatchStatus;
  return { label: inventoryBatchStatusLabels[status] ?? value, type: batchTags[status] ?? 'info' };
}

export function stockStatusLabel(value: string): string {
  return inventoryStockStatusLabels[value as InventoryStockStatus] ?? value;
}

const quantityFormatter = new Intl.NumberFormat('zh-CN');

export function formatInventoryQuantity(value: string | number | null | undefined): string {
  if (value == null) return '—';
  return quantityFormatter.format(typeof value === 'string' ? BigInt(value) : value);
}

export function formatInventoryQuantityChange(value: number): string {
  return `${value > 0 ? '+' : ''}${formatInventoryQuantity(value)}`;
}

export function formatInventoryTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}
