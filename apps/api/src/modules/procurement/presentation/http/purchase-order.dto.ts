import {
  procurementMaxLength,
  purchaseLineStatusLabels,
  purchaseOrderHistoryActions,
  purchaseOrderStatuses,
  type PurchaseOrderHistoryAction,
} from '@mes/contracts/procurement';
import { PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT } from '@mes/utils/procurement-amount';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsObject,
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
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  PurchaseOrderHistoryItem,
  PurchasePage,
} from '../../application/ports/purchase-order.repository.js';
import type { PurchaseDemandTask } from '../../domain/purchase-demand.js';
import {
  purchaseHistoryFields,
  type PurchaseHistoryFieldChange,
  type PurchaseLineHistoryChange,
} from '../../domain/purchase-order-history.js';
import {
  purchaseBillingStatuses,
  purchaseLineLimit,
  purchaseQuantityMax,
  purchaseVersionMax,
  type PurchaseLineDetails,
  type PurchaseLineStatus,
  type PurchaseOrderDetails,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
} from '../../domain/purchase-order.js';
import { PurchasePageQueryDto, SupplierQueryDto } from './supplier.dto.js';

const databaseId = { type: String, pattern: databaseIdPattern.source, example: '1' };
const validateDatabaseId = () =>
  ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const amountText = { type: String, nullable: true, maxLength: 100 };
const nullableText = { type: String, nullable: true };
const versionField = { type: 'integer', minimum: 1, maximum: purchaseVersionMax } as const;
const quantityField = { type: 'integer', minimum: 1, maximum: purchaseQuantityMax } as const;
const giftQuantityPattern = /^(0|[1-9][0-9]{0,19})$/;
const purchaseSources = ['independent', 'demand'] as const;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class PurchaseIdParamDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  id!: string;
}

