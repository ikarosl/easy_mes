import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import {
  productionNumberMaxLength,
  taskStatuses,
  workOrderCloseTypes,
  workOrderMaxLength,
  workOrderQuantityMax,
  workOrderStatuses,
  workOrderTypes,
  type WorkOrderTaskProgress,
} from '@mes/contracts/production';
import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import type {
  ProductionOutputPage,
  ProductionOutputRecord,
} from '../../output/application/output-read.repository.js';
import { toQueryBoolean } from '../../../../presentation/http/query-transform.js';
import {
  identityNameMaxLength,
  type IdentityUserOption,
  type IdentityUserOptionPage,
} from '../../../identity/public.js';
import type {
  WorkOrderProductOption,
  WorkOrderProductOptionPage,
} from '../../../product/public.js';
import type {
  WorkOrderDetail,
  WorkOrderFinalOutput,
  WorkOrderItem,
  WorkOrderPage,
} from '../../application/ports/work-order.repository.js';
import {
  workOrderPageDefaults,
  workOrderPageSizeMax,
} from '../../application/work-order.service.js';
import {
  isWorkOrderDate,
  workOrderVersionMax,
  type CreateWorkOrderInput,
  type UpdateWorkOrderInput,
  type WorkOrderTaskSummary,
} from '../../domain/work-order.js';

export const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const toQueryInteger = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

export const databaseId = { pattern: databaseIdPattern.source, example: '1' };
export const nullableId = { ...databaseId, type: String, nullable: true };
export const nullableString = { type: String, nullable: true };
export const dateTime = {
  type: String,
  format: 'date-time',
  example: '2026-12-01T09:00:00.000+08:00',
};
export const nullableDateTime = { ...dateTime, nullable: true };
export const workOrderTypeEnum = { enum: [...workOrderTypes], enumName: 'WorkOrderType' };
const workOrderStatusEnum = { enum: [...workOrderStatuses], enumName: 'WorkOrderStatus' };

export class WorkOrderPageQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: Number.MAX_SAFE_INTEGER,
    default: workOrderPageDefaults.page,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: workOrderPageSizeMax,
    default: workOrderPageDefaults.pageSize,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(workOrderPageSizeMax)
  pageSize?: number;
}

export class WorkOrderSearchQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ maxLength: workOrderMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  keyword?: string;
}

export class WorkOrderSelectionQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({
    maxLength: workOrderMaxLength.keyword,
    description: '工单号，支持完整编号、前缀、八位日期或片段。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  workOrderNo?: string;

  @ApiPropertyOptional({
    maxLength: workOrderMaxLength.keyword,
    description: '按工单上的产品编码或名称包含匹配。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  productKeyword?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;
}

export class WorkOrderListQueryDto extends WorkOrderSelectionQueryDto {
  @ApiPropertyOptional(workOrderStatusEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(workOrderStatuses)
  status?: WorkOrderItem['status'];

  @ApiPropertyOptional({
    description: '按是否至少有一张当前关联且执行中的任务筛选工单。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  hasRunningTasks?: boolean;
}

export class WorkOrderProductOptionsQueryDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional({
    default: false,
    description:
      '默认仅返回启用分类下已启用的自制产品。按产品筛选历史工单时，设为 true 可查询全部产品。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  includeInactive?: boolean;
}

export class WorkOrderOwnerOptionsQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ maxLength: identityNameMaxLength })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(identityNameMaxLength)
  keyword?: string;
}

export class WorkOrderIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class ProductionNumberSuggestionDto {
  @ApiProperty()
  number!: string;
}

export class CreateWorkOrderDto implements CreateWorkOrderInput {
  @ApiProperty({
    example: 'GD20261201-1',
    maxLength: productionNumberMaxLength,
    description: '按提交的工单号保存，重复时返回 409。',
  })
  @IsString()
  @MaxTextLength(productionNumberMaxLength)
  workOrderNo!: string;

  @ApiPropertyOptional(workOrderTypeEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(workOrderTypes)
  orderType?: WorkOrderItem['orderType'];

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderQuantityMax })
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  plannedQuantity!: number;

  @ApiPropertyOptional(nullableId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  workOrderOwnerId?: string | null;

  @ApiPropertyOptional({ ...nullableString, maxLength: workOrderMaxLength.customerName })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.customerName)
  customerName?: string | null;

  @ApiPropertyOptional({ ...nullableString, maxLength: workOrderMaxLength.externalOrderNo })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.externalOrderNo)
  externalOrderNo?: string | null;

  @ApiPropertyOptional({ ...nullableString, maxLength: workOrderMaxLength.qualityLevel })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.qualityLevel)
  qualityLevel?: string | null;

  @ApiProperty({ format: 'date', example: '2026-12-01' })
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planStartDate!: string;

  @ApiProperty({ format: 'date', example: '2026-12-02' })
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planEndDate!: string;

  @ApiPropertyOptional({ ...nullableString, maxLength: workOrderMaxLength.remark })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.remark)
  remark?: string | null;
}

