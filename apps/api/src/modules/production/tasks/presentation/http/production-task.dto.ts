import { MaxTextLength } from '../../../../../common/http/max-text-length.js';
import {
  productionNumberMaxLength,
  productModelLimit,
  taskFinishModes,
  taskStatuses,
  workOrderMaxLength,
  workOrderQuantityMax,
  workOrderStatuses,
  workOrderTypes,
  type TaskFinishMode,
  type ReviewedTaskDemand,
  type WorkOrderType,
} from '@mes/contracts/production';
import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  PartialType,
  PickType,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsObject,
  IsString,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { isWorkOrderDate } from '../../../domain/work-order.js';
import {
  outputReceiptFilters,
  type OutputReceiptFilter,
} from '../../../output/application/output-read.repository.js';
import {
  PageDto,
  WorkOrderFinalOutputDto,
  WorkOrderPageQueryDto,
  WorkOrderReasonDto,
  WorkOrderSearchQueryDto,
  WorkOrderVersionDto,
  databaseId,
  dateTime,
  nullableDateTime,
  nullableId,
  nullableString,
  trimString,
  workOrderTypeEnum,
} from '../../../presentation/http/work-order.dto.js';
import type {
  TaskDetail,
  TaskStepDetail,
  TaskItem,
  TaskListFilter,
  TaskOption,
  TaskPage,
  TaskWorkOrderAllocation,
  TaskWorkOrderOption,
} from '../../application/production-task.repository.js';
import {
  taskMaterialStatuses,
  type DemandDisposition,
  type CreateTaskInput,
  type TaskStepSopInput,
  isTaskStepSopIds,
  taskStepSopLimit,
  type UpdateTaskInput,
} from '../../domain/production-task.js';

const taskTypeEnum = { enum: [...workOrderTypes], enumName: 'ProductionTaskType' };
const taskStatusEnum = { enum: [...taskStatuses], enumName: 'ProductionTaskStatus' };
const taskFinishModeEnum = { enum: [...taskFinishModes], enumName: 'ProductionTaskFinishMode' };
const plannedQuantity = { type: 'integer' as const, minimum: 1, maximum: workOrderQuantityMax };
const nullableDate = { type: String, format: 'date', nullable: true, example: '2026-12-01' };
const nullableReason = { ...nullableString, maxLength: workOrderMaxLength.reason };
const nullableRemark = { ...nullableString, maxLength: workOrderMaxLength.remark };

export class TaskOutputQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({
    enum: [...outputReceiptFilters],
    description: '按当前产品与单位查已确认产出，可限待入库或已入库。不传时查全部历史。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(outputReceiptFilters)
  receipt?: OutputReceiptFilter;
}

export class ProductionTaskSearchQueryDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;
}

export class ProductionTaskListQueryDto extends ProductionTaskSearchQueryDto {
  @ApiPropertyOptional({ enum: ['unassigned', 'assigned'] })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['unassigned', 'assigned'])
  preparation?: 'unassigned' | 'assigned';

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  ownerId?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  workOrderId?: string;

  @ApiPropertyOptional(taskStatusEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(taskStatuses)
  status?: TaskListFilter['status'];

  @ApiPropertyOptional(taskTypeEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(workOrderTypes)
  taskType?: WorkOrderType;
}

export class CreateProductionTaskDto implements CreateTaskInput {
  @ApiProperty({
    example: 'SC20261201-1',
    maxLength: productionNumberMaxLength,
    description: '按提交的任务号保存，重复时返回 409。',
  })
  @IsString()
  @MaxTextLength(productionNumberMaxLength)
  taskNo!: string;

  @ApiProperty({ maxLength: productModelLimit })
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productModelLimit)
  productModel!: string;

  @ApiProperty(taskTypeEnum)
  @IsIn(workOrderTypes)
  taskType!: WorkOrderType;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  marketOwnerId!: string;

  @ApiProperty(plannedQuantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  plannedQuantity!: number;

  @ApiPropertyOptional(nullableDate)
  @IsOptional()
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planStartDate?: string | null;

  @ApiPropertyOptional(nullableDate)
  @IsOptional()
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planEndDate?: string | null;

  @ApiPropertyOptional(nullableRemark)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.remark)
  remark?: string | null;
}

