import {
  inventoryBatchStatusLabels,
  inventoryOrderStatusLabels,
  inventoryStockStatusLabels,
  isProductionStockSource,
  type InventoryBatchStatus,
  type InventoryDirection,
  type InventoryOrderStatus,
  type InventoryStockStatus,
} from '@mes/contracts/inventory';
import { formatBeijingDateTime } from '@mes/utils';
import type { InventoryOrderDetailDto } from '../../api/generated/api.schemas';

export const inventoryDirectionLabels = { inbound: '入库', outbound: '出库' } as const;

export function inventoryOrderTypeLabel(direction: InventoryDirection, sourceType: string): string {
  if (sourceType === 'purchase') return direction === 'inbound' ? '采购入库' : '采购入库冲减';
  if (sourceType === 'production_issue')
    return direction === 'outbound' ? '生产领料' : '生产领料冲减';
  if (sourceType === 'production_return')
    return direction === 'inbound' ? '生产退料' : '生产退料冲减';
  return `其他${inventoryDirectionLabels[direction]}`;
}

export function inventoryOrderConfirmLabel(
  direction: InventoryDirection,
  sourceType?: string,
): string {
  if (direction === 'outbound' && sourceType === 'production_issue') return '确认领料出库';
  if (direction === 'inbound' && sourceType === 'production_return') return '确认退料入库';
  return `确认${inventoryDirectionLabels[direction]}`;
}

export function isProductionStockDocument(order: InventoryOrderDetailDto): boolean {
  return (
    isProductionStockSource(order.sourceType) &&
    order.lines.every((line) => !line.correctsTransactionId)
  );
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
