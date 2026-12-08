import {
  batchPriceSources,
  inventoryBatchStatuses,
  type BatchPriceSource,
  type InventoryBatchStatus,
} from '@mes/contracts/inventory';
import { pricingStatuses, type PricingStatus } from '@mes/contracts/procurement';
import { ApiProperty } from '@nestjs/swagger';
import type { InventoryPage } from '../../application/stock-queries.js';
import {
  purchasePriceStatuses,
  type BatchPricingUpdateResult,
  type InventoryBatchPricing,
  type PurchaseLineInventoryReconciliation,
  type PurchasePriceStatus,
  type PurchaseStockPrice,
  type ReconciliationBatch,
} from '../application/inventory-pricing.repository.js';

const text = { type: String };
const nullableText = { type: String, nullable: true };
const source = { ...nullableText, enum: batchPriceSources };

export class PurchaseStockPriceDto implements PurchaseStockPrice {
  @ApiProperty(text) purchaseOrderLineId!: string;
  @ApiProperty(text) purchaseOrderId!: string;
  @ApiProperty(text) purchaseNo!: string;
  @ApiProperty(text) supplierName!: string;
  @ApiProperty(text) materialVariantId!: string;
  @ApiProperty(text) variantCode!: string;
  @ApiProperty(text) unit!: string;
  @ApiProperty(nullableText) taxExclusiveAmount!: string | null;
  @ApiProperty(text) taxRatePercent!: string;
  @ApiProperty(text) giftQuantity!: string;
  @ApiProperty({ type: String, enum: pricingStatuses }) pricingStatus!: PricingStatus;
  @ApiProperty(text) cumulativeInboundQuantity!: string;
  @ApiProperty(nullableText) billableQuantity!: string | null;
  @ApiProperty(nullableText) taxInclusiveUnitPrice!: string | null;
  @ApiProperty(nullableText) accruedPurchaseAmount!: string | null;
  @ApiProperty(nullableText) purchaseUnitPrice!: string | null;
  @ApiProperty({ type: String, enum: purchasePriceStatuses })
  purchasePriceStatus!: PurchasePriceStatus;
}

class PricingPageDto {
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: Number }) page!: number;
  @ApiProperty({ type: Number }) pageSize!: number;
}

export class PurchaseStockPricePageDto
  extends PricingPageDto
  implements InventoryPage<PurchaseStockPrice>
{
  @ApiProperty({ type: [PurchaseStockPriceDto] }) items!: PurchaseStockPriceDto[];
}

export class InventoryBatchPricingDto implements InventoryBatchPricing {
  @ApiProperty(text) batchId!: string;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty(text) materialVariantId!: string;
  @ApiProperty(nullableText) physicalPurchaseOrderLineId!: string | null;
  @ApiProperty(nullableText) purchaseOrderLineId!: string | null;
  @ApiProperty(nullableText) manualUnitPrice!: string | null;
  @ApiProperty(source) priceSource!: BatchPriceSource | null;
  @ApiProperty({ type: PurchaseStockPriceDto, nullable: true })
  purchasePrice!: PurchaseStockPriceDto | null;
  @ApiProperty(nullableText) selectedUnitPrice!: string | null;
}

export class ReconciliationBatchDto implements ReconciliationBatch {
  @ApiProperty(text) batchId!: string;
  @ApiProperty(text) batchCode!: string;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: String, enum: inventoryBatchStatuses }) batchStatus!: InventoryBatchStatus;
  @ApiProperty(text) unit!: string;
  @ApiProperty(nullableText) physicalPurchaseOrderLineId!: string | null;
  @ApiProperty(nullableText) purchaseOrderLineId!: string | null;
  @ApiProperty(text) batchInboundQuantity!: string;
  @ApiProperty(text) purchaseInboundQuantity!: string;
  @ApiProperty(text) otherInboundQuantity!: string;
  @ApiProperty(source) priceSource!: BatchPriceSource | null;
  @ApiProperty(nullableText) manualUnitPrice!: string | null;
}

export class ReconciliationBatchPageDto
  extends PricingPageDto
  implements InventoryPage<ReconciliationBatch>
{
  @ApiProperty({ type: [ReconciliationBatchDto] }) items!: ReconciliationBatchDto[];
}

export class PurchaseLineInventoryReconciliationDto implements PurchaseLineInventoryReconciliation {
  @ApiProperty({ type: PurchaseStockPriceDto }) purchasePrice!: PurchaseStockPriceDto;
  @ApiProperty(text) linkedBatchInboundQuantity!: string;
  @ApiProperty(text) cumulativeInboundQuantity!: string;
  @ApiProperty(text) quantityDifference!: string;
  @ApiProperty({ type: ReconciliationBatchPageDto }) batches!: ReconciliationBatchPageDto;
}

export class BatchPricingUpdateResultDto implements BatchPricingUpdateResult {
  @ApiProperty(text) id!: string;
  @ApiProperty({ type: Number }) version!: number;
}
