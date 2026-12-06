import {
  inventoryBatchStatusLabels,
  inventoryOrderStatusLabels,
  inventoryStockStatusLabels,
  type InventoryBatchStatus,
  type InventoryDirection,
  type InventoryOrderStatus,
  type InventoryStockStatus,
} from '@mes/contracts/inventory';
import { formatBeijingDateTime } from '@mes/utils';

export const inventoryDirectionLabels = { inbound: '入库', outbound: '出库' } as const;

export function inventoryOrderTypeLabel(direction: InventoryDirection, sourceType: string): string {
  if (sourceType === 'purchase') return direction === 'inbound' ? '采购入库' : '采购入库冲减';
  return `其他${inventoryDirectionLabels[direction]}`;
}

export const pendingOrderStatus = { inbound: 'pending', outbound: 'pending_picking' } as const;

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

export function correctionLabel(direction: InventoryDirection, source: InventoryDirection): string {
  return direction === source
    ? direction === 'inbound'
      ? '补入'
      : '补出'
    : `冲减原${inventoryDirectionLabels[source]}`;
}

const quantityFormatter = new Intl.NumberFormat('zh-CN');

export function formatInventoryQuantity(value: string | number): string {
  return quantityFormatter.format(typeof value === 'string' ? BigInt(value) : value);
}

export function formatInventoryTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}