export class WorkOrderVersionDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderVersionMax })
  @IsInt()
  @Min(1)
  @Max(workOrderVersionMax)
  version!: number;
}

export class UpdateWorkOrderDto
  extends IntersectionType(
    PartialType(OmitType(CreateWorkOrderDto, ['workOrderNo'] as const), {
      skipNullProperties: false,
    }),
    WorkOrderVersionDto,
  )
  implements UpdateWorkOrderInput {}

export class WorkOrderReasonDto extends WorkOrderVersionDto {
  @ApiProperty({ minLength: 1, maxLength: workOrderMaxLength.reason })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(workOrderMaxLength.reason)
  reason!: string;
}

export class WorkOrderCloseDto extends WorkOrderVersionDto {
  @ApiPropertyOptional({
    ...nullableString,
    maxLength: workOrderMaxLength.remark,
    description: `未生产关闭时须填写关闭原因，最多 ${workOrderMaxLength.reason} 字。完工归档时可填归档备注，最多 ${workOrderMaxLength.remark} 字。`,
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.remark)
  reason?: string | null;
}

export class WorkOrderFinalOutputDto implements WorkOrderFinalOutput {
  @ApiProperty({ type: 'integer', minimum: 0 })
  availableQuantity!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  inboundQuantity!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  pendingInboundQuantity!: number;

  @ApiProperty({ type: 'integer', nullable: true, description: '没有已确认产出时，产量差额未知。' })
  plannedShortfallQuantity!: number | null;

  @ApiProperty({ type: 'integer', minimum: 0 })
  finalizedBatchCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  confirmedOutputCount!: number;
}

export class WorkOrderTaskProgressDto implements WorkOrderTaskProgress {
  @ApiProperty({ type: 'integer', minimum: 0 })
  draftCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  pendingCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  doingCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  completedCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  cancelledCount!: number;
}

export class WorkOrderTaskSummaryDto implements WorkOrderTaskSummary {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ example: 'SC20261201-1' })
  taskNo!: string;

  @ApiProperty({ enum: [...taskStatuses], enumName: 'ProductionTaskStatus' })
  status!: WorkOrderTaskSummary['status'];

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderQuantityMax })
  plannedQuantity!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderVersionMax })
  version!: number;
}

export class WorkOrderItemDto
  extends OmitType(CreateWorkOrderDto, [
    'workOrderNo',
    'orderType',
    'productId',
    'workOrderOwnerId',
    'customerName',
    'externalOrderNo',
    'qualityLevel',
    'remark',
  ] as const)
  implements WorkOrderItem
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ example: 'GD20261201-1' })
  workOrderNo!: string;

  @ApiProperty(workOrderTypeEnum)
  orderType!: WorkOrderItem['orderType'];

  @ApiProperty(nullableId)
  productId!: string | null;

  @ApiProperty(nullableString)
  productCode!: string | null;

  @ApiProperty({ minLength: 1, maxLength: workOrderMaxLength.productName })
  productName!: string;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.productSpec })
  productSpec!: string | null;

  @ApiProperty({ minLength: 1, maxLength: workOrderMaxLength.unit })
  unit!: string;

  @ApiProperty(nullableId)
  workOrderOwnerId!: string | null;

  @ApiProperty(nullableString)
  ownerName!: string | null;

  @ApiProperty({ type: Boolean, nullable: true })
  ownerEnabled!: boolean | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.customerName })
  customerName!: string | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.externalOrderNo })
  externalOrderNo!: string | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.qualityLevel })
  qualityLevel!: string | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.remark })
  remark!: string | null;

  @ApiProperty(workOrderStatusEnum)
  status!: WorkOrderItem['status'];

  @ApiProperty({ type: 'integer', minimum: 0 })
  assignedQuantity!: number;

  @ApiProperty({ type: WorkOrderTaskProgressDto, description: '当前关联的任务按状态统计。' })
  taskProgress!: WorkOrderTaskProgressDto;

  @ApiProperty(nullableDateTime)
  releasedAt!: string | null;

  @ApiProperty(nullableDateTime)
  cancelledAt!: string | null;

  @ApiProperty(nullableId)
  cancelledBy!: string | null;

  @ApiProperty(nullableString)
  cancelledByName!: string | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.reason })
  cancelReason!: string | null;

  @ApiProperty(nullableDateTime)
  closedAt!: string | null;

  @ApiProperty(nullableId)
  closedBy!: string | null;

  @ApiProperty(nullableString)
  closedByName!: string | null;

  @ApiProperty({ ...nullableString, maxLength: workOrderMaxLength.remark })
  closeReason!: string | null;

  @ApiProperty({ type: String, enum: [...workOrderCloseTypes], nullable: true })
  closeType!: WorkOrderItem['closeType'];

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderVersionMax })
  version!: number;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty(dateTime)
  updatedAt!: string;

  @ApiProperty({ type: WorkOrderFinalOutputDto })
  finalOutput!: WorkOrderFinalOutputDto;
}

