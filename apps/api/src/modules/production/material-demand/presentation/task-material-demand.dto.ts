import {
  materialRequestKinds,
  taskStatuses,
  workOrderQuantityMax,
  type TaskStatus,
} from '@mes/contracts/production';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  Max,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type { ProductBomMaterial } from '../../../product/public.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import {
  PageDto,
  WorkOrderIdParamDto,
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
  type TaskMaterialEntry,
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

class TaskMaterialEntryDto implements TaskMaterialEntry {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  materialId!: string;

  @ApiProperty(quantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;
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

  @ApiProperty({ type: String, pattern: '^[1-9][0-9]*$', example: '200' })
  requiredQuantity!: string;

  @ApiProperty({ type: Boolean })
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

  @ApiProperty(quantity)
  plannedQuantity!: number;

  @ApiProperty({ type: Boolean })
  initialConfirmed!: boolean;

  @ApiProperty({ ...version, nullable: true })
  productBomVersion!: number | null;

  @ApiProperty({ type: [TaskMaterialBasisLineDto] })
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

class TaskMaterialDemandLineDto extends WorkOrderVersionDto implements TaskMaterialDemandLine {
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

  @ApiProperty({ ...quantity, nullable: true })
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
