import {
  pricingStatuses,
  purchaseLineStatusLabels,
  purchaseOrderStatuses,
  type PricingStatus,
} from '@mes/contracts/procurement';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  purchaseBillingStatuses,
  purchaseLineLimit,
  purchaseQuantityMax,
  purchaseTextMax,
  purchaseVersionMax,
  type PurchaseLineDetails,
  type PurchaseLineStatus,
  type PurchaseOrderDetails,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
  type PurchaseOriginOption,
} from '../../domain/purchase-order.js';
import { SupplierQueryDto } from './supplier.dto.js';

const databaseId = { type: String, pattern: databaseIdPattern.source, example: '1' };
const validateDatabaseId = () =>
  ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const amountText = { type: String, nullable: true, maxLength: 100 };
const nullableText = { type: String, nullable: true };
const versionField = { type: 'integer', minimum: 1, maximum: purchaseVersionMax } as const;
const quantityField = { type: 'integer', minimum: 1, maximum: purchaseQuantityMax } as const;
const giftQuantityPattern = /^(0|[1-9][0-9]{0,19})$/;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class PurchaseIdParamDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  id!: string;
}

export class PurchaseQueryDto extends SupplierQueryDto {
  @ApiPropertyOptional({ enum: purchaseOrderStatuses })
  @IsOptional()
  @IsIn(purchaseOrderStatuses)
  status?: PurchaseOrderStatus;

  @ApiPropertyOptional(databaseId)
  @IsOptional()
  @validateDatabaseId()
  supplierId?: string;
}

export class PurchaseOriginsQueryDto extends SupplierQueryDto {
  @ApiPropertyOptional(databaseId)
  @IsOptional()
  @validateDatabaseId()
  materialVariantId?: string;
}

export class PurchaseAmountsDto {
  @ApiPropertyOptional(amountText)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxExclusiveAmount?: string | null;

  @ApiPropertyOptional(amountText)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxInclusiveAmount?: string | null;

  @ApiPropertyOptional({ ...amountText, default: '13' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxRatePercent?: string | null;

  @ApiPropertyOptional({ ...nullableText, maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  manualTotalAmount?: string | null;
}

export class PurchaseDraftLineDto extends PurchaseAmountsDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  materialVariantId!: string;

  @ApiProperty(quantityField)
  @IsInt()
  @Min(1)
  @Max(purchaseQuantityMax)
  plannedQuantity!: number;

  @ApiPropertyOptional({ ...databaseId, nullable: true })
  @IsOptional()
  @validateDatabaseId()
  originOrderLineId?: string | null;
}

export class PurchaseDraftDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  supplierId!: string;

  @ApiPropertyOptional({ ...nullableText, maxLength: purchaseTextMax })
  @IsOptional()
  @IsString()
  @MaxLength(purchaseTextMax)
  remark?: string | null;

  @ApiProperty({ type: [PurchaseDraftLineDto], minItems: 1, maxItems: purchaseLineLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(purchaseLineLimit)
  @ValidateNested({ each: true })
  @Type(() => PurchaseDraftLineDto)
  lines!: PurchaseDraftLineDto[];
}

export class EditPurchaseDraftDto extends PurchaseDraftDto {
  @ApiProperty(versionField)
  @IsInt()
  @Min(1)
  @Max(purchaseVersionMax)
  version!: number;
}

export class DocumentVersionDto {
  @ApiProperty(versionField)
  @IsInt()
  @Min(1)
  @Max(purchaseVersionMax)
  version!: number;
}

export class DocumentReasonDto extends DocumentVersionDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: purchaseTextMax })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(purchaseTextMax)
  reason!: string;
}

export class PurchasePriceDto extends DocumentReasonDto {
  @ApiProperty({ type: String, pattern: giftQuantityPattern.source, example: '0' })
  @Matches(giftQuantityPattern)
  giftQuantity!: string;

  @ApiProperty({ enum: pricingStatuses })
  @IsIn(pricingStatuses)
  pricingStatus!: PricingStatus;
}

export class CorrectPurchaseLineDto extends PurchaseAmountsDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  id!: string;

  @ApiProperty(versionField)
  @IsInt()
  @Min(1)
  @Max(purchaseVersionMax)
  version!: number;
}

