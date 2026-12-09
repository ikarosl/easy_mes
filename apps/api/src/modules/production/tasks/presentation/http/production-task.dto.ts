import {
  taskFinishModes,
  taskStatuses,
  taskTextLimit,
  workOrderQuantityMax,
  workOrderStatuses,
  workOrderTypes,
  type TaskFinishMode,
  type TaskSopOverride,
  type ReviewedTaskDemand,
  type WorkOrderType,
} from '@mes/contracts/production';
import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  PartialType,
  OmitType,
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
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { isWorkOrderDate } from '../../../domain/work-order.js';
import {
  PageDto,
  WorkOrderIdParamDto,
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
  TaskItem,
  TaskListFilter,
  TaskPage,
  TaskWorkOrderAllocation,
  TaskWorkOrderOption,
} from '../../application/production-task.repository.js';
import {
  taskSopOverrideLimit,
  taskMaterialStatuses,
  type DemandDisposition,
  type CreateTaskInput,
  type TaskStep,
  type UpdateTaskInput,
} from '../../domain/production-task.js';

const taskTypeEnum = { enum: [...workOrderTypes], enumName: 'ProductionTaskType' };
const taskStatusEnum = { enum: [...taskStatuses], enumName: 'ProductionTaskStatus' };
const taskFinishModeEnum = { enum: [...taskFinishModes], enumName: 'ProductionTaskFinishMode' };
const plannedQuantity = { type: 'integer' as const, minimum: 1, maximum: workOrderQuantityMax };
const nullableDate = { type: String, format: 'date', nullable: true, example: '2026-12-01' };
const nullableText = { ...nullableString, maxLength: taskTextLimit };

export class ProductionTaskSearchQueryDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;
}

export class ProductionTaskListQueryDto extends ProductionTaskSearchQueryDto {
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
  @ApiProperty({ example: 'SC20261201-1', description: '按提交的任务号保存，重复时返回 409。' })
  @IsString()
  @MaxLength(31)
  taskNo!: string;

  @ApiPropertyOptional(nullableId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  workOrderId?: string | null;

  @ApiPropertyOptional({ ...databaseId, description: '从工单建任务时可以沿用工单成品。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;

  @ApiPropertyOptional({ ...taskTypeEnum, description: '从工单建任务时可以沿用工单类型。' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(workOrderTypes)
  taskType?: WorkOrderType;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  ownerId!: string;

  @ApiProperty(plannedQuantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  plannedQuantity!: number;

  @ApiPropertyOptional(nullableId)
  @IsOptional()
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  routeId?: string | null;

  @ApiPropertyOptional(nullableDate)
  @IsOptional()
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planStartDate?: string | null;

  @ApiPropertyOptional(nullableDate)
  @IsOptional()
  @ValidateBy({ name: 'workOrderDate', validator: { validate: isWorkOrderDate } })
  planEndDate?: string | null;

  @ApiPropertyOptional(nullableText)
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(taskTextLimit)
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

export class UpdateProductionTaskDto
  extends IntersectionType(
    PartialType(OmitType(CreateProductionTaskDto, ['taskNo'] as const), {
      skipNullProperties: false,
    }),
    WorkOrderVersionDto,
  )
  implements UpdateTaskInput
{
  @ApiPropertyOptional({ ...nullableId, description: '省略时保留原工单。传空值解除关联。' })
  declare workOrderId?: string | null;

  @ApiPropertyOptional({ ...databaseId, description: '省略时保留原成品。' })
  declare productId?: string;

  @ApiPropertyOptional({ ...taskTypeEnum, description: '省略时保留原任务类型。' })
  declare taskType?: WorkOrderType;

  @ApiPropertyOptional({
    type: [TaskMaterialDispositionDto],
    description: '更正成品时，逐行撤回未领需求或保留给原工单备料。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskMaterialDispositionDto)
  materialDispositions?: TaskMaterialDispositionDto[];
}

export class ProductionTaskSopOverrideDto implements TaskSopOverride {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  routeStepId!: string;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  sopFileId!: string;
}

export class ReleaseProductionTaskDto extends WorkOrderVersionDto {
  @ApiPropertyOptional({ type: [ProductionTaskSopOverrideDto], maxItems: taskSopOverrideLimit })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(taskSopOverrideLimit)
  @ValidateNested({ each: true })
  @Type(() => ProductionTaskSopOverrideDto)
  stepOverrides?: ProductionTaskSopOverrideDto[];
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

export class ProductionTaskStepParamDto extends WorkOrderIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId!: string;
}

export class ProductionTaskItemDto extends WorkOrderVersionDto implements TaskItem {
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

  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty()
  productCode!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty(databaseId)
  ownerId!: string;

  @ApiProperty(nullableString)
  ownerName!: string | null;

  @ApiProperty({ type: Boolean, nullable: true })
  ownerEnabled!: boolean | null;

  @ApiProperty(plannedQuantity)
  plannedQuantity!: number;

  @ApiProperty(nullableDate)
  planStartDate!: string | null;

  @ApiProperty(nullableDate)
  planEndDate!: string | null;

  @ApiProperty(nullableId)
  routeId!: string | null;

  @ApiProperty(nullableString)
  routeCode!: string | null;

  @ApiProperty(taskStatusEnum)
  status!: TaskItem['status'];

  @ApiProperty({ type: String, enum: [...taskMaterialStatuses] })
  materialStatus!: TaskItem['materialStatus'];

  @ApiProperty(nullableText)
  remark!: string | null;

  @ApiProperty(nullableDateTime)
  releasedAt!: string | null;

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

  @ApiProperty(nullableText)
  finishReason!: string | null;

  @ApiProperty(nullableDateTime)
  cancelledAt!: string | null;

  @ApiProperty(nullableId)
  cancelledBy!: string | null;

  @ApiProperty(nullableString)
  cancelledByName!: string | null;

  @ApiProperty(nullableText)
  cancelReason!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty(dateTime)
  updatedAt!: string;
}

export class ProductionTaskStepDto implements TaskStep {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  routeStepId!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  stepOrder!: number;

  @ApiProperty()
  stepCode!: string;

  @ApiProperty()
  stepName!: string;

  @ApiProperty(nullableString)
  description!: string | null;

  @ApiProperty(nullableId)
  defaultSopFileId!: string | null;

  @ApiProperty(nullableId)
  overrideSopFileId!: string | null;

  @ApiProperty(nullableString)
  defaultSopName!: string | null;

  @ApiProperty(nullableString)
  overrideSopName!: string | null;

  @ApiProperty(nullableString)
  remark!: string | null;
}

export class ProductionTaskWorkOrderAllocationDto implements TaskWorkOrderAllocation {
  @ApiProperty(plannedQuantity)
  plannedQuantity!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: '当前归属工单且未取消的任务计划量合计。',
  })
  assignedQuantity!: number;

  @ApiProperty()
  unit!: string;
}

export class ProductionTaskDetailDto extends ProductionTaskItemDto implements TaskDetail {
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
