import { batchPriceSources, type BatchPriceSource } from '@mes/contracts/inventory';
import {
  materialRequestKinds,
  taskStatuses,
  workOrderQuantityMax,
  type TaskStatus,
} from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  IsIn,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type { TaskMaterialIssue } from '../../../inventory/public.js';
import type { ProductBomMaterial } from '../../../product/public.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import {
  PageDto,
  WorkOrderIdParamDto,
  WorkOrderPageQueryDto,
  WorkOrderReasonDto,
  WorkOrderVersionDto,
  databaseId,
  dateTime,
  nullableId,
  nullableString,
} from '../../presentation/http/work-order.dto.js';
import {
  materialDemandStatuses,
  type AddTaskMaterials,
  type CloseTaskMaterial,
  type ConfirmTaskMaterials,
  type RetainedWorkOrderMaterial,
  type TaskMaterialBasisLine,
  type TaskMaterialCloseResult,
  type TaskMaterialDemandLine,
  type TaskMaterialDemandGroup,
  type MaterialDemandStatus,
  type TaskMaterialEntry,
  type TaskMaterialPlan,
  type TaskMaterialPreview,
  type TaskMaterialRequestResult,
} from '../domain/task-material-demand.js';

const quantity = { type: 'integer' as const, minimum: 1, maximum: workOrderQuantityMax };
const nonNegativeQuantity = { ...quantity, minimum: 0 };
const version = { type: 'integer' as const, minimum: 1, maximum: workOrderVersionMax };

export class TaskMaterialDemandIdParamDto extends WorkOrderIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  demandId!: string;
}

class TaskMaterialIdDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;
}

