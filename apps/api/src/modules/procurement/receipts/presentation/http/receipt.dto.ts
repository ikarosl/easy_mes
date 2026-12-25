import {
  procurementMaxLength,
  purchaseReceiptMaxLines,
  purchaseReceiptMaxQuantity,
} from '@mes/contracts/procurement';
import { toBeijingISOString } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { SupplierQueryDto } from '../../../presentation/http/supplier.dto.js';
import type {
  ConfirmReceiptInput,
  PurchaseReceiptPage,
  ReceiptDetail,
  ReceiptHandling,
  ReceiptLine,
  ReceiptLineLocation,
  ReceiptListItem,
  ReceiptMatchedLine,
  ReceiptPage,
  ReceiptPurchaseOrderDetail,
  ReceiptPurchaseOrderLine,
  ReceiptPurchaseOrderOption,
  ReceiptSource,
  ReceiptSummary,
  VoidReceiptInput,
} from '../../application/purchase-receipt.js';

const versionMax = 4_294_967_295;
const idSchema = { pattern: databaseIdPattern.source, example: '1' };
const positiveVersion = { type: 'integer' as const, minimum: 1, maximum: versionMax };
const IsDatabaseId = () =>
  ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

function isReceiptDateTime(value: unknown): boolean {
  if (typeof value !== 'string' || /\.\d{4}/.test(value)) return false;
  try {
    const beijing = toBeijingISOString(value);
    return /^\d{4}-/.test(beijing) && beijing >= '1000-01-01';
  } catch {
    return false;
  }
}

export class ReceiptQueryDto extends SupplierQueryDto {
  @ApiPropertyOptional({
    maxLength: procurementMaxLength.receiptNo,
    description: '按完整到货单号精确筛选',
  })
  @IsOptional()
  @IsString()
  @MaxTextLength(procurementMaxLength.receiptNo)
  receiptNo?: string;

