import type { InventoryOrderStatus, shipmentLinkStatuses } from '@mes/contracts/inventory';
import type {
  StockWriteContext,
  StockWriteResult,
} from '../../application/inventory.repository.js';
import type { InventoryPage } from '../../application/stock-queries.js';

export interface ShipmentTaskOption {
  taskId: string;
  taskNo: string;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  plannedQuantity: number;
}
export interface ShipmentOption {
  id: string;
  shipmentNo: string;
  taskId: string;
  productId: string;
  unit: string;
  quantity: number;
  shippedAt: string;
  version: number;
}
export interface ShipmentOutboundOption {
  id: string;
  orderNo: string;
  taskId: string;
  productId: string;
  unit: string;
  quantity: number;
  confirmedAt: string;
  version: number;
}
export interface ShipmentRecord extends ShipmentOption {
  taskNo: string;
  productCode: string;
  productName: string;
  carrier: string | null;
  trackingNo: string | null;
  remark: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  outboundId: string | null;
  outboundNo: string | null;
  outboundStatus: InventoryOrderStatus | null;
  linkedAt: string | null;
  linkedBy: string | null;
}
export interface ShipmentPage extends InventoryPage<ShipmentRecord> {
  shippedQuantity: string;
  linkedQuantity: string;
}
export interface ShipmentFields {
  quantity: number;
  shippedAt: string;
  carrier?: string | null;
  trackingNo?: string | null;
  remark?: string | null;
}
export interface ShipmentLink {
  outboundId: string;
  outboundVersion: number;
}
export interface NewShipment extends ShipmentFields, Partial<ShipmentLink> {
  taskId: string;
  productId: string;
}
interface Pagination {
  page?: number;
  pageSize?: number;
}
export interface ShipmentTaskSearch extends Pagination {
  taskNo?: string;
}
export interface ShipmentSearch extends Pagination {
  taskId: string;
  shipmentNo?: string;
  linkStatus?: (typeof shipmentLinkStatuses)[number];
}
export interface ShipmentOutboundSearch extends Pagination {
  taskId: string;
  orderNo?: string;
}
export interface ShipmentActor {
  userId: string;
  permissions: readonly string[];
}
export abstract class ShipmentRepository {
  abstract listTasks(query: ShipmentTaskSearch): Promise<InventoryPage<ShipmentTaskOption>>;
  abstract listUnlinked(query: ShipmentSearch): Promise<InventoryPage<ShipmentOption>>;
  abstract listOutbounds(
    query: ShipmentOutboundSearch,
    actor: ShipmentActor,
  ): Promise<InventoryPage<ShipmentOutboundOption>>;
  abstract list(query: ShipmentSearch, actor: ShipmentActor): Promise<ShipmentPage>;
  abstract create(input: NewShipment, context: StockWriteContext): Promise<StockWriteResult>;
  abstract update(
    id: string,
    input: ShipmentFields & { version: number },
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract link(
    id: string,
    input: ShipmentLink & { version: number },
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
}