export class WorkOrderDetailDto extends WorkOrderItemDto implements WorkOrderDetail {
  @ApiProperty({
    type: [WorkOrderTaskSummaryDto],
    description: '当前关联的生产任务。',
  })
  batches!: WorkOrderTaskSummaryDto[];
}

export class PageDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: workOrderPageSizeMax })
  pageSize!: number;
}

export class WorkOrderPageDto extends PageDto implements WorkOrderPage<WorkOrderItemDto> {
  @ApiProperty({ type: [WorkOrderItemDto] })
  items!: WorkOrderItemDto[];
}

export class WorkOrderOwnerOptionDto implements IdentityUserOption {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  enabled!: boolean;
}

export class WorkOrderOwnerOptionPageDto extends PageDto implements IdentityUserOptionPage {
  @ApiProperty({ type: [WorkOrderOwnerOptionDto], description: '当前页用户，含启用与停用账号。' })
  items!: WorkOrderOwnerOptionDto[];
}

export class WorkOrderProductOptionDto implements WorkOrderProductOption {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  unit!: string;
}

export class WorkOrderProductOptionPageDto extends PageDto implements WorkOrderProductOptionPage {
  @ApiProperty({ type: [WorkOrderProductOptionDto] })
  items!: WorkOrderProductOptionDto[];
}

export class ProductionOutputRecordDto implements ProductionOutputRecord {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty({ type: String })
  taskNo!: string;

  @ApiProperty(nullableId)
  cardId!: string | null;

  @ApiProperty(nullableString)
  cardNo!: string | null;

  @ApiProperty(nullableString)
  remark!: string | null;

  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty({ type: String })
  productCode!: string;

  @ApiProperty({ type: String })
  productName!: string;

  @ApiProperty({ type: String })
  unit!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  quantity!: number;

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number;

  @ApiProperty({ enum: ['confirmed', 'revoked'] })
  status!: ProductionOutputRecord['status'];

  @ApiProperty(databaseId)
  confirmedBy!: string;

  @ApiProperty(nullableString)
  confirmedByName!: string | null;

  @ApiProperty(dateTime)
  confirmedAt!: string;

  @ApiProperty(nullableId)
  revokedBy!: string | null;

  @ApiProperty(nullableString)
  revokedByName!: string | null;

  @ApiProperty(nullableDateTime)
  revokedAt!: string | null;

  @ApiProperty(nullableString)
  revokeReason!: string | null;

  @ApiProperty(nullableId)
  inboundOrderId!: string | null;

  @ApiProperty(nullableString)
  inboundOrderNo!: string | null;

  @ApiProperty(nullableId)
  batchId!: string | null;

  @ApiProperty(nullableString)
  batchCode!: string | null;

  @ApiProperty(nullableDateTime)
  inboundAt!: string | null;
}

export class WorkOrderOutputPageDto extends PageDto implements ProductionOutputPage {
  @ApiProperty({ type: WorkOrderFinalOutputDto, description: '只统计当前产品未撤销的产出。' })
  finalOutput!: WorkOrderFinalOutputDto;

  @ApiProperty({ type: [ProductionOutputRecordDto], description: '含撤销记录和更正产品前的产出。' })
  items!: ProductionOutputRecordDto[];
}