export class CorrectPurchaseAmountsDto extends DocumentReasonDto {
  @ApiProperty({ type: [CorrectPurchaseLineDto], minItems: 1, maxItems: purchaseLineLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(purchaseLineLimit)
  @ValidateNested({ each: true })
  @Type(() => CorrectPurchaseLineDto)
  lines!: CorrectPurchaseLineDto[];
}

export class DocumentResultDto {
  @ApiProperty(databaseId)
  id!: string;
}

export class PurchaseSummaryDto extends DocumentResultDto implements PurchaseOrderSummary {
  @ApiProperty()
  purchaseNo!: string;

  @ApiProperty(databaseId)
  supplierId!: string;

  @ApiProperty()
  supplierName!: string;

  @ApiProperty({ enum: purchaseOrderStatuses })
  status!: PurchaseOrderStatus;

  @ApiProperty(nullableText)
  remark!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ ...nullableText, format: 'date-time' })
  orderedAt!: string | null;

  @ApiProperty({ type: 'integer' })
  lineCount!: number;

  @ApiProperty(versionField)
  version!: number;
}

export class PurchaseLineDto extends DocumentResultDto implements PurchaseLineDetails {
  @ApiProperty(databaseId)
  orderId!: string;

  @ApiProperty({ type: 'integer' })
  lineNo!: number;

  @ApiProperty(databaseId)
  materialVariantId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty(nullableText)
  materialName!: string | null;

  @ApiProperty()
  variantCode!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty(quantityField)
  plannedQuantity!: number;

  @ApiProperty({ type: String })
  giftQuantity!: string;

  @ApiProperty({ enum: pricingStatuses })
  pricingStatus!: PricingStatus;

  @ApiProperty(nullableText)
  pricingNote!: string | null;

  @ApiProperty({ ...databaseId, nullable: true })
  originOrderLineId!: string | null;

  @ApiProperty({ ...databaseId, nullable: true })
  originOrderId!: string | null;

  @ApiProperty(nullableText)
  originPurchaseNo!: string | null;

  @ApiProperty(amountText)
  taxExclusiveAmount!: string | null;

  @ApiProperty(amountText)
  taxInclusiveAmount!: string | null;

  @ApiProperty()
  taxRatePercent!: string;

  @ApiProperty(nullableText)
  totalAmount!: string | null;

  @ApiProperty({ type: String, enum: ['manual', 'calculated'], nullable: true })
  totalAmountSource!: PurchaseLineDetails['totalAmountSource'];

  @ApiProperty({ enum: Object.keys(purchaseLineStatusLabels) })
  status!: PurchaseLineStatus;

  @ApiProperty(versionField)
  version!: number;

  @ApiProperty({ type: String })
  receivedQuantity!: string;

  @ApiProperty(nullableText)
  billableQuantity!: string | null;

  @ApiProperty(nullableText)
  billableAmount!: string | null;

  @ApiProperty({ enum: purchaseBillingStatuses })
  billingStatus!: PurchaseLineDetails['billingStatus'];
}

export class PurchaseDetailDto extends PurchaseSummaryDto implements PurchaseOrderDetails {
  @ApiProperty({ type: [PurchaseLineDto] })
  lines!: PurchaseLineDto[];

  @ApiProperty()
  canCancel!: boolean;
}

class PurchasePaginationDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 })
  pageSize!: number;
}

export class PurchasePageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseSummaryDto] })
  items!: PurchaseSummaryDto[];
}

export class PurchaseSupplierOptionDto extends DocumentResultDto {
  @ApiProperty()
  supplierName!: string;
}

export class PurchaseSupplierPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseSupplierOptionDto] })
  items!: PurchaseSupplierOptionDto[];
}

export class PurchaseMaterialOptionDto {
  @ApiProperty(databaseId)
  materialVariantId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  materialName!: string;

  @ApiProperty()
  variantCode!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty({ type: 'integer', enum: [0, 1] })
  variantStatus!: number;
}

export class PurchaseMaterialPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseMaterialOptionDto] })
  items!: PurchaseMaterialOptionDto[];
}

export class PurchaseOriginOptionDto extends DocumentResultDto implements PurchaseOriginOption {
  @ApiProperty({ type: 'integer' })
  lineNo!: number;

  @ApiProperty(databaseId)
  orderId!: string;

  @ApiProperty()
  purchaseNo!: string;

  @ApiProperty()
  supplierName!: string;

  @ApiProperty(databaseId)
  materialVariantId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty(nullableText)
  materialName!: string | null;

  @ApiProperty()
  variantCode!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty(quantityField)
  plannedQuantity!: number;
}

export class PurchaseOriginPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseOriginOptionDto] })
  items!: PurchaseOriginOptionDto[];
}
