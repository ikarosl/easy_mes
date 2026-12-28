import { inventorySourceTypes, type InventorySourceType } from '@mes/contracts/inventory';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { OutstandingMaterialDemand } from '../../../production/public.js';
import {
  inventoryBatchHistoryFields,
  type InventoryBalance,
  type InventoryBatchHistory,
  type InventoryBatchHistoryField,
  type InventoryKind,
  type InventoryDirection,
  type PurchaseInboundRecord,
  type PurchaseInboundRecordPage,
} from '../../application/stock-queries.js';

export class InventoryBalanceDto implements InventoryBalance {
  @ApiProperty({ type: String })
  materialId!: string;
  @ApiProperty({ type: String })
  code!: string;
  @ApiProperty({ type: String })
  name!: string;
  @ApiProperty({ type: String })
  unit!: string;
  @ApiProperty({ type: String })
  availableQuantity!: string;
  @ApiProperty({ type: String, description: '冻结批次的剩余数量合计，不计入可用库存。' })
  frozenQuantity!: string;
  @ApiProperty({ type: Boolean, description: '物料及直属物料分类均已启用。' })
  issuable!: boolean;
  @ApiProperty({ type: String, description: '可供生产领用的账面数量。' })
  issuableQuantity!: string;
  @ApiProperty({ type: String, description: '已分配且尚未领用或释放的数量，含冻结或停用批次。' })
  reservedQuantity!: string;
  @ApiProperty({ type: String, description: '物料下各可用批次尚可分配的数量合计。' })
  availableToAllocateQuantity!: string;
  @ApiProperty({ type: String, description: '各任务对此物料的有效未领取量合计。' })
  outstandingQuantity!: string;
  @ApiProperty({ type: String, description: '未完成需求减可领用账面量，最小为零。' })
  shortageQuantity!: string;
}

export class InventoryMaterialDemandDto implements OutstandingMaterialDemand {
  @ApiProperty({ type: String, nullable: true })
  workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  workOrderNo!: string | null;
  @ApiProperty({ type: String, nullable: true })
  taskId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  taskNo!: string | null;
  @ApiProperty({ type: String })
  outstandingQuantity!: string;
}

export class BatchPurchaseSourceDto {
  @ApiProperty() purchaseOrderLineId!: string;
  @ApiProperty() purchaseNo!: string;
}

class BatchDetailsDto {
  @ApiProperty({ type: String, nullable: true }) storageLocation!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) expiresOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) batchParameter!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '批次备注' }) batchRemark!:
    | string
    | null;
}

export class InventoryBatchDto extends BatchDetailsDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: '有库存时距离到期的天数，负数表示已过期',
  })
  expiryDays!: number | null;
  @ApiPropertyOptional({
    type: BatchPurchaseSourceDto,
    nullable: true,
    description: '采购入库候选批次的已确认入库行所关联的采购行。',
  })
  batchPurchaseSource?: BatchPurchaseSourceDto | null;
  @ApiPropertyOptional({
    type: Boolean,
    description: '按批次 ID 查询物料批次时返回，表示已有入库行关联采购行。',
  })
  hasPurchaseSource?: boolean;
  @ApiProperty() version!: number;
  @ApiProperty({ type: String, nullable: true }) supplierId!: string | null;
  @ApiProperty({ type: String, nullable: true }) supplierName!: string | null;
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: String })
  batchCode!: string;
  @ApiProperty({ type: String, enum: ['material', 'finished_product'] })
  kind!: InventoryKind;
  @ApiProperty({ type: String, nullable: true })
  materialId!: string | null;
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
  @ApiProperty({ type: String, description: '本批各库存状态合计的账面数量。' })
  bookQuantity!: string;
  @ApiProperty({ type: String })
  availableQuantity!: string;
  @ApiProperty({ type: String, description: '本批可领用账面量扣除生产预留后的数量。' })
  availableToAllocateQuantity!: string;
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
  correctionId!: string | null;
}