export class PurchaseQueryDto extends PurchasePageQueryDto {
  @ApiPropertyOptional({
    maxLength: procurementMaxLength.keyword,
    description: '采购单号，支持完整编号、前缀、八位日期或片段。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.keyword)
  purchaseNo?: string;

  @ApiPropertyOptional({
    maxLength: procurementMaxLength.keyword,
    description: '按供应商当前名称包含匹配。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.keyword)
  supplierName?: string;

  @ApiPropertyOptional({
    maxLength: procurementMaxLength.keyword,
    description: '制单时的生产任务号，支持完整编号、前缀、八位日期或片段。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.keyword)
  taskNo?: string;

  @ApiPropertyOptional({ enum: purchaseOrderStatuses })
  @IsOptional()
  @IsIn(purchaseOrderStatuses)
  status?: PurchaseOrderStatus;

  @ApiPropertyOptional(databaseId)
  @IsOptional()
  @validateDatabaseId()
  supplierId?: string;

  @ApiPropertyOptional({ enum: purchaseSources, description: '独立备料采购或按需求采购。' })
  @IsOptional()
  @IsIn(purchaseSources)
  source?: (typeof purchaseSources)[number];

  @ApiPropertyOptional(databaseId)
  @IsOptional()
  @validateDatabaseId()
  taskId?: string;

  @ApiPropertyOptional({
    ...databaseId,
    description: '按制单时关联的需求行查询，需查看库存和批次流水权限。',
  })
  @IsOptional()
  @validateDatabaseId()
  demandId?: string;
}

export class PurchaseHistoryQueryDto extends PurchasePageQueryDto {
  @ApiPropertyOptional({ ...databaseId, description: '只查询本单内该物料发生变化的记录。' })
  @IsOptional()
  @validateDatabaseId()
  materialId?: string;
}

export class PurchaseAmountsDto {
  @ApiPropertyOptional({
    ...amountText,
    description: '无税单价。金额更正时省略保留原值，留空清除。',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxExclusiveAmount?: string | null;

  @ApiPropertyOptional({
    ...amountText,
    description: `百分比。保存草稿时默认 ${PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT}，金额更正时省略保留原值，留空恢复默认值。`,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxRatePercent?: string | null;
}

export class PurchaseDraftLineDto extends PurchaseAmountsDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  materialId!: string;

  @ApiProperty(quantityField)
  @IsInt()
  @Min(1)
  @Max(purchaseQuantityMax)
  plannedQuantity!: number;
}

export class PurchaseDraftDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  supplierId!: string;

  @ApiPropertyOptional({ ...nullableText, maxLength: procurementMaxLength.orderRemark })
  @IsOptional()
  @IsString()
  @MaxTextLength(procurementMaxLength.orderRemark)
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
  @ApiProperty({ type: String, minLength: 1, maxLength: procurementMaxLength.reason })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxTextLength(procurementMaxLength.reason)
  reason!: string;
}

export class PurchasePriceDto extends DocumentVersionDto {
  @ApiProperty({ type: String, pattern: giftQuantityPattern.source, example: '0' })
  @Matches(giftQuantityPattern)
  giftQuantity!: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: procurementMaxLength.pricingNote,
    nullable: true,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.pricingNote)
  remark?: string | null;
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

  @ApiProperty({
    ...databaseId,
    nullable: true,
    description: '按需求采购的生产任务 ID，独立备料采购为空。',
  })
  taskId!: string | null;

  @ApiProperty({ ...nullableText, description: '制单时的生产任务号，独立备料采购为空。' })
  taskNo!: string | null;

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

export class PurchaseDemandSourceDto {
  @ApiProperty(databaseId) demandId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty() outstandingQuantity!: string;
}
export class PurchaseLineDto extends DocumentResultDto implements PurchaseLineDetails {
  @ApiPropertyOptional({ type: [PurchaseDemandSourceDto] })
  demandSources?: PurchaseDemandSourceDto[];
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    description: '有到货查看权限且采购行处于进行中或已结束时返回，含作废单。0 表示尚无到货。',
  })
  receiptCount?: number;

  @ApiPropertyOptional({
    description: '有到货查看权限且采购行处于进行中或已结束时，仅在该行只有一张到货单时返回。',
  })
  singleReceiptNo?: string;

  @ApiProperty(databaseId)
  orderId!: string;

  @ApiProperty({ type: 'integer' })
  lineNo!: number;

  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty(nullableText)
  materialName!: string | null;

  @ApiProperty()
  unit!: string;

  @ApiProperty(quantityField)
  plannedQuantity!: number;

  @ApiProperty({ type: String })
  giftQuantity!: string;

  @ApiProperty(nullableText)
  pricingNote!: string | null;

  @ApiProperty(amountText)
  taxExclusiveAmount!: string | null;

  @ApiProperty()
  taxRatePercent!: string;

  @ApiProperty({ ...nullableText, description: '按计划量、无税单价和税率计算的含税总额。' })
  totalAmount!: string | null;

  @ApiProperty({ enum: Object.keys(purchaseLineStatusLabels) })
  status!: PurchaseLineStatus;

  @ApiProperty(versionField)
  version!: number;

  @ApiProperty({ type: String })
  receivedQuantity!: string;

  @ApiProperty({ type: String })
  cumulativeInboundQuantity!: string;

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

export class PurchaseDemandTaskQueryDto extends PurchasePageQueryDto {
  @ApiPropertyOptional({
    maxLength: procurementMaxLength.keyword,
    description: '生产任务号，支持完整编号、前缀、八位日期或片段。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.keyword)
  taskNo?: string;

  @ApiPropertyOptional({
    maxLength: procurementMaxLength.keyword,
    description: '按生产任务的产品型号包含匹配。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(procurementMaxLength.keyword)
  productModel?: string;
}

export class PurchaseDemandTaskDto implements PurchaseDemandTask {
  @ApiProperty(databaseId) taskId!: string;
  @ApiProperty() taskNo!: string;
  @ApiProperty(nullableText) productModel!: string | null;
  @ApiProperty(nullableText) productCode!: string | null;
  @ApiProperty(nullableText) productName!: string | null;
}

export class PurchaseDemandTaskPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseDemandTaskDto] }) items!: PurchaseDemandTaskDto[];
}

export class PurchaseDemandQueryDto extends SupplierQueryDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  taskId!: string;

  @ApiPropertyOptional({
    description: '刷新已选物料时传入逗号分隔的物料 ID，最多 100 个，忽略关键词。',
  })
  @IsOptional()
  @IsString()
  @ValidateBy({
    name: 'materialIds',
    validator: {
      validate(value: unknown) {
        if (typeof value !== 'string') return false;
        const ids = value.split(',');
        return ids.length <= purchaseLineLimit && ids.every(isDatabaseId);
      },
    },
  })
  materialIds?: string;
}
export class PurchaseDemandDto {
  @ApiProperty(databaseId) materialId!: string;
  @ApiProperty() materialCode!: string;
  @ApiProperty() materialName!: string;
  @ApiProperty() unit!: string;
  @ApiProperty({ type: [PurchaseDemandSourceDto] }) sources!: PurchaseDemandSourceDto[];
  @ApiProperty({ description: '本任务该物料的未完成需求合计。' }) outstandingQuantity!: string;
  @ApiProperty({ description: '全仓共享的可用库存。' }) availableQuantity!: string;
  @ApiProperty({ description: '本任务已下采购单中进行中采购行的未入库量合计。' })
  pendingQuantity!: string;
  @ApiProperty({ description: '本任务采购单草稿的计划量合计。' }) draftQuantity!: string;
  @ApiProperty() suggestedQuantity!: string;
  @ApiProperty(nullableText) blockedReason!: string | null;
  @ApiProperty() fingerprint!: string;
}
export class PurchaseDemandPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseDemandDto] }) items!: PurchaseDemandDto[];
}
export class DemandPurchaseLineDto extends PurchaseAmountsDto {
  @ApiProperty(databaseId) @validateDatabaseId() supplierId!: string;
  @ApiProperty({ maxLength: 50 }) @IsString() @MaxLength(50) @Matches(/\S/) materialCode!: string;
  @ApiProperty() @IsString() @Matches(/^[0-9a-f]{64}$/) fingerprint!: string;
  @ApiProperty(quantityField) @IsInt() @Min(1) @Max(purchaseQuantityMax) plannedQuantity!: number;
}
export class DemandPurchaseDto {
  @ApiProperty(databaseId)
  @validateDatabaseId()
  taskId!: string;

  @ApiProperty({ type: [DemandPurchaseLineDto], minItems: 1, maxItems: purchaseLineLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(purchaseLineLimit)
  @ValidateNested({ each: true })
  @IsObject({ each: true })
  @Type(() => DemandPurchaseLineDto)
  lines!: DemandPurchaseLineDto[];
}
export class DemandPurchaseResultDto {
  @ApiProperty({ type: [String] }) ids!: string[];
}

export class PurchasePageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseSummaryDto] })
  items!: PurchaseSummaryDto[];
}

