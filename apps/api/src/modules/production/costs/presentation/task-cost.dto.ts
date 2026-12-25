import { batchPriceSources, type BatchPriceSource } from '@mes/contracts/inventory';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsObject, Matches, ValidateBy, ValidateNested } from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  TaskMaterialDemandLineDto,
  TaskMaterialIssueDto,
} from '../../material-demand/presentation/task-material-demand.dto.js';
import {
  PageDto,
  WorkOrderIdParamDto,
  databaseId,
  dateTime,
  nullableString,
} from '../../presentation/http/work-order.dto.js';
import type {
  SaveTaskCost,
  TaskCostItem,
  TaskCostLine,
  TaskCostRecord,
} from '../domain/task-cost.js';

const positive = { type: 'integer' as const, minimum: 1 };
const nonNegative = { type: 'integer' as const, minimum: 0 };
const basisPattern = /^[0-9a-f]{64}$/u;

export class TaskCostIdParamDto extends WorkOrderIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  costId!: string;
}

class TaskCostSourceDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  issueId!: string;

  @ApiProperty({ type: String, enum: batchPriceSources })
  @IsIn(batchPriceSources)
  source!: BatchPriceSource;
}

export class SaveTaskCostDto implements SaveTaskCost {
  @ApiProperty({
    pattern: basisPattern.source,
    description: '读取用料与核算时返回的依据，用于检查数据是否已变化。',
  })
  @Matches(basisPattern)
  basis!: string;

  @ApiProperty({
    type: [TaskCostSourceDto],
    description: '逐笔改选的单价来源。未改选的领料沿用当前批次设置。',
  })
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TaskCostSourceDto)
  sources!: TaskCostSourceDto[];
}

class TaskCostLineDto implements TaskCostLine {
  @ApiProperty(databaseId)
  issueId!: string;
  @ApiProperty()
  orderNo!: string;
  @ApiProperty(databaseId)
  materialId!: string;
  @ApiProperty()
  materialCode!: string;
  @ApiProperty()
  materialName!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty(databaseId)
  batchId!: string;
  @ApiProperty()
  batchCode!: string;
  @ApiProperty(nonNegative)
  issuedQuantity!: number;
  @ApiProperty(nonNegative)
  returnedQuantity!: number;
  @ApiProperty({ type: String, enum: batchPriceSources, nullable: true })
  source!: BatchPriceSource | null;
  @ApiProperty(nullableString)
  unitPrice!: string | null;
  @ApiProperty()
  amount!: string;
}

export class TaskCostItemDto implements TaskCostItem {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty(positive)
  revision!: number;
  @ApiProperty()
  taskNo!: string;
  @ApiProperty(databaseId)
  productId!: string;
  @ApiProperty()
  productName!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty(positive)
  plannedQuantity!: number;
  @ApiProperty(positive)
  outputQuantity!: number;
  @ApiProperty()
  totalAmount!: string;
  @ApiProperty()
  unitCost!: string;
  @ApiProperty()
  savedByName!: string;
  @ApiProperty(dateTime)
  savedAt!: string;
}

export class TaskCostRecordDto extends TaskCostItemDto implements TaskCostRecord {
  @ApiProperty({ type: [TaskCostLineDto] })
  lines!: TaskCostLineDto[];
}

export class TaskCostPageDto extends PageDto {
  @ApiProperty({ type: [TaskCostItemDto] })
  items!: TaskCostItemDto[];
}

export class TaskMaterialSummaryDto {
  @ApiProperty()
  taskNo!: string;
  @ApiProperty(nullableString)
  productName!: string | null;
  @ApiProperty(nullableString)
  unit!: string | null;
  @ApiProperty(positive)
  plannedQuantity!: number;
  @ApiProperty(nonNegative)
  outputQuantity!: number;
  @ApiProperty({ type: [TaskMaterialDemandLineDto], description: '本任务全部初始和人工追加需求' })
  demands!: TaskMaterialDemandLineDto[];
  @ApiProperty({
    type: [TaskMaterialIssueDto],
    description: '按原领料明细列出已确认的领料和退料，数量包含更正',
  })
  issues!: TaskMaterialIssueDto[];
  @ApiProperty({ pattern: basisPattern.source })
  basis!: string;
  @ApiProperty({ type: TaskCostRecordDto, nullable: true })
  latest!: TaskCostRecordDto | null;
  @ApiProperty()
  needsReview!: boolean;
  @ApiProperty(nonNegative)
  historyCount!: number;
}
