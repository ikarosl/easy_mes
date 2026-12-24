import {
  inventoryViewPermissions,
  materialAllocationPermissions,
  otherInboundPermissions,
  otherOutboundPermissions,
  outputInboundPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
  purchaseInboundPermissions,
  shipmentOutboundPermissions,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import type { LocationQueryRaw, RouteLocationNamedRaw } from 'vue-router';

export const inventoryRouteNames = {
  material: 'inventory-materials',
  finished_product: 'inventory-finished-products',
} as const;

const sharedInventoryPagePermissions = [
  otherInboundPermissions.view,
  otherOutboundPermissions.view,
] as const;

export const inventoryPagePermissions = [
  ...inventoryViewPermissions.finished_product,
  ...sharedInventoryPagePermissions,
  outputInboundPermissions.view,
  shipmentOutboundPermissions.view,
  shipmentOutboundPermissions.create,
] as const;

export const materialInventoryPagePermissions = [
  ...inventoryViewPermissions.material,
  ...sharedInventoryPagePermissions,
  purchaseInboundPermissions.view,
  purchaseInboundPermissions.create,
  materialAllocationPermissions.view,
  productionIssuePermissions.view,
  productionIssuePermissions.create,
  productionReturnPermissions.view,
  productionReturnPermissions.create,
] as const;

export const orderPermissions = {
  inbound: otherInboundPermissions,
  outbound: otherOutboundPermissions,
} as const;

interface InventoryOrderPermissions {
  view: string;
  create?: string;
  update?: string;
  confirm: string;
  cancel?: string;
}

export function inventoryOrderPermissions(
  direction: InventoryDirection,
  sourceType?: string,
): InventoryOrderPermissions {
  if (sourceType === 'purchase') return purchaseInboundPermissions;
  if (sourceType === 'production_output') return outputInboundPermissions;
  if (sourceType === 'production_issue') return productionIssuePermissions;
  if (sourceType === 'production_return') return productionReturnPermissions;
  if (sourceType === 'shipment') return shipmentOutboundPermissions;
  return orderPermissions[direction];
}

export function inventoryOrderSources(
  kind: InventoryItemKind,
  direction: InventoryDirection,
): InventorySourceType[] {
  if (kind === 'finished_product') {
    return direction === 'inbound' ? ['other', 'production_output'] : ['other', 'shipment'];
  }
  return direction === 'inbound'
    ? ['other', 'purchase', 'production_return']
    : ['other', 'production_issue'];
}

export function canCorrectInventoryMovement(
  direction: InventoryDirection,
  sourceType: InventorySourceType,
  hasPermission: (permission: string) => boolean,
): boolean {
  if (sourceType === 'shipment') return false;
  const permissions = inventoryOrderPermissions(direction, sourceType);
  return (
    !!permissions.create && hasPermission(permissions.create) && hasPermission(permissions.confirm)
  );
}

export const inventoryTabLabels = {
  summary: '库存汇总',
  batches: '库存批次',
  inbound: '入库单',
  outbound: '出库单',
} as const;

export type InventoryTab = keyof typeof inventoryTabLabels;
export type BatchView = 'transactions' | 'history';
export type MaterialStockView = 'available' | 'frozen' | 'demand';

export function isMaterialStockView(value: unknown): value is MaterialStockView {
  return value === 'available' || value === 'frozen' || value === 'demand';
}

export interface MaterialStockSelection {
  materialId: string;
  materialView: MaterialStockView;
}

export interface MaterialAllocationScope {
  materialCode?: string;
  batchCode?: string;
  taskId?: string;
  taskNo?: string;
}

export interface OrderLocation {
  id: string;
  lineId?: string;
  sourceType?: InventorySourceType;
  showCorrections?: boolean;
}

export interface StockLocation {
  materialId?: string;
  materialView: MaterialStockView;
  batchId?: string;
  batchView: BatchView;
  transactionId?: string;
}

export function inventoryLocation(
  kind: InventoryItemKind,
  tab?: InventoryTab,
  query?: LocationQueryRaw,
): RouteLocationNamedRaw {
  const defaultTab = kind === 'material' ? 'summary' : 'batches';
  return {
    name: inventoryRouteNames[kind],
    query: { tab: tab === defaultTab ? undefined : tab, ...query },
  };
}

export function materialAllocationLocation(taskId: string, taskNo: string): RouteLocationNamedRaw {
  return inventoryLocation('material', 'summary', {
    allocationTaskId: taskId,
    allocationTaskNo: taskNo,
  });
}

export function inventoryOrderLocation(
  kind: InventoryItemKind,
  direction: InventoryDirection,
  order: OrderLocation,
): RouteLocationNamedRaw {
  return inventoryLocation(kind, direction, {
    orderId: order.id,
    lineId: order.lineId,
    sourceType: order.sourceType === 'other' ? undefined : order.sourceType,
    corrections: order.showCorrections ? '1' : undefined,
  });
}

export type InboundFilters = {
  orderNo?: string;
  purchaseOrderLineId?: string;
  receiptNo?: string;
  receiptLineId?: string;
};

export function materialStockLocation(
  materialId: string,
  view: MaterialStockView = 'available',
): RouteLocationNamedRaw {
  return inventoryLocation('material', 'summary', {
    materialId,
    materialView: view === 'available' ? undefined : view,
  });
}

export function inventoryId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/u.test(value) ? value : undefined;
}