export class ShipmentOutboundInfoDto {
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty() productId!: string;
  @ApiProperty({ type: String, nullable: true }) shipmentId!: string | null;
  @ApiProperty({ type: String, nullable: true }) shipmentNo!: string | null;
  @ApiProperty({ type: String, nullable: true }) linkedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) linkedAt!: string | null;
  @ApiProperty() quantity!: number;
  @ApiProperty() unit!: string;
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
  @ApiPropertyOptional({ description: '按到货行查询时，本单对应该行的数量，已入库取更正后数量' })
  matchedReceiptQuantity?: string;
  @ApiPropertyOptional({ type: ShipmentOutboundInfoDto })
  shipmentOutbound?: ShipmentOutboundInfoDto;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '单据备注。其他入库单不使用，留空。' })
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
  materialId!: string;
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

export class OutputInboundSourceDto {
  @ApiProperty() outputId!: string;
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) cardId!: string | null;
  @ApiProperty({ type: String, nullable: true }) cardNo!: string | null;
  @ApiProperty({ type: String, nullable: true }) remark!: string | null;
}

export class OutputInboundCandidateDto extends OutputInboundSourceDto {
  @ApiProperty() productId!: string;
  @ApiProperty() productCode!: string;
  @ApiProperty() productName!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ format: 'date-time' }) confirmedAt!: string;
  @ApiProperty() version!: number;
}

export class ProductionStockLineSourceDto {
  @ApiProperty() taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty({ type: String, nullable: true }) workOrderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workOrderNo!: string | null;
  @ApiProperty() productId!: string;
  @ApiProperty() allocationId!: string;
  @ApiProperty() issueDetailId!: string;
  @ApiProperty() issueOrderId!: string;
  @ApiProperty() issueOrderNo!: string;
  @ApiProperty() issueLineNo!: number;
  @ApiProperty({ type: String, nullable: true }) issuedQuantity!: string | null;
  @ApiProperty({ type: String, nullable: true }) returnedQuantity!: string | null;
  @ApiProperty({ type: String, nullable: true }) netIssuedQuantity!: string | null;
}

export class InventoryPurchaseSourceDto {
  @ApiProperty() purchaseOrderLineId!: string;
  @ApiProperty() purchaseOrderId!: string;
  @ApiProperty() purchaseNo!: string;
  @ApiProperty() supplierId!: string;
  @ApiProperty() supplierName!: string;
  @ApiProperty() materialId!: string;
  @ApiProperty() materialCode!: string;
  @ApiProperty() unit!: string;
}

export class InventoryLineDto extends BatchDetailsDto {
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) receivedAt!: string | null;
  @ApiProperty({ type: String })
  id!: string;
  @ApiProperty({ type: Number })
  lineNo!: number;
  @ApiProperty({ type: String, nullable: true })
  materialId!: string | null;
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
  @ApiPropertyOptional({ type: String, description: '待确认发货出库单所选批次的当前可用库存。' })
  availableQuantity?: string;
  @ApiProperty({ type: String, nullable: true })
  batchSupplierName!: string | null;
  @ApiPropertyOptional({
    type: BatchPurchaseSourceDto,
    nullable: true,
    description: '采购入库草稿所选批次的已确认入库行所关联的采购行。',
  })
  batchPurchaseSource?: BatchPurchaseSourceDto | null;
  @ApiProperty({ type: String, nullable: true })
  targetMode!: string | null;
  @ApiProperty({ type: String, nullable: true })
  newBatchKey!: string | null;
  @ApiProperty({ type: Number })
  quantity!: number;
  @ApiProperty({ type: Number, nullable: true })
  effectiveQuantity!: number | null;
  @ApiProperty({ type: String, nullable: true })
  remark!: string | null;
  @ApiProperty({ type: String, nullable: true })
  transactionId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  purchaseOrderLineId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  procurementReceiptLineId!: string | null;
  @ApiProperty({ type: PurchaseInboundSourceDto, nullable: true })
  source!: PurchaseInboundSourceDto | null;
  @ApiProperty({ type: InventoryPurchaseSourceDto, nullable: true })
  purchaseSource!: InventoryPurchaseSourceDto | null;
  @ApiProperty({ type: ProductionStockLineSourceDto, nullable: true })
  productionSource!: ProductionStockLineSourceDto | null;
  @ApiProperty({ type: OutputInboundSourceDto, nullable: true })
  outputSource!: OutputInboundSourceDto | null;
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

