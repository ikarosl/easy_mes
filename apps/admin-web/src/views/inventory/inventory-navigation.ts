import {
  inventoryPermissions,
  otherInboundPermissions,
  otherOutboundPermissions,
  purchaseInboundPermissions,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import type { LocationQueryRaw, RouteLocationNamedRaw } from 'vue-router';

export const inventoryRouteNames = {
  material: 'inventory-materials',
  finished_product: 'inventory-finished-products',
} as const;

export const inventoryPagePermissions = [
  inventoryPermissions.view,
  otherInboundPermissions.view,
  otherOutboundPermissions.view,
] as const;

export const materialInventoryPagePermissions = [
  ...inventoryPagePermissions,
  purchaseInboundPermissions.view,
  purchaseInboundPermissions.create,
] as const;

export const orderPermissions = {
  inbound: otherInboundPermissions,
  outbound: otherOutboundPermissions,
} as const;

export function inventoryOrderPermissions(direction: InventoryDirection, sourceType?: string) {
  return sourceType === 'purchase' ? purchaseInboundPermissions : orderPermissions[direction];
}

export const inventoryTabLabels = {
  summary: '库存汇总',
  batches: '库存批次',
  inbound: '入库单',
  outbound: '出库单',
} as const;

export type InventoryTab = keyof typeof inventoryTabLabels;
export type MaterialStockView = 'summary' | 'available' | 'demand';

export function isMaterialStockView(value: unknown): value is MaterialStockView {
  return value === 'summary' || value === 'available' || value === 'demand';
}

export interface MaterialStockSelection {
  materialVariantId: string;
  materialView: MaterialStockView;
}

export interface OrderLocation {
  id: string;
  lineId?: string;
  sourceType?: InventorySourceType;
}

export interface CorrectionLocation {
  direction: InventoryDirection;
  orderId: string;
  lineId: string;
  sourceType?: InventorySourceType;
}

export interface StockLocation {
  materialVariantId?: string;
  materialView: MaterialStockView;
  batchId?: string;
  transactionId?: string;
  correctsTransactionId?: string;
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

export function inventoryOrderLocation(
  kind: InventoryItemKind,
  direction: InventoryDirection,
  order: OrderLocation,
): RouteLocationNamedRaw {
  return inventoryLocation(kind, direction, {
    orderId: order.id,
    lineId: order.lineId,
    sourceType: order.sourceType === 'purchase' ? 'purchase' : undefined,
  });
}

export function purchaseInboundLocation(
  receiptLineId: string,
  mode: 'create' | 'list',
  receiptNo?: string,
): RouteLocationNamedRaw {
  return inventoryLocation(
    'material',
    'inbound',
    mode === 'create' ? { createFromReceiptLineId: receiptLineId } : { receiptLineId, receiptNo },
  );
}

export function materialStockLocation(
  materialVariantId: string,
  view: MaterialStockView = 'summary',
): RouteLocationNamedRaw {
  return inventoryLocation('material', 'summary', {
    materialVariantId,
    materialView: view === 'summary' ? undefined : view,
  });
}

export function inventoryId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/u.test(value) ? value : undefined;
}
