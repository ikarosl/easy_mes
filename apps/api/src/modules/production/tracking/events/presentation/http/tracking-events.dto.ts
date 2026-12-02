import {
  quantityChangeScenarios,
  taskTextLimit,
  trackingAbnormalityLabelLimit,
  trackingAbnormalityLabelMaxLength,
  trackingItemMarkAvailabilityBatchSize,
  trackingItemMarkCodeMaxLength,
  trackingItemMarkStatuses,
  trackingResolutions,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { isDatabaseId } from '../../../../../../common/persistence/database-id.js';
import { workOrderVersionMax } from '../../../../domain/work-order.js';
import {
  PageDto,
  WorkOrderPageQueryDto,
  WorkOrderVersionDto,
  databaseId,
  dateTime,
  nullableId,
  nullableString,
  trimString,
} from '../../../../presentation/http/work-order.dto.js';
import type {
  AdjustTrackingQuantityInput,
  CorrectTrackingScrapInput,
  SaveTrackingItemMarksResult,
  TrackingAbnormality,
  TrackingCardEventResult,
  TrackingEventPersonnel,
  TrackingItemMark,
  TrackingItemMarkAvailability,
  TrackingItemMarkHistory,
  TrackingItemMarkQuery,
  TrackingLabelQuery,
  TrackingQuantityChange,
  TrackingScrappedItemMarkDetail,
} from '../../application/tracking-events.repository.js';
import {
  markHistoryActions,
  normalizeTrackingMarkCode,
  trackingMarkCodePattern,
  type MarkHistoryAction,
  type QuantityChangeScenario,
  type TrackingItemMarkChange,
  type TrackingItemMarkStatus,
  type TrackingResolution,
} from '../../domain/tracking-events.js';

const itemMarkFilters = [...trackingItemMarkStatuses, 'occupied'] as const;
const itemMarkStatus = { enum: [...trackingItemMarkStatuses], enumName: 'TrackingItemMarkStatus' };
const resolution = { enum: [...trackingResolutions], enumName: 'TrackingResolution' };
const scenario = { enum: [...quantityChangeScenarios], enumName: 'TrackingQuantityChangeScenario' };
const quantity = { type: 'integer', minimum: 1, maximum: workOrderQuantityMax } as const;
const remainingQuantity = { ...quantity, minimum: 0 };
const version = { type: 'integer', minimum: 1, maximum: workOrderVersionMax } as const;
const markCode = {
  type: String,
  pattern: trackingMarkCodePattern.source,
  maxLength: trackingItemMarkCodeMaxLength,
};
const storedMarkCode = {
  type: String,
  pattern: `^[0-9]{1,${trackingItemMarkCodeMaxLength}}$`,
  maxLength: trackingItemMarkCodeMaxLength,
};
const markCodeError = '实物码须为不超过 32 位的正整数';
const previousMarkCodePattern = new RegExp(storedMarkCode.pattern);

const scrappedItemMarkIds = {
  type: 'array',
  maxItems: workOrderQuantityMax,
  uniqueItems: true,
  items: { ...databaseId, type: 'string' },
} as const;

const IsDatabaseId = (options?: ValidationOptions) =>
  ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } }, options);

const NormalizeMark = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? normalizeTrackingMarkCode(value.trim()) : value;

export class TrackingEventTaskParamDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  taskId!: string;
}

export class TrackingEventCardParamDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  cardId!: string;
}

export class TrackingEventAbnormalityParamDto extends TrackingEventCardParamDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  abnormalityId!: string;
}

export class TrackingItemMarkIdParamDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  id!: string;
}