export class ReviewedTaskDemandDto extends WorkOrderVersionDto implements ReviewedTaskDemand {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  demandId!: string;
}

export class TaskMaterialDispositionDto extends ReviewedTaskDemandDto implements DemandDisposition {
  @ApiProperty({ enum: ['withdraw', 'retain'] })
  @IsIn(['withdraw', 'retain'])
  disposition!: DemandDisposition['disposition'];
}

export class TaskRouteParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  routeId!: string;
}

class RequiredStepsDto {
  @ApiProperty({
    type: [String],
    minItems: 1,
    maxItems: 200,
    description: '随卡工序对应的路线步骤 ID。',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateBy({
    name: 'routeStepIds',
    validator: {
      validate: (ids: unknown) => Array.isArray(ids) && ids.length > 0 && ids.every(isDatabaseId),
    },
  })
  routeStepIds!: string[];
}

class TaskStepsDto extends RequiredStepsDto {
  @ApiPropertyOptional({
    type: [String],
    minItems: 1,
    maxItems: 200,
    description:
      '按任务顺序排列的全部路线步骤 ID，包含不随卡的工序。技术准备时与随卡工序一起提交。下达后省略时保持原顺序。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateBy({
    name: 'orderedRouteStepIds',
    validator: {
      validate: (ids: unknown) => Array.isArray(ids) && ids.length > 0 && ids.every(isDatabaseId),
    },
  })
  orderedRouteStepIds?: string[];
}

export class ConfigureTaskStepsDto extends IntersectionType(WorkOrderVersionDto, TaskStepsDto) {}

export class TaskStepSopInputDto implements TaskStepSopInput {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  routeStepId!: string;

  @ApiProperty({
    type: [String],
    maxItems: taskStepSopLimit,
    uniqueItems: true,
    description: '本次保存的该步骤全部 SOP 附件 ID，传空数组移除关联。',
  })
  @IsArray()
  @ValidateBy({
    name: 'taskStepSopIds',
    validator: {
      validate: isTaskStepSopIds,
      defaultMessage: () =>
        `每道任务工序最多关联 ${taskStepSopLimit} 份 SOP，附件 ID 须有效且不能重复。`,
    },
  })
  sopFileIds!: string[];
}

export class UpdateProductionTaskDto
  extends IntersectionType(
    PartialType(CreateProductionTaskDto, {
      skipNullProperties: false,
    }),
    WorkOrderVersionDto,
    PartialType(TaskStepsDto, { skipNullProperties: false }),
  )
  implements UpdateTaskInput
{
  @ApiPropertyOptional({
    type: [TaskStepSopInputDto],
    maxItems: 200,
    description: '技术准备中改动的任务工序 SOP。按路线步骤 ID 指定，原路线未提交的工序保留关联。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(200)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskStepSopInputDto)
  stepSops?: TaskStepSopInputDto[];

  @ApiPropertyOptional({
    maxLength: workOrderMaxLength.reason,
    description: '仅下达后修改订单数量时必填，其他情况不传。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.reason)
  reason?: string;

  @ApiPropertyOptional(nullableId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  workOrderId?: string | null;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  ownerId?: string;

  @ApiPropertyOptional(nullableId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  routeId?: string | null;

  @ApiPropertyOptional({
    type: [TaskMaterialDispositionDto],
    description: '更正产品时，逐行撤回未领需求或保留给原工单备料。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskMaterialDispositionDto)
  materialDispositions?: TaskMaterialDispositionDto[];
}

export class CloseTaskWithMaterialsDto extends WorkOrderReasonDto {
  @ApiPropertyOptional({
    type: [ReviewedTaskDemandDto],
    description: '办理人已核对的所有待关闭需求行及版本。无待关闭需求时可省略。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ReviewedTaskDemandDto)
  reviewedDemands?: ReviewedTaskDemand[];
}

export class FinishProductionTaskDto extends CloseTaskWithMaterialsDto {
  @ApiProperty(taskFinishModeEnum)
  @IsIn(taskFinishModes)
  mode!: TaskFinishMode;
}

class ProductionTaskBaseDto {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ example: 'SC20261201-1' })
  taskNo!: string;

  @ApiProperty(taskTypeEnum)
  taskType!: WorkOrderType;

  @ApiProperty(nullableId)
  workOrderId!: string | null;

  @ApiProperty(nullableString)
  workOrderNo!: string | null;

  @ApiProperty({ type: String, enum: [...workOrderStatuses], nullable: true })
  workOrderStatus!: TaskItem['workOrderStatus'];

  @ApiProperty(nullableString)
  productModel!: string | null;

  @ApiProperty(nullableId)
  marketOwnerId!: string | null;

  @ApiProperty(nullableString)
  marketOwnerName!: string | null;

  @ApiProperty(nullableId)
  productId!: string | null;

  @ApiProperty(nullableString)
  productCode!: string | null;

  @ApiProperty(nullableString)
  productName!: string | null;

  @ApiProperty(nullableString)
  unit!: string | null;

  @ApiProperty(nullableId)
  ownerId!: string | null;

  @ApiProperty(nullableString)
  ownerName!: string | null;

  @ApiProperty({ type: Boolean, nullable: true })
  ownerEnabled!: boolean | null;

  @ApiProperty(plannedQuantity)
  plannedQuantity!: number;

  @ApiProperty(nullableDate)
  planEndDate!: string | null;

  @ApiProperty(nullableId)
  routeId!: string | null;

  @ApiProperty(taskStatusEnum)
  status!: TaskItem['status'];

  @ApiProperty({ type: String, enum: [...taskMaterialStatuses] })
  materialStatus!: TaskItem['materialStatus'];

  @ApiProperty(nullableDateTime)
  releasedAt!: string | null;
}

export class ProductionTaskOutputSummaryDto extends PickType(WorkOrderFinalOutputDto, [
  'availableQuantity',
  'inboundQuantity',
  'pendingInboundQuantity',
  'confirmedOutputCount',
] as const) {}

export class ProductionTaskItemDto extends ProductionTaskBaseDto implements TaskItem {
  @ApiProperty({ type: ProductionTaskOutputSummaryDto })
  finalOutput!: ProductionTaskOutputSummaryDto;
}

export class TaskStepSopFileDto {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  originalName!: string;
}

export class ProductionTaskStepDto implements TaskStepDetail {
  @ApiProperty({ type: [String] })
  sopFileIds!: string[];

  @ApiProperty({ type: [TaskStepSopFileDto] })
  sopFiles!: TaskStepSopFileDto[];

  @ApiProperty({ description: '该工序是否随卡。' })
  enabled!: boolean;

  @ApiProperty({
    ...databaseId,
    description: '任务工序 ID，用于报工。技术准备预览时临时取路线步骤 ID，保存后以任务详情为准。',
  })
  id!: string;

  @ApiProperty({
    ...databaseId,
    description: '路线步骤 ID，同一标准工序在路线中的不同位置各有一个 ID。',
  })
  routeStepId!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  stepOrder!: number;

  @ApiProperty()
  stepCode!: string;

  @ApiProperty()
  stepName!: string;

  @ApiProperty(nullableString)
  remark!: string | null;
}

export class ProductionTaskWorkOrderAllocationDto implements TaskWorkOrderAllocation {
  @ApiProperty(plannedQuantity)
  plannedQuantity!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: '当前工单下所有未取消任务的订单数量之和。',
  })
  assignedQuantity!: number;

  @ApiProperty()
  unit!: string;
}

export class SavedProductionTaskDto extends IntersectionType(
  PickType(ProductionTaskBaseDto, ['id', 'taskNo', 'workOrderId'] as const),
  WorkOrderVersionDto,
) {}

export class SavedTaskStepsDto extends WorkOrderVersionDto {
  @ApiProperty(databaseId)
  id!: string;
}

export class ProductionTaskDetailDto
  extends IntersectionType(ProductionTaskBaseDto, WorkOrderVersionDto)
  implements TaskDetail
{
  @ApiProperty({ type: WorkOrderFinalOutputDto })
  finalOutput!: WorkOrderFinalOutputDto;

  @ApiProperty(nullableDate)
  planStartDate!: string | null;

  @ApiProperty(nullableString)
  routeCode!: string | null;

  @ApiProperty(nullableRemark)
  remark!: string | null;

  @ApiProperty(nullableId)
  releasedBy!: string | null;

  @ApiProperty(nullableString)
  releasedByName!: string | null;

  @ApiProperty(nullableDateTime)
  startedAt!: string | null;

  @ApiProperty(nullableId)
  startedBy!: string | null;

  @ApiProperty(nullableString)
  startedByName!: string | null;

  @ApiProperty(nullableDateTime)
  completedAt!: string | null;

  @ApiProperty(nullableId)
  completedBy!: string | null;

  @ApiProperty(nullableString)
  completedByName!: string | null;

  @ApiProperty({ ...taskFinishModeEnum, type: String, nullable: true })
  finishMode!: TaskFinishMode | null;

  @ApiProperty(nullableReason)
  finishReason!: string | null;

  @ApiProperty(nullableDateTime)
  cancelledAt!: string | null;

  @ApiProperty(nullableId)
  cancelledBy!: string | null;

  @ApiProperty(nullableString)
  cancelledByName!: string | null;

  @ApiProperty(nullableReason)
  cancelReason!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty(dateTime)
  updatedAt!: string;

  @ApiProperty({ type: String, enum: [...workOrderTypes], nullable: true })
  workOrderType!: WorkOrderType | null;

  @ApiProperty({ type: [ProductionTaskStepDto] })
  steps!: ProductionTaskStepDto[];

  @ApiProperty({ type: ProductionTaskWorkOrderAllocationDto, nullable: true })
  workOrderAllocation!: ProductionTaskWorkOrderAllocationDto | null;
}

export class ProductionTaskPageDto extends PageDto implements TaskPage<TaskItem> {
  @ApiProperty({ type: [ProductionTaskItemDto] })
  items!: ProductionTaskItemDto[];
}

export class ProductionTaskOptionDto
  extends PickType(ProductionTaskItemDto, ['id', 'taskNo', 'productName', 'productModel'] as const)
  implements TaskOption {}

export class ProductionTaskOptionPageDto extends PageDto implements TaskPage<TaskOption> {
  @ApiProperty({ type: [ProductionTaskOptionDto] })
  items!: ProductionTaskOptionDto[];
}

export class ProductionTaskWorkOrderOptionDto
  extends ProductionTaskWorkOrderAllocationDto
  implements TaskWorkOrderOption
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ example: 'GD20261201-1' })
  workOrderNo!: string;

  @ApiProperty(workOrderTypeEnum)
  orderType!: TaskWorkOrderOption['orderType'];

  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty(nullableString)
  productCode!: string | null;

  @ApiProperty()
  productName!: string;
}

export class ProductionTaskWorkOrderOptionPageDto
  extends PageDto
  implements TaskPage<TaskWorkOrderOption>
{
  @ApiProperty({ type: [ProductionTaskWorkOrderOptionDto] })
  items!: ProductionTaskWorkOrderOptionDto[];
}
