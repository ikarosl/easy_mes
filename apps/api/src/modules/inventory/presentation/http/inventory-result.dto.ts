import { inventorySourceTypes, type InventorySourceType } from '@mes/contracts/inventory';
import { ApiProperty } from '@nestjs/swagger';
import type { InventoryKind, InventoryDirection } from '../../application/stock-queries.js';

export class InventoryBalanceDto {
  @ApiProperty({ type: String })
  materialVariantId!: string;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
  @ApiProperty({ type: String })
  availableQuantity!: string;
  @ApiProperty({ type: String })
  otherQuantity!: string;
}

export class InventoryBatchDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  batchCode!: string;
  @ApiProperty({ type: String, enum: ['material', 'finished_product'] })
  kind!: InventoryKind;
  @ApiProperty({ type: String, nullable: true })
  materialVariantId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  productId!: string | null;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
  @ApiProperty({ type: String })
  batchStatus!: string;
  @ApiProperty({ type: String })
  availableQuantity!: string;
  @ApiProperty({ type: String })
  otherQuantity!: string;
}

export class InventoryTransactionDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  batchId!: string;
  @ApiProperty({ type: String })
  batchCode!: string;
  @ApiProperty({ type: String })
  orderId!: string;
  @ApiProperty({ type: String })
  orderNo!: string;
  @ApiProperty({ type: String })
  lineId!: string;
  @ApiProperty({ type: Number })
  lineNo!: number;
  @ApiProperty({ type: String, enum: ['inbound', 'outbound'] })
  direction!: InventoryDirection;
  @ApiProperty({ enum: inventorySourceTypes })
  sourceType!: InventorySourceType;
  @ApiProperty({ type: Number })
  quantityChange!: number;
  @ApiProperty({ type: String })
  stockStatus!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  postedAt!: string;
  @ApiProperty({ type: String, nullable: true })
  correctsTransactionId!: string | null;
}

export class InventoryOrderDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  orderNo!: string;
  @ApiProperty({ type: String, enum: ['material', 'finished_product'] })
  kind!: InventoryKind;
  @ApiProperty({ type: String, enum: ['inbound', 'outbound'] })
  direction!: InventoryDirection;
  @ApiProperty({ enum: inventorySourceTypes })
  sourceType!: InventorySourceType;
  @ApiProperty({ type: String })
  status!: string;
  @ApiProperty({ type: Number })
  version!: number;
  @ApiProperty({ type: Number })
  lineCount!: number;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ type: String, nullable: true })
  remark!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String })
  createdBy!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  confirmedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true })
  cancelReason!: string | null;
}

export class PurchaseInboundSourceDto {
  @ApiProperty({ type: String })
  receiptId!: string;
  @ApiProperty({ type: String })
  receiptNo!: string;
  @ApiProperty({ type: String })
  receiptLineId!: string;
  @ApiProperty({ type: String })
  purchaseOrderId!: string;
  @ApiProperty({ type: String })
  purchaseOrderLineId!: string;
  @ApiProperty({ type: String })
  purchaseNo!: string;
  @ApiProperty({ type: String })
  supplierName!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  receivedAt!: string;
  @ApiProperty({ type: String })
  materialVariantId!: string;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
  @ApiProperty({ type: Number })
  receivedQuantity!: number;
  @ApiProperty({ type: String })
  inboundQuantity!: string;
  @ApiProperty({ type: Boolean })
  isVoided!: boolean;
}

export class InventoryLineDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: Number })
  lineNo!: number;
  @ApiProperty({ type: String, nullable: true })
  materialVariantId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  productId!: string | null;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
  @ApiProperty({ type: String, nullable: true })
  batchId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  batchCode!: string | null;
  @ApiProperty({ type: String, nullable: true })
  targetMode!: string | null;
  @ApiProperty({ type: String, nullable: true })
  newBatchKey!: string | null;
  @ApiProperty({ type: Number })
  quantity!: number;
  @ApiProperty({ type: String, nullable: true })
  remark!: string | null;
  @ApiProperty({ type: String, nullable: true })
  transactionId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  correctsTransactionId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  purchaseOrderLineId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  procurementReceiptLineId!: string | null;
  @ApiProperty({ type: PurchaseInboundSourceDto, nullable: true })
  source!: PurchaseInboundSourceDto | null;
}

export class InventoryItemOptionDto {
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
}

export class InventoryOrderDetailDto extends InventoryOrderDto {
  @ApiProperty({ type: [InventoryLineDto] })
  lines!: InventoryLineDto[];
}

class StockPageMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class InventoryBalancePageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryBalanceDto] })
  items!: InventoryBalanceDto[];
}

export class InventoryBatchPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryBatchDto] })
  items!: InventoryBatchDto[];
}

export class InventoryTransactionPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryTransactionDto] })
  items!: InventoryTransactionDto[];
}

export class InventoryOrderPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryOrderDto] })
  items!: InventoryOrderDto[];
}

export class PurchaseInboundSourcePageDto extends StockPageMetaDto {
  @ApiProperty({ type: [PurchaseInboundSourceDto] })
  items!: PurchaseInboundSourceDto[];
}

export class InventoryItemOptionPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryItemOptionDto] })
  items!: InventoryItemOptionDto[];
}

export class InventoryCommandResultDto {
  @ApiProperty() id!: string;
}