export class OutputInboundCandidatePageDto extends StockPageMetaDto {
  @ApiProperty({ type: [OutputInboundCandidateDto] })
  items!: OutputInboundCandidateDto[];
}

export class InventoryBalancePageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryBalanceDto] })
  items!: InventoryBalanceDto[];
}

export class InventoryMaterialDemandPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryMaterialDemandDto] })
  items!: InventoryMaterialDemandDto[];
}

export class InventoryBatchPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryBatchDto] })
  items!: InventoryBatchDto[];
}

export class InventoryBatchHistoryFieldDto implements InventoryBatchHistoryField {
  @ApiProperty({ enum: Object.values(inventoryBatchHistoryFields).flat() })
  field!: InventoryBatchHistoryField['field'];
  @ApiProperty({ type: String, nullable: true }) before!: string | null;
  @ApiProperty({ type: String, nullable: true }) after!: string | null;
}

export class InventoryBatchHistoryDto {
  @ApiProperty() id!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty({ enum: Object.keys(inventoryBatchHistoryFields) })
  action!: InventoryBatchHistory['action'];
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: [InventoryBatchHistoryFieldDto] }) fields!: InventoryBatchHistoryFieldDto[];
}

export class InventoryBatchHistoryPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryBatchHistoryDto] }) items!: InventoryBatchHistoryDto[];
}

export class InventoryTransactionPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryTransactionDto] })
  items!: InventoryTransactionDto[];
}

export class InventoryOrderPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryOrderDto] })
  items!: InventoryOrderDto[];
}

export class InventoryLineCorrectionDto {
  @ApiProperty({ type: String, nullable: true }) beforeSource!: string | null;
  @ApiProperty({ type: String, nullable: true }) afterSource!: string | null;
  @ApiProperty() id!: string;
  @ApiProperty() beforeQuantity!: number;
  @ApiProperty() afterQuantity!: number;
  @ApiProperty() reason!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ type: String, nullable: true }) createdByName!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
}

export class InventoryLineCorrectionPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [InventoryLineCorrectionDto] }) items!: InventoryLineCorrectionDto[];
}

export class PurchaseInboundRecordDto implements PurchaseInboundRecord {
  @ApiProperty({ enum: ['purchase'], type: String }) sourceType!: 'purchase';
  @ApiProperty() id!: string;
  @ApiProperty() orderId!: string;
  @ApiProperty() orderNo!: string;
  @ApiProperty({ type: String, nullable: true }) receiptLineId!: string | null;
  @ApiProperty({ type: String, nullable: true }) receiptId!: string | null;
  @ApiProperty({ type: String, nullable: true }) receiptNo!: string | null;
  @ApiProperty() effectiveQuantity!: number;
  @ApiProperty() batchId!: string;
  @ApiProperty() batchCode!: string;
  @ApiProperty({ type: String, format: 'date-time' }) confirmedAt!: string;
}

export class PurchaseSourceOptionDto extends InventoryPurchaseSourceDto {
  @ApiProperty({ type: String, nullable: true }) materialName!: string | null;
  @ApiProperty() cumulativeInboundQuantity!: string;
}
export class PurchaseSourceOptionPageDto extends StockPageMetaDto {
  @ApiProperty({ type: [PurchaseSourceOptionDto] }) items!: PurchaseSourceOptionDto[];
}

class PurchaseInboundLineCheckDto {
  @ApiProperty() version!: number;
  @ApiProperty() receivedQuantity!: string;
}

export class PurchaseInboundRecordPageDto
  extends StockPageMetaDto
  implements PurchaseInboundRecordPage
{
  @ApiProperty({ type: [PurchaseInboundRecordDto] }) items!: PurchaseInboundRecordDto[];
  @ApiProperty() batchCount!: number;
  @ApiProperty() cumulativeInboundQuantity!: string;
  @ApiProperty({ type: PurchaseInboundLineCheckDto, nullable: true })
  purchaseLineCheck!: PurchaseInboundLineCheckDto | null;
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