  @ApiPropertyOptional({ ...idSchema, description: '按采购明细 ID 筛选，返回该行历次到货' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsDatabaseId()
  purchaseOrderLineId?: string;

  @ApiPropertyOptional({ description: '是否已作废' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  voided?: boolean;
}

export class ReceiptHandlingQueryDto extends PickType(SupplierQueryDto, ['page', 'pageSize']) {}

export class ReceiptIdParamDto {
  @ApiProperty(idSchema)
  @IsDatabaseId()
  id!: string;
}

class ReceiptVersionDto {
  @ApiProperty(positiveVersion)
  @IsInt()
  @Min(1)
  @Max(versionMax)
  version!: number;
}

class ConfirmReceiptLineDto extends ReceiptVersionDto {
  @ApiProperty(idSchema)
  @IsDatabaseId()
  purchaseOrderLineId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: purchaseReceiptMaxQuantity })
  @IsInt()
  @Min(1)
  @Max(purchaseReceiptMaxQuantity)
  receivedQuantity!: number;

  @ApiPropertyOptional({ description: '登记已结束采购行的免费补发' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsBoolean()
  freeReplacement?: boolean;
}

export class ConfirmReceiptDto implements ConfirmReceiptInput {
  @ApiProperty(idSchema)
  @IsDatabaseId()
  purchaseOrderId!: string;

  @ApiProperty(positiveVersion)
  @IsInt()
  @Min(1)
  @Max(versionMax)
  purchaseOrderVersion!: number;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T09:00:00.000+08:00' })
  @ValidateBy({ name: 'receiptDateTime', validator: { validate: isReceiptDateTime } })
  receivedAt!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: procurementMaxLength.handoverEvidence,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(procurementMaxLength.handoverEvidence)
  handoverEvidence?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: procurementMaxLength.receiptRemark,
  })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxTextLength(procurementMaxLength.receiptRemark)
  remark?: string | null;

  @ApiProperty({ type: [ConfirmReceiptLineDto], minItems: 1, maxItems: purchaseReceiptMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(purchaseReceiptMaxLines)
  @ArrayUnique((item?: ConfirmReceiptLineDto) => item?.purchaseOrderLineId)
  @ValidateNested({ each: true })
  @Type(() => ConfirmReceiptLineDto)
  lines!: ConfirmReceiptLineDto[];
}

class VoidReceiptLineDto extends ReceiptVersionDto {
  @ApiProperty(idSchema)
  @IsDatabaseId()
  receiptLineId!: string;
}

export class VoidReceiptDto extends ReceiptVersionDto implements VoidReceiptInput {
  @ApiProperty({ minLength: 1, maxLength: procurementMaxLength.reason })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(procurementMaxLength.reason)
  reason!: string;

  @ApiProperty({ type: [VoidReceiptLineDto], minItems: 1, maxItems: purchaseReceiptMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(purchaseReceiptMaxLines)
  @ArrayUnique((item?: VoidReceiptLineDto) => item?.receiptLineId)
  @ValidateNested({ each: true })
  @Type(() => VoidReceiptLineDto)
  lines!: VoidReceiptLineDto[];
}

export class RecordReceiptHandlingDto {
  @ApiProperty({ minLength: 1, maxLength: procurementMaxLength.handlingNote })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(procurementMaxLength.handlingNote)
  note!: string;
}

export class ReceiptCommandResultDto {
  @ApiProperty(idSchema)
  id!: string;
}

export class ReceiptSummaryDto implements ReceiptSummary {
  @ApiProperty(idSchema)
  id!: string;
  @ApiProperty()
  receiptNo!: string;
  @ApiProperty(idSchema)
  purchaseOrderId!: string;
  @ApiProperty()
  purchaseNo!: string;
  @ApiProperty()
  supplierName!: string;
  @ApiProperty({ format: 'date-time' })
  receivedAt!: string;
  @ApiProperty()
  isVoided!: boolean;
  @ApiProperty({ type: 'integer' })
  lineCount!: number;
}

class ReceiptMatchedLineDto implements ReceiptMatchedLine {
  @ApiProperty(idSchema)
  receiptLineId!: string;
  @ApiProperty({ type: 'integer' })
  receivedQuantity!: number;
  @ApiProperty()
  unit!: string;
}

class ReceiptListItemDto extends ReceiptSummaryDto implements ReceiptListItem {
  @ApiPropertyOptional({
    type: ReceiptMatchedLineDto,
    description: '按采购行筛选时返回本次到货的明细',
  })
  matchedLine?: ReceiptMatchedLineDto;
}

export class ReceiptLineDto extends ReceiptVersionDto implements ReceiptLine {
  @ApiProperty({ type: String })
  cumulativeInboundQuantity!: string;
  @ApiPropertyOptional({
    type: 'integer',
    description: '有采购入库查看权限时返回关联采购入库单张数',
  })
  inboundOrderCount?: number;
  @ApiPropertyOptional({ description: '只关联一张入库单时返回单号' })
  singleInboundOrderNo?: string;
  @ApiProperty(idSchema)
  id!: string;
  @ApiProperty(idSchema)
  receiptId!: string;
  @ApiProperty(idSchema)
  purchaseOrderLineId!: string;
  @ApiProperty({ type: 'integer' })
  lineNo!: number;
  @ApiProperty()
  materialName!: string;
  @ApiProperty()
  materialCode!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty({ type: 'integer' })
  receivedQuantity!: number;
}

export class ReceiptDetailDto extends ReceiptSummaryDto implements ReceiptDetail {
  @ApiProperty({ type: String, nullable: true })
  handoverEvidence!: string | null;
  @ApiProperty({ type: String, nullable: true })
  remark!: string | null;
  @ApiProperty(idSchema)
  createdBy!: string;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, nullable: true })
  voidReason!: string | null;
  @ApiProperty({ type: String, nullable: true, ...idSchema })
  voidedBy!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  voidedAt!: string | null;
  @ApiProperty(positiveVersion)
  version!: number;
  @ApiProperty({ type: [ReceiptLineDto] })
  lines!: ReceiptLineDto[];
}

export class ReceiptLineLocationDto implements ReceiptLineLocation {
  @ApiProperty(idSchema)
  receiptId!: string;
  @ApiProperty(idSchema)
  receiptLineId!: string;
}

class ReceiptHandlingDto implements ReceiptHandling {
  @ApiProperty(idSchema)
  id!: string;
  @ApiProperty()
  note!: string;
  @ApiProperty(idSchema)
  createdBy!: string;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

class ReceiptPaginationDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;
  @ApiProperty({ type: 'integer', minimum: 1 })
  page!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 })
  pageSize!: number;
}

export class ReceiptHandlingPageDto
  extends ReceiptPaginationDto
  implements ReceiptPage<ReceiptHandling>
{
  @ApiProperty({ type: [ReceiptHandlingDto] })
  items!: ReceiptHandlingDto[];
}

class ReceiptPurchaseOrderOptionDto
  extends ReceiptVersionDto
  implements ReceiptPurchaseOrderOption
{
  @ApiProperty(idSchema)
  id!: string;
  @ApiProperty()
  purchaseNo!: string;
  @ApiProperty()
  supplierName!: string;
  @ApiProperty({ enum: ['ordered', 'completed'] })
  status!: ReceiptPurchaseOrderOption['status'];
  @ApiProperty({ type: 'integer' })
  lineCount!: number;
}

class ReceiptPurchaseOrderLineDto extends ReceiptVersionDto implements ReceiptPurchaseOrderLine {
  @ApiProperty(idSchema)
  id!: string;
  @ApiProperty({ type: 'integer' })
  lineNo!: number;
  @ApiProperty()
  materialName!: string;
  @ApiProperty()
  materialCode!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty({ type: 'integer' })
  plannedQuantity!: number;
  @ApiProperty({ description: '采购行有效到货的累计数量', example: '121' })
  receivedQuantity!: string;
  @ApiProperty({ enum: ['open', 'closed'] })
  status!: ReceiptPurchaseOrderLine['status'];
  @ApiProperty()
  canReceive!: boolean;
}

class ReceiptSourceDto
  extends IntersectionType(
    PickType(ReceiptSummaryDto, ['purchaseNo']),
    PickType(ReceiptPurchaseOrderLineDto, ['materialName']),
  )
  implements ReceiptSource {}

export class ReceiptPageDto extends ReceiptPaginationDto implements PurchaseReceiptPage {
  @ApiProperty({ type: [ReceiptListItemDto] })
  items!: ReceiptListItemDto[];

  @ApiPropertyOptional({
    type: ReceiptSourceDto,
    nullable: true,
    description: '按采购行筛选时返回来源；没有可查的采购行时为 null。',
  })
  source?: ReceiptSourceDto | null;
}

export class ReceiptPurchaseOrderDetailDto
  extends ReceiptPurchaseOrderOptionDto
  implements ReceiptPurchaseOrderDetail
{
  @ApiProperty({ type: [ReceiptPurchaseOrderLineDto] })
  lines!: ReceiptPurchaseOrderLineDto[];
}

export class ReceiptPurchaseOrderOptionPageDto
  extends ReceiptPaginationDto
  implements ReceiptPage<ReceiptPurchaseOrderOption>
{
  @ApiProperty({ type: [ReceiptPurchaseOrderOptionDto] })
  items!: ReceiptPurchaseOrderOptionDto[];
}