class TaskMaterialEntryDto extends TaskMaterialIdDto implements TaskMaterialEntry {
  @ApiProperty(quantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;
}

class TaskMaterialPlanDto extends TaskMaterialIdDto implements TaskMaterialPlan {
  @ApiProperty({ ...quantity, description: '本行的计划数量，默认填订单数量，可超过订单数量。' })
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  plannedQuantity!: number;
}

export class ConfirmTaskInitialMaterialsDto
  extends WorkOrderVersionDto
  implements ConfirmTaskMaterials
{
  @ApiProperty(version)
  @IsInt()
  @Min(1)
  @Max(workOrderVersionMax)
  productBomVersion!: number;

  @ApiProperty({
    type: [TaskMaterialPlanDto],
    minItems: 1,
    description: '当前用料清单中每种物料各一行。',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskMaterialPlanDto)
  lines!: TaskMaterialPlanDto[];
}

export class AddTaskMaterialDemandsDto extends WorkOrderReasonDto implements AddTaskMaterials {
  @ApiProperty({ type: [TaskMaterialEntryDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskMaterialEntryDto)
  lines!: TaskMaterialEntryDto[];
}

export class CloseTaskMaterialDemandDto extends WorkOrderReasonDto implements CloseTaskMaterial {}

export class TaskMaterialRequestResultDto implements TaskMaterialRequestResult {
  @ApiProperty(databaseId)
  requestId!: string;
}

export class TaskMaterialCloseResultDto
  extends WorkOrderVersionDto
  implements TaskMaterialCloseResult
{
  @ApiProperty(databaseId)
  demandId!: string;
}

class TaskMaterialBasisLineDto implements TaskMaterialBasisLine {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty({ type: String })
  materialCode!: string;

  @ApiProperty({ type: String })
  materialName!: string;

  @ApiProperty({ type: String })
  unit!: string;

  @ApiProperty(quantity)
  quantityPerUnit!: number;

  @ApiProperty({
    type: String,
    pattern: '^[1-9][0-9]*$',
    example: '200',
    description: '按订单数量和单耗计算的初始需求量默认值。',
  })
  requiredQuantity!: string;

  @ApiProperty({ type: Boolean, description: '物料和直属分类均启用时可选。' })
  selectable!: boolean;
}

export class TaskMaterialPreviewDto extends WorkOrderVersionDto implements TaskMaterialPreview {
  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty({ enum: [...taskStatuses], enumName: 'ProductionTaskStatus' })
  status!: TaskStatus;

  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty(nullableId)
  workOrderId!: string | null;

  @ApiProperty({ ...quantity, description: '任务订单数量，用作初始需求每行计划数量的默认值。' })
  plannedQuantity!: number;

  @ApiProperty({ type: Boolean, description: '初始需求只能确认一次，确认后仍可人工追加。' })
  initialConfirmed!: boolean;

  @ApiProperty(version)
  productBomVersion!: number;

  @ApiProperty({
    type: [TaskMaterialBasisLineDto],
    description: '任务当前产品的完整物料清单，包含已停用的物料。',
  })
  lines!: TaskMaterialBasisLineDto[];
}

class TaskMaterialOptionDto implements ProductBomMaterial {
  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty({ type: String })
  materialCode!: string;

  @ApiProperty({ type: String })
  materialName!: string;

  @ApiProperty({ type: String })
  unit!: string;
}

export class TaskMaterialOptionPageDto extends PageDto {
  @ApiProperty({ type: [TaskMaterialOptionDto] })
  items!: TaskMaterialOptionDto[];
}

export class TaskMaterialDemandLineDto
  extends WorkOrderVersionDto
  implements TaskMaterialDemandLine
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  requestId!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty(nullableId)
  workOrderId!: string | null;

  @ApiProperty({ enum: [...materialRequestKinds], enumName: 'MaterialRequestKind' })
  requestKind!: TaskMaterialDemandLine['requestKind'];

  @ApiProperty({
    ...quantity,
    nullable: true,
    description: '初始确认时的任务订单数量，人工追加为空。该行计划数量可用原需求量除以单耗查得。',
  })
  plannedQuantity!: number | null;

  @ApiProperty(nullableString)
  reason!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty({ type: String })
  materialCode!: string;

  @ApiProperty({ type: String })
  materialName!: string;

  @ApiProperty({ type: String })
  unit!: string;

  @ApiProperty({ ...quantity, nullable: true })
  quantityPerUnit!: number | null;

  @ApiProperty(quantity)
  requestedQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  issuedQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  outstandingQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  closedQuantity!: number;

  @ApiProperty({ enum: [...materialDemandStatuses], enumName: 'MaterialDemandStatus' })
  status!: TaskMaterialDemandLine['status'];

  @ApiProperty(nullableId)
  retainedForWorkOrderId!: string | null;
}

export class TaskMaterialDemandPageDto extends PageDto {
  @ApiProperty({ type: [TaskMaterialDemandLineDto] })
  items!: TaskMaterialDemandLineDto[];
}

class TaskMaterialReturnDto {
  @ApiProperty({ type: String })
  orderNo!: string;

  @ApiProperty(nonNegativeQuantity)
  quantity!: number;
}

export class TaskMaterialIssueDto implements TaskMaterialIssue {
  @ApiProperty({ ...databaseId, description: '领料出库明细 ID' })
  id!: string;

  @ApiProperty(databaseId)
  demandId!: string;

  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty(databaseId)
  batchId!: string;

  @ApiProperty({ type: String })
  batchCode!: string;

  @ApiProperty({ type: String })
  orderNo!: string;

  @ApiProperty(nonNegativeQuantity)
  quantity!: number;

  @ApiProperty({ type: String, enum: batchPriceSources, nullable: true })
  priceSource!: BatchPriceSource | null;

  @ApiProperty(nullableString)
  manualUnitPrice!: string | null;

  @ApiProperty({ ...nullableString, description: '采购推算价，试算时使用未按显示精度舍入的值' })
  purchaseUnitPrice!: string | null;

  @ApiProperty({ type: [TaskMaterialReturnDto] })
  returns!: TaskMaterialReturnDto[];
}

export class TaskMaterialDemandGroupDto implements TaskMaterialDemandGroup {
  @ApiProperty(databaseId)
  requestId!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty({ enum: [...materialRequestKinds], enumName: 'MaterialRequestKind' })
  requestKind!: TaskMaterialDemandGroup['requestKind'];

  @ApiProperty({
    ...quantity,
    nullable: true,
    description: '初始确认时的任务订单数量，人工追加为空。',
  })
  plannedQuantity!: number | null;

  @ApiProperty(nullableString)
  reason!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  lineCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  openLineCount!: number;

  @ApiProperty(nonNegativeQuantity)
  requestedQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  issuedQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  outstandingQuantity!: number;

  @ApiProperty(nonNegativeQuantity)
  closedQuantity!: number;
}

export class TaskMaterialDemandGroupPageDto extends PageDto {
  @ApiProperty({ type: Boolean, description: '本任务是否已确认初始需求，包含其他页的分组。' })
  initialConfirmed!: boolean;

  @ApiProperty({ type: [TaskMaterialDemandGroupDto] })
  items!: TaskMaterialDemandGroupDto[];
}

export class TaskMaterialDemandStatusQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ enum: materialDemandStatuses, enumName: 'MaterialDemandStatus' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(materialDemandStatuses)
  status?: MaterialDemandStatus;
}

export class TaskMaterialDemandQueryDto extends TaskMaterialDemandStatusQueryDto {
  @ApiPropertyOptional({ ...databaseId, description: '仅核对本任务的指定需求行' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  demandId?: string;
}

export class TaskMaterialRequestIdParamDto extends WorkOrderIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  requestId!: string;
}

class RetainedWorkOrderMaterialDto implements RetainedWorkOrderMaterial {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty({ type: String })
  taskNo!: string;

  @ApiProperty(databaseId)
  materialId!: string;

  @ApiProperty({ type: String })
  materialCode!: string;

  @ApiProperty({ type: String })
  unit!: string;

  @ApiProperty(quantity)
  retainedQuantity!: number;
}

export class RetainedWorkOrderMaterialPageDto extends PageDto {
  @ApiProperty({ type: [RetainedWorkOrderMaterialDto] })
  items!: RetainedWorkOrderMaterialDto[];
}
