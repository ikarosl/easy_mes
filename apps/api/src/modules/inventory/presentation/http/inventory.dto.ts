import {
  inventoryBatchStatuses,
  inventoryDirections,
  inventoryItemKinds,
  inventoryMaxLength,
  inventoryMaxLines,
  inventoryMaxQuantity,
  inventoryOrderStatuses,
  inventorySourceTypes,
  inventoryTargetModes,
  outputInboundLimit,
  shipmentLinkStatuses,
  type InventorySourceType,
  type InventoryTargetMode,
} from '@mes/contracts/inventory';
import { normalizeDateOnly, toBeijingISOString } from '@mes/utils';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { isDatabaseId, databaseIdPattern } from '../../../../common/persistence/database-id.js';
import type { InventoryDirection, InventoryKind } from '../../application/stock-queries.js';

const idField = { type: String, pattern: databaseIdPattern.source };
const validId = () => ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } });
const optional = () => ValidateIf((_object: unknown, value: unknown) => value !== undefined);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const queryNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

export class InventoryPageQueryDto {
  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @IsOptional()
  @Transform(queryNumber)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 10 })
  @IsOptional()
  @Transform(queryNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
class SearchDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  keyword?: string;
}
export class InventoryKindDto {
  @ApiProperty({ enum: inventoryItemKinds }) @IsIn(inventoryItemKinds) kind!: InventoryKind;
}
export class InventoryOptionQueryDto extends IntersectionType(SearchDto, InventoryKindDto) {}
export class InventoryBalanceQueryDto extends SearchDto {
  @ApiPropertyOptional(idField) @optional() @validId() materialId?: string;
}
export class InventoryMaterialParamDto {
  @ApiProperty(idField) @validId() materialId!: string;
}
export class InventoryMaterialDemandQueryDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({
    ...idField,
    description: '选定工单时列该工单下的任务。省略时列工单汇总和独立任务。',
  })
  @optional()
  @validId()
  workOrderId?: string;
}
export class InventoryBatchQueryDto extends IntersectionType(
  InventoryPageQueryDto,
  InventoryKindDto,
) {
  @ApiPropertyOptional(idField) @optional() @validId() materialId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() productId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() batchId?: string;
  @ApiPropertyOptional({ enum: inventoryBatchStatuses })
  @optional()
  @IsIn(inventoryBatchStatuses)
  batchStatus?: string;
  @ApiPropertyOptional({ type: Boolean, description: '仅列出可用库存大于零的批次' })
  @optional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  positiveAvailableOnly?: boolean;
  @ApiPropertyOptional({ type: Boolean, description: '仅列出仍有库存可分配的批次' })
  @optional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  positiveAvailableToAllocateOnly?: boolean;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '库存批号，完整批号精确匹配，也可输入日期、前缀或片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  batchCode?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '物料或产品的编码或名称',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  itemKeyword?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '供应商名称，仅用于物料批次',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  supplierName?: string;
}
export class InventoryBatchCodeQueryDto {
  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: inventoryMaxLength.keyword,
    description: '精确匹配库存批号',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(inventoryMaxLength.keyword)
  batchCode?: string;
}
export class InventoryBatchOptionQueryDto extends InventoryBatchQueryDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: inventoryMaxLength.keyword,
    description: '库存分配中限定的完整库存批号，与候选搜索条件同时生效',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(inventoryMaxLength.keyword)
  exactBatchCode?: string;
  @ApiPropertyOptional({ type: Boolean, description: '只选择其他入库批次' })
  @optional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  forOtherInbound?: boolean;
}
export class InventoryLedgerQueryDto extends InventoryPageQueryDto {
  @ApiProperty(idField) @validId() batchId!: string;
  @ApiPropertyOptional(idField) @optional() @validId() transactionId?: string;
}
export class InventoryOrderSourceQueryDto {
  @ApiPropertyOptional({ enum: inventorySourceTypes })
  @optional()
  @IsIn(inventorySourceTypes)
  sourceType?: InventorySourceType;
}
export class InventoryOrderQueryDto extends IntersectionType(
  InventoryPageQueryDto,
  InventoryKindDto,
  InventoryOrderSourceQueryDto,
) {
  @ApiPropertyOptional({ enum: inventoryOrderStatuses })
  @optional()
  @IsIn(inventoryOrderStatuses)
  status?: string;
  @ApiPropertyOptional({
    enum: shipmentLinkStatuses,
    description: '发货出库关联状态，待关联不含已取消单据',
  })
  @optional()
  @IsIn(shipmentLinkStatuses)
  shipmentLinkStatus?: (typeof shipmentLinkStatuses)[number];
  @ApiPropertyOptional(idField) @optional() @validId() procurementReceiptLineId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() purchaseOrderLineId?: string;
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '完整到货单号' })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  receiptNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '出入库单号，完整单号精确匹配，也可输入部分单号',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  orderNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '按明细中的物料或产品编码、名称查询',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  itemKeyword?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '库存批号，完整批号精确匹配，也可输入部分批号',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  batchCode?: string;
}
export class PurchaseInboundRecordsQueryDto extends InventoryPageQueryDto {
  @ApiProperty(idField) @validId() purchaseOrderLineId!: string;
}
export class PurchaseBatchQueryDto extends IntersectionType(
  InventoryPageQueryDto,
  PickType(InventoryBatchQueryDto, ['batchCode']),
) {
  @ApiProperty(idField) @validId() purchaseOrderLineId!: string;
}
export class OutputInboundQueryDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '产出编号，完整编号精确匹配，数字片段按包含查询',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  outputNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '生产任务号，支持完整编号、前缀、八位日期或片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  taskNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '追踪卡号，完整卡号或短条码精确匹配，也可输入卡号片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  cardNo?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '产出登记时的产品编码或名称',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  productKeyword?: string;
}
export class PurchaseDraftSourceQueryDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({ ...idField, description: '精确匹配采购行 ID' })
  @optional()
  @validId()
  purchaseOrderLineId?: string;
  @ApiPropertyOptional({
    maxLength: inventoryMaxLength.keyword,
    description: '采购单号，完整单号精确匹配，也可输入日期、前缀或片段',
  })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  purchaseNo?: string;
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '物料编码或名称' })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  itemKeyword?: string;
  @ApiPropertyOptional({ maxLength: inventoryMaxLength.keyword, description: '供应商名称' })
  @optional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.keyword)
  supplierName?: string;
}
export class PurchaseInboundSourceQueryDto extends SearchDto {
  @ApiPropertyOptional(idField) @optional() @validId() receiptId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() receiptLineId?: string;
  @ApiPropertyOptional(idField) @optional() @validId() purchaseOrderLineId?: string;
}
export class InventoryDirectionDto {
  @ApiProperty({ enum: inventoryDirections })
  @IsIn(inventoryDirections)
  direction!: InventoryDirection;
}
export class InventoryOrderIdDto {
  @ApiProperty(idField) @validId() id!: string;
}
export class InventoryOrderParamDto extends IntersectionType(
  InventoryDirectionDto,
  InventoryOrderIdDto,
) {}
export function validStockDate(value: unknown, withTime: boolean) {
  if (typeof value !== 'string' || /\.\d{4}/.test(value)) return false;
  try {
    const date = withTime ? toBeijingISOString(value) : normalizeDateOnly(value);
    return /^\d{4}-/.test(date) && date >= '1000-01-01';
  } catch {
    return false;
  }
}

class BatchDetailsInputDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  storageLocation?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @ValidateBy({
    name: 'expiresOn',
    validator: { validate: (value) => validStockDate(value, false) },
  })
  expiresOn?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: inventoryMaxLength.batchParameter,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.batchParameter)
  batchParameter?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: inventoryMaxLength.batchRemark,
    description: '批次备注。入库时仅新建批次可填，已有批次请在批次详情维护。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.batchRemark)
  batchRemark?: string | null;
}

export class InventoryDraftLineDto extends BatchDetailsInputDto {
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @ValidateBy({
    name: 'receivedAt',
    validator: { validate: (value) => validStockDate(value, true) },
  })
  receivedAt?: string | null;
  @ApiPropertyOptional(idField) @optional() @validId() id?: string;
  @ApiPropertyOptional({ ...idField, nullable: true }) @IsOptional() @validId() materialId?:
    | string
    | null;
  @ApiPropertyOptional({ ...idField, nullable: true }) @IsOptional() @validId() productId?:
    | string
    | null;
  @ApiProperty({ type: Number, minimum: 1, maximum: inventoryMaxQuantity })
  @IsInt()
  @Min(1)
  @Max(inventoryMaxQuantity)
  quantity!: number;
  @ApiPropertyOptional({ ...idField, nullable: true }) @IsOptional() @validId() batchId?:
    | string
    | null;
  @ApiPropertyOptional({ enum: inventoryTargetModes })
  @optional()
  @IsIn(inventoryTargetModes)
  targetMode?: InventoryTargetMode;
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  newBatchKey?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: inventoryMaxLength.lineRemark })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.lineRemark)
  remark?: string | null;
}
export class InventoryDraftDto {
  @ApiProperty({ minLength: 1, maxLength: inventoryMaxLength.reason })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(inventoryMaxLength.reason)
  reason!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: inventoryMaxLength.orderRemark,
    description: '单据备注。其他入库单不使用，留空即可。明细行备注可单独填写。',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(inventoryMaxLength.orderRemark)
  remark?: string | null;
  @ApiProperty({ type: [InventoryDraftLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @ValidateNested({ each: true })
  @Type(() => InventoryDraftLineDto)
  lines!: InventoryDraftLineDto[];
}
export class InventoryVersionDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: 4294967295 })
  @IsInt()
  @Min(1)
  @Max(4294967295)
  version!: number;
}
class OutputInboundLineDto extends InventoryVersionDto {
  @ApiProperty(idField) @validId() outputId!: string;
}
export class ConfirmOutputInboundDto {
  @ApiProperty({ type: [OutputInboundLineDto], minItems: 1, maxItems: outputInboundLimit })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(outputInboundLimit)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OutputInboundLineDto)
  outputs!: OutputInboundLineDto[];
}
class ShipmentOutboundLineDto extends PickType(InventoryDraftLineDto, [
  'quantity',
  'remark',
] as const) {
  @ApiProperty(idField) @validId() batchId!: string;
}
export class ShipmentOutboundDraftDto {
  @ApiProperty(idField) @validId() taskId!: string;
  @ApiPropertyOptional(idField) @optional() @validId() shipmentId?: string;
  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: 4294967295,
    description: '选择发货单时必填',
  })
  @optional()
  @IsInt()
  @Min(1)
  @Max(4294967295)
  shipmentVersion?: number;
  @ApiProperty({ type: [ShipmentOutboundLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ShipmentOutboundLineDto)
  lines!: ShipmentOutboundLineDto[];
}
class ShipmentOutboundUpdateLineDto extends ShipmentOutboundLineDto {
  @ApiPropertyOptional(idField) @optional() @validId() id?: string;
}
export class ShipmentOutboundUpdateDto extends InventoryVersionDto {
  @ApiProperty({ type: [ShipmentOutboundUpdateLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ShipmentOutboundUpdateLineDto)
  lines!: ShipmentOutboundUpdateLineDto[];
}
export class CreateInventoryOrderDto extends IntersectionType(
  InventoryKindDto,
  InventoryDraftDto,
) {}
export class UpdateInventoryOrderDto extends IntersectionType(
  InventoryVersionDto,
  InventoryDraftDto,
) {}
class PurchaseInboundLineDto extends PickType(InventoryDraftLineDto, [
  'id',
  'quantity',
  'remark',
  'batchId',
  'receivedAt',
  'storageLocation',
  'expiresOn',
  'batchParameter',
  'batchRemark',
]) {
  @ApiProperty(idField) @validId() purchaseOrderLineId!: string;
  @ApiPropertyOptional({ ...idField, nullable: true })
  @IsOptional()
  @validId()
  procurementReceiptLineId?: string | null;
}
export class PurchaseInboundDraftDto extends PickType(InventoryDraftDto, ['remark']) {
  @ApiProperty({ type: [PurchaseInboundLineDto], minItems: 1, maxItems: inventoryMaxLines })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(inventoryMaxLines)
  @ValidateNested({ each: true })
  @Type(() => PurchaseInboundLineDto)
  lines!: PurchaseInboundLineDto[];
}
export class PurchaseInboundUpdateDto extends IntersectionType(
  InventoryVersionDto,
  PurchaseInboundDraftDto,
) {}
export class CancelInventoryOrderDto extends InventoryVersionDto {
  @ApiProperty({ minLength: 1, maxLength: inventoryMaxLength.reason })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(inventoryMaxLength.reason)
  reason!: string;
}

export class InventoryOrderLineParamDto extends InventoryOrderParamDto {
  @ApiProperty(idField) @validId() lineId!: string;
}
export class BatchDetailsUpdateDto extends IntersectionType(
  InventoryVersionDto,
  BatchDetailsInputDto,
) {}

export class BatchSupplierUpdateDto extends InventoryVersionDto {
  @ApiProperty({ ...idField, nullable: true })
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @validId()
  supplierId!: string | null;
}

export class CorrectInventoryLineDto extends CancelInventoryOrderDto {
  @ApiProperty({ type: Number, minimum: 0, maximum: inventoryMaxQuantity })
  @IsInt()
  @Min(0)
  @Max(inventoryMaxQuantity)
  expectedEffectiveQuantity!: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: inventoryMaxQuantity,
    description: '更正后的有效数量',
  })
  @IsInt()
  @Min(0)
  @Max(inventoryMaxQuantity)
  quantity!: number;
}