export class TrackingItemMarkQueryDto
  extends WorkOrderPageQueryDto
  implements TrackingItemMarkQuery
{
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @IsDatabaseId()
  taskId?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @IsDatabaseId()
  cardId?: string;

  @ApiPropertyOptional({ maxLength: 150 })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  cardNo?: string;

  @ApiPropertyOptional({ maxLength: 160 })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(160)
  keyword?: string;

  @ApiPropertyOptional({ enum: itemMarkFilters, enumName: 'TrackingItemMarkFilter' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(itemMarkFilters)
  status?: TrackingItemMarkQuery['status'];
}

export class TrackingItemMarkAvailabilityInputDto {
  @ApiProperty({
    type: 'array',
    minItems: 1,
    maxItems: trackingItemMarkAvailabilityBatchSize,
    items: { ...markCode, type: 'string' },
  })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map((entry: unknown) => NormalizeMark({ value: entry })) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(trackingItemMarkAvailabilityBatchSize)
  @Matches(trackingMarkCodePattern, { each: true, message: markCodeError })
  markCodes!: string[];
}

export class TrackingItemMarkChangeDto implements TrackingItemMarkChange {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  cardId!: string;

  @ApiProperty(version)
  @IsInt()
  @Min(1)
  @Max(workOrderVersionMax)
  cardVersion!: number;

  @ApiProperty(nullableId)
  @ValidateIf((_object, value) => value !== null)
  @IsDatabaseId()
  markId!: string | null;

  @ApiProperty({ ...storedMarkCode, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @Matches(previousMarkCodePattern)
  previousMarkCode!: string | null;

  @ApiProperty({ ...version, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(workOrderVersionMax)
  version!: number | null;

  @ApiProperty({ ...markCode, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @Transform(NormalizeMark)
  @Matches(trackingMarkCodePattern, { message: markCodeError })
  markCode!: string | null;
}

export class SaveTrackingItemMarksDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  personnelId!: string;

  @ApiPropertyOptional({ maxLength: taskTextLimit, description: '改号或解绑时必填。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(taskTextLimit)
  reason?: string;

  @ApiProperty({ type: [TrackingItemMarkChangeDto], minItems: 1, maxItems: workOrderQuantityMax })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(workOrderQuantityMax)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TrackingItemMarkChangeDto)
  changes!: TrackingItemMarkChangeDto[];
}

export class SaveTrackingItemMarksResultDto implements SaveTrackingItemMarksResult {
  @ApiProperty(quantity)
  changedCount!: number;
}

export class TrackingLabelQueryDto extends WorkOrderPageQueryDto implements TrackingLabelQuery {
  @ApiPropertyOptional({ ...databaseId, description: '省略时查询一般异常标签。' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsDatabaseId()
  taskStepId?: string;

  @ApiPropertyOptional({ maxLength: trackingAbnormalityLabelMaxLength })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(trackingAbnormalityLabelMaxLength)
  keyword?: string;
}

export class TrackingLabelPageDto extends PageDto {
  @ApiProperty({ type: [String] })
  items!: string[];
}

export class CreateTrackingAbnormalityDto extends WorkOrderVersionDto {
  @ApiProperty(databaseId)
  @IsDatabaseId()
  personnelId!: string;

  @ApiPropertyOptional({ ...nullableId, description: '本卡已到站的工序，留空表示无关联。' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsDatabaseId()
  relatedTaskStepId?: string | null;

  @ApiProperty(resolution)
  @IsIn(trackingResolutions)
  resolution!: TrackingResolution;

  @ApiProperty(quantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;

  @ApiProperty({
    type: 'array',
    minItems: 1,
    maxItems: trackingAbnormalityLabelLimit,
    items: { type: 'string', minLength: 1, maxLength: trackingAbnormalityLabelMaxLength },
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(trackingAbnormalityLabelLimit)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(trackingAbnormalityLabelMaxLength, { each: true })
  labels!: string[];

  @ApiPropertyOptional(scrappedItemMarkIds)
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(workOrderQuantityMax)
  @ArrayUnique()
  @IsDatabaseId({ each: true })
  scrappedItemMarkIds?: string[];
}

export class CorrectTrackingScrapDto
  extends WorkOrderVersionDto
  implements CorrectTrackingScrapInput
{
  @ApiProperty(scrappedItemMarkIds)
  @IsArray()
  @ArrayMaxSize(workOrderQuantityMax)
  @ArrayUnique()
  @IsDatabaseId({ each: true })
  scrappedItemMarkIds!: string[];

  @ApiProperty({ minLength: 1, maxLength: taskTextLimit })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(taskTextLimit)
  reason!: string;
}

export class AdjustTrackingQuantityDto
  extends WorkOrderVersionDto
  implements AdjustTrackingQuantityInput
{
  @ApiProperty(databaseId)
  @IsDatabaseId()
  personnelId!: string;

  @ApiProperty(quantity)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;

  @ApiProperty({ minLength: 1, maxLength: taskTextLimit })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(taskTextLimit)
  reason!: string;
}

export class TrackingCardEventResultDto implements TrackingCardEventResult {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  cardId!: string;

  @ApiProperty(version)
  cardVersion!: number;

  @ApiProperty(remainingQuantity)
  currentQuantity!: number;
}

export class TrackingEventPersonnelDto implements TrackingEventPersonnel {
  @ApiProperty(databaseId)
  personnelId!: string;

  @ApiProperty()
  personnelCode!: string;

  @ApiProperty()
  personnelName!: string;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;
}

export class TrackingItemMarkDto extends TrackingEventPersonnelDto implements TrackingItemMark {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  cardId!: string;

  @ApiProperty()
  cardNo!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty()
  taskNo!: string;

  @ApiProperty(version)
  cardVersion!: number;

  @ApiProperty(storedMarkCode)
  markCode!: string;

  @ApiProperty(itemMarkStatus)
  status!: TrackingItemMarkStatus;

  @ApiProperty(version)
  version!: number;

  @ApiProperty()
  canClear!: boolean;

  @ApiProperty(nullableId)
  scrapAbnormalityId!: string | null;

  @ApiProperty(nullableString)
  unbindReason!: string | null;
}

export class TrackingItemMarkPageDto extends PageDto {
  @ApiProperty({ type: [TrackingItemMarkDto] })
  items!: TrackingItemMarkDto[];
}

export class TrackingItemMarkAvailabilityDto implements TrackingItemMarkAvailability {
  @ApiProperty(markCode)
  markCode!: string;

  @ApiProperty()
  available!: boolean;
}

export class TrackingItemMarkAvailabilityResultDto {
  @ApiProperty({ type: [TrackingItemMarkAvailabilityDto] })
  items!: TrackingItemMarkAvailabilityDto[];
}

export class TrackingItemMarkHistoryDto implements TrackingItemMarkHistory {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ enum: [...markHistoryActions], enumName: 'TrackingItemMarkHistoryAction' })
  action!: MarkHistoryAction;

  @ApiProperty({ ...storedMarkCode, nullable: true })
  previousMarkCode!: string | null;

  @ApiProperty({ ...storedMarkCode, nullable: true })
  markCode!: string | null;

  @ApiProperty(nullableString)
  reason!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;
}

export class TrackingItemMarkHistoryPageDto extends PageDto {
  @ApiProperty({ type: [TrackingItemMarkHistoryDto] })
  items!: TrackingItemMarkHistoryDto[];
}

export class TrackingScrappedItemMarkDto implements TrackingScrappedItemMarkDetail {
  @ApiProperty(databaseId)
  itemMarkId!: string;

  @ApiProperty({ ...storedMarkCode, description: '该件被选入这笔报废时的刻码。' })
  markCode!: string;

  @ApiProperty({ ...nullableString, description: '该绑定当前占用的刻码。' })
  currentMarkCode!: string | null;
}

export class TrackingAbnormalityDto
  extends TrackingEventPersonnelDto
  implements TrackingAbnormality
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  cardId!: string;

  @ApiProperty(nullableId)
  taskStepId!: string | null;

  @ApiProperty(nullableString)
  taskStepName!: string | null;

  @ApiProperty(nullableId)
  relatedTaskStepId!: string | null;

  @ApiProperty(nullableString)
  relatedTaskStepName!: string | null;

  @ApiProperty(resolution)
  resolution!: TrackingResolution;

  @ApiProperty(quantity)
  quantity!: number;

  @ApiProperty({ type: [String] })
  labels!: string[];

  @ApiProperty({ type: [TrackingScrappedItemMarkDto] })
  scrappedItemMarks!: TrackingScrappedItemMarkDto[];
}

export class TrackingAbnormalityPageDto extends PageDto {
  @ApiProperty({ type: [TrackingAbnormalityDto] })
  items!: TrackingAbnormalityDto[];
}

export class TrackingQuantityChangeDto
  extends TrackingEventPersonnelDto
  implements TrackingQuantityChange
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  cardId!: string;

  @ApiProperty(nullableId)
  abnormalityId!: string | null;

  @ApiProperty(scenario)
  scenario!: QuantityChangeScenario;

  @ApiProperty(remainingQuantity)
  previousQuantity!: number;

  @ApiProperty(remainingQuantity)
  quantity!: number;

  @ApiProperty(nullableString)
  reason!: string | null;
}

export class TrackingQuantityChangePageDto extends PageDto {
  @ApiProperty({ type: [TrackingQuantityChangeDto] })
  items!: TrackingQuantityChangeDto[];
}