export class PurchaseHistoryFieldChangeDto implements PurchaseHistoryFieldChange {
  @ApiProperty({ enum: purchaseHistoryFields })
  field!: PurchaseHistoryFieldChange['field'];

  @ApiProperty(nullableText)
  before!: string | null;

  @ApiProperty(nullableText)
  after!: string | null;
}

export class PurchaseLineHistoryChangeDto implements PurchaseLineHistoryChange {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty({ enum: ['added', 'removed', 'updated'] })
  kind!: PurchaseLineHistoryChange['kind'];

  @ApiProperty({ type: [PurchaseHistoryFieldChangeDto] })
  fields!: PurchaseHistoryFieldChangeDto[];
}

export class PurchaseOrderHistoryItemDto implements PurchaseOrderHistoryItem {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ enum: Object.keys(purchaseOrderHistoryActions) })
  action!: PurchaseOrderHistoryAction;

  @ApiProperty({ type: String, example: '0', description: '系统操作的账号 ID 为 0。' })
  actorId!: string;

  @ApiProperty(nullableText)
  actorName!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty(nullableText)
  reason!: string | null;

  @ApiProperty({ type: [PurchaseHistoryFieldChangeDto] })
  orderChanges!: PurchaseHistoryFieldChangeDto[];

  @ApiProperty({ type: [PurchaseLineHistoryChangeDto] })
  lineChanges!: PurchaseLineHistoryChangeDto[];
}

export class PurchaseOrderHistoryPageDto
  extends PurchasePaginationDto
  implements PurchasePage<PurchaseOrderHistoryItemDto>
{
  @ApiProperty({ type: [PurchaseOrderHistoryItemDto] })
  items!: PurchaseOrderHistoryItemDto[];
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
  materialId!: string;

  @ApiProperty()
  materialCode!: string;

  @ApiProperty()
  materialName!: string;

  @ApiProperty()
  unit!: string;
}

export class PurchaseMaterialPageDto extends PurchasePaginationDto {
  @ApiProperty({ type: [PurchaseMaterialOptionDto] })
  items!: PurchaseMaterialOptionDto[];
}
