import { MaxTextLength } from '../../../../../../common/http/max-text-length.js';
import {
  reportTypes,
  type ReportType,
  taskStatuses,
  trackingCardBatchLimit,
  trackingCardStatuses,
  trackingResolutions,
  workOrderMaxLength,
  workOrderQuantityMax,
  type TaskStatus,
  type TrackingCardStatus,
  type TrackingResolution,
  type WorkOrderType,
} from '@mes/contracts/production';
import {
  ApiExtraModels,
  getSchemaPath,
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  OmitType,
  PickType,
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
import { isWorkOrderDate } from '../../../../domain/work-order.js';
import { TaskStepSopFileDto } from '../../../../tasks/presentation/http/production-task.dto.js';
import { isDatabaseId } from '../../../../../../common/persistence/database-id.js';
import { toQueryBoolean } from '../../../../../../presentation/http/query-transform.js';
import {
  databaseId,
  dateTime,
  nullableDateTime,
  nullableId,
  nullableString,
  PageDto,
  trimString,
  workOrderTypeEnum,
  WorkOrderPageQueryDto,
  WorkOrderReasonDto,
  WorkOrderSearchQueryDto,
  WorkOrderVersionDto,
} from '../../../../presentation/http/work-order.dto.js';
import type {
  AuxiliaryReportInput,
  TaskStepReportInput,
  CorrectAuxiliaryReportInput,
  AssignTrackingOperatorInput,
  CorrectTrackingReportInput,
  TrackingCardBulkCreationInput,
  TrackingCardCreationInput,
  TrackingCardScanInput,
  TrackingCardVoidInput,
  TrackingVisitCommandInput,
} from '../../application/tracking.repository.js';
import {
  trackingCardNumberMaxLength,
  trackingCompletionKinds,
  trackingTaskScopes,
  trackingWorkbenchStatistics,
  type CorrectTrackingReportResult,
  type CreatedTrackingCard,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingCompletionKind,
  type TrackingReportCorrection,
  type TrackingPersonnelSnapshot,
  type AuxiliaryReport,
  type AuxiliaryCorrection,
  type StepReportSummary,
  type TrackingReport,
  type TrackingScanResult,
  type TrackingStep,
  type TrackingTask,
  type TrackingTaskScope,
  type TrackingVisit,
  type TrackingWorkbench,
  type TrackingWorkbenchStatistics,
  type TrackingWorkbenchSummary,
  type VoidedTrackingCard,
} from '../../domain/tracking.js';

const quantityInput = { type: 'integer', minimum: 1, maximum: workOrderQuantityMax } as const;
const reportedQuantityRange = { ...quantityInput, minimum: 0 } as const;
const nonnegativeInteger = { type: 'integer', minimum: 0 } as const;
const trackingCardStatusEnum = { enum: [...trackingCardStatuses], enumName: 'TrackingCardStatus' };
const trackingResolutionEnum = { enum: [...trackingResolutions], enumName: 'TrackingResolution' };

export class TrackingCardParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  cardId!: string;
}

export class TrackingTaskParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId!: string;
}

export class WorkbenchStepSopParamDto extends TrackingTaskParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId!: string;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  fileId!: string;
}

export class TrackingVisitParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class TrackingCardListQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional({ maxLength: trackingCardNumberMaxLength })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(trackingCardNumberMaxLength)
  keyword?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId?: string;

  @ApiPropertyOptional(trackingCardStatusEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(trackingCardStatuses)
  status?: TrackingCardStatus;

  @ApiPropertyOptional(trackingResolutionEnum)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(trackingResolutions)
  abnormalityResolution?: TrackingResolution;
}

export class TrackingTaskOptionsQueryDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional({
    enum: [...trackingTaskScopes],
    enumName: 'TrackingTaskScope',
    default: 'all',
    description: 'active 仅返回执行中的批量任务，auxiliary 返回已下达和执行中的批量任务。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(trackingTaskScopes)
  scope?: TrackingTaskScope;
}

export class TrackingWorkbenchQueryDto {
  @ApiPropertyOptional({
    enum: [...trackingWorkbenchStatistics],
    enumName: 'TrackingWorkbenchStatistics',
    default: 'none',
    description: '默认只查任务与工序。steps 增加工序进度，all 同时增加任务汇总。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(trackingWorkbenchStatistics)
  statistics?: TrackingWorkbenchStatistics;

  @ApiPropertyOptional({
    default: false,
    description: '有工作台查看权限时，附上报工可预览的任务工序 SOP。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  includeSops?: boolean;
}

export class ReportSummaryQueryDto {
  @ApiPropertyOptional({ description: '只看有报废或无报废的工序作业。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  hasScrap?: boolean;
  @ApiPropertyOptional({ enum: reportTypes, enumName: 'ReportType' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(reportTypes)
  reportType?: ReportType;
  @ApiPropertyOptional({ format: 'date', description: '报工开始日期，按北京时间计算，含当天。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'reportDate', validator: { validate: isWorkOrderDate } })
  startDate?: string;

  @ApiPropertyOptional({
    format: 'date',
    description: '报工结束日期，含当天。查单日时与开始日期相同。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'reportDate', validator: { validate: isWorkOrderDate } })
  endDate?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId?: string;
}

export class TrackingReportQueryDto extends IntersectionType(
  WorkOrderPageQueryDto,
  ReportSummaryQueryDto,
) {
  @ApiPropertyOptional({ maxLength: workOrderMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  stepKeyword?: string;

  @ApiPropertyOptional({ maxLength: workOrderMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  operatorKeyword?: string;

  @ApiPropertyOptional({ maxLength: workOrderMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  leaderKeyword?: string;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  operatorId?: string;

  @ApiPropertyOptional({ description: '是否未登记操作员。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  unassignedOperator?: boolean;

  @ApiPropertyOptional({ ...databaseId, description: '标准工序 ID，包含在任务工序上登记的报工。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  processStepId?: string;

  @ApiPropertyOptional({ description: '是否按标准工序单独登记。' })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  standaloneStep?: boolean;

  @ApiPropertyOptional(databaseId)
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId?: string;

  @ApiPropertyOptional({ ...databaseId, description: '该工序到站时登记的组长。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  personnelId?: string;
}

class TrackingPersonnelInputDto {
  @ApiProperty({ ...databaseId, description: '本次办理的组长。' })
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  personnelId!: string;
}

class TrackingCreationDto extends TrackingPersonnelInputDto {
  @ApiPropertyOptional({ ...nullableString, maxLength: workOrderMaxLength.remark })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.remark)
  remark?: string | null;
}

export class CreateProductionTrackingCardDto
  extends TrackingCreationDto
  implements TrackingCardCreationInput
{
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId!: string;

  @ApiProperty(quantityInput)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity!: number;
}

export class AuxiliaryReportInputDto
  extends IntersectionType(TrackingTaskParamDto, TrackingPersonnelInputDto)
  implements AuxiliaryReportInput
{
  @ApiProperty(quantityInput)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  inputQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  @IsInt()
  @Min(0)
  @Max(workOrderQuantityMax)
  scrapQuantity!: number;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  operatorId!: string;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  processStepId!: string;
}

export class TaskStepReportDto
  extends IntersectionType(
    PickType(AuxiliaryReportInputDto, [
      'personnelId',
      'operatorId',
      'inputQuantity',
      'scrapQuantity',
    ]),
    PickType(CreateProductionTrackingCardDto, ['stepId']),
  )
  implements Omit<TaskStepReportInput, 'taskId'> {}

export class CorrectAuxiliaryReportDto
  extends IntersectionType(
    OmitType(AuxiliaryReportInputDto, ['taskId', 'processStepId']),
    PickType(WorkOrderReasonDto, ['reason']),
  )
  implements CorrectAuxiliaryReportInput
{
  @ApiPropertyOptional({ ...databaseId, description: '按任务工序报工时填写本任务的工序 ID。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId?: string;

  @ApiPropertyOptional({ ...databaseId, description: '按标准工序报工时填写辅助工序 ID。' })
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  processStepId?: string;

  @ApiProperty(nullableId)
  @ValidateIf((_object, value) => value !== null)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  latestCorrectionId!: string | null;
}

export class CreateProductionTrackingCardsDto
  extends TrackingCreationDto
  implements TrackingCardBulkCreationInput
{
  @ApiProperty(quantityInput)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  totalQuantity!: number;

  @ApiProperty(quantityInput)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantityPerCard!: number;
}

export class ScanProductionTrackingCardDto
  extends TrackingPersonnelInputDto
  implements TrackingCardScanInput
{
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId!: string;

  @ApiProperty({ minLength: 1, maxLength: trackingCardNumberMaxLength, example: '2611198k1' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(trackingCardNumberMaxLength)
  cardNo!: string;

  @ApiPropertyOptional({
    enum: ['tray'],
    description: 'tray 表示输入为烤盘二维码。',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['tray'])
  scanMode?: 'tray';

  @ApiPropertyOptional({ description: '仅首道随卡工序扫空盘时可按本盘数量自动建卡，默认关闭。' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  createIfEmpty?: boolean;

  @ApiPropertyOptional(quantityInput)
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(workOrderQuantityMax)
  quantity?: number;

  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId!: string;
}

export class VoidProductionTrackingCardDto
  extends WorkOrderReasonDto
  implements TrackingCardVoidInput {}

export class CompleteProductionTrackingVisitDto
  extends IntersectionType(TrackingPersonnelInputDto, WorkOrderVersionDto)
  implements TrackingVisitCommandInput {}

export class AssignProductionTrackingOperatorDto
  extends CompleteProductionTrackingVisitDto
  implements AssignTrackingOperatorInput
{
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  operatorId!: string;
}

export class CorrectProductionTrackingReportDto
  extends IntersectionType(
    AssignProductionTrackingOperatorDto,
    PickType(WorkOrderReasonDto, ['reason']),
    PickType(AuxiliaryReportInputDto, ['inputQuantity', 'scrapQuantity']),
  )
  implements CorrectTrackingReportInput {}

class TrackingProductDto {
  @ApiProperty(databaseId)
  productId!: string;

  @ApiProperty()
  productCode!: string;

  @ApiProperty()
  productName!: string;
}

class TrackingPersonnelDto implements TrackingPersonnelSnapshot {
  @ApiProperty(databaseId)
  personnelId!: string;

  @ApiProperty()
  personnelCode!: string;

  @ApiProperty()
  personnelName!: string;
}

export class TrackingTaskDto extends TrackingProductDto implements TrackingTask {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  taskNo!: string;

  @ApiProperty(workOrderTypeEnum)
  taskType!: WorkOrderType;

  @ApiProperty(nullableId)
  workOrderId!: string | null;

  @ApiProperty(nullableString)
  workOrderNo!: string | null;

  @ApiProperty()
  unit!: string;

  @ApiProperty({ enum: [...taskStatuses], enumName: 'TaskStatus' })
  status!: TaskStatus;

  @ApiProperty(quantityInput)
  plannedQuantity!: number;
}

export class TrackingCardDto
  extends IntersectionType(TrackingProductDto, TrackingPersonnelDto, WorkOrderVersionDto)
  implements TrackingCard
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ maxLength: trackingCardNumberMaxLength })
  cardNo!: string;

  @ApiProperty(databaseId)
  taskId!: string;

  @ApiProperty()
  taskNo!: string;

  @ApiProperty({ enum: [...taskStatuses], enumName: 'TaskStatus' })
  taskStatus!: TaskStatus;

  @ApiProperty(nullableId)
  workOrderId!: string | null;

  @ApiProperty(nullableString)
  workOrderNo!: string | null;

  @ApiProperty()
  unit!: string;

  @ApiProperty(nonnegativeInteger)
  quantity!: number;

  @ApiProperty(trackingCardStatusEnum)
  status!: TrackingCardStatus;

  @ApiProperty(nullableId)
  currentStepId!: string | null;

  @ApiProperty(nullableString)
  currentStepName!: string | null;

  @ApiProperty({ description: '当前已到站的工序是否完工。' })
  currentStepCompleted!: boolean;

  @ApiProperty()
  requiredStepsCompleted!: boolean;

  @ApiProperty(nonnegativeInteger)
  abnormalityCount!: number;

  @ApiProperty({ type: [String] })
  abnormalityLabels!: string[];

  @ApiProperty(nonnegativeInteger)
  activeItemMarkCount!: number;

  @ApiProperty(nonnegativeInteger)
  scrappedItemMarkCount!: number;

  @ApiProperty(nonnegativeInteger)
  cancelledItemMarkCount!: number;

  @ApiProperty(nullableString)
  remark!: string | null;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;

  @ApiProperty(nullableString)
  voidReason!: string | null;

  @ApiProperty(nullableDateTime)
  voidedAt!: string | null;

  @ApiProperty(nullableId)
  voidedBy!: string | null;
}

export class TrackingVisitDto
  extends IntersectionType(TrackingProductDto, TrackingPersonnelDto)
  implements TrackingVisit
{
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

  @ApiProperty(databaseId)
  stepId!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  stepOrder!: number;

  @ApiProperty()
  stepCode!: string;

  @ApiProperty()
  stepName!: string;

  @ApiProperty(nullableId)
  operatorId!: string | null;

  @ApiProperty(nullableString)
  operatorCode!: string | null;

  @ApiProperty(nullableString)
  operatorName!: string | null;

  @ApiProperty(nullableId)
  reportLeaderId!: string | null;

  @ApiProperty(nullableString)
  reportLeaderCode!: string | null;

  @ApiProperty(nullableString)
  reportLeaderName!: string | null;

  @ApiProperty(dateTime)
  arrivedAt!: string;

  @ApiProperty(databaseId)
  arrivedBy!: string;

  @ApiProperty(nullableDateTime)
  completedAt!: string | null;

  @ApiProperty(nullableId)
  completedBy!: string | null;

  @ApiProperty({ type: String, enum: [...trackingCompletionKinds], nullable: true })
  completionKind!: TrackingCompletionKind | null;

  @ApiProperty(quantityInput)
  inputQuantity!: number;
  @ApiProperty(nonnegativeInteger)
  scrapQuantity!: number;

  @ApiProperty({ ...reportedQuantityRange, nullable: true })
  reportedQuantity!: number | null;
}

export class TrackingReportDto
  extends OmitType(TrackingVisitDto, ['completedAt', 'completedBy', 'reportedQuantity'])
  implements TrackingReport
{
  @ApiProperty({ enum: ['tracking'] })
  reportType!: 'tracking';

  @ApiProperty({ ...databaseId, description: '到站作业 ID，用于查询和更正报工。' })
  visitId!: string;

  @ApiProperty(databaseId)
  processStepId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, description: '追踪卡的当前版本。' })
  cardVersion!: number;

  @ApiProperty({ description: '该工序已完工且仍在报工更正期限内。' })
  canCorrect!: boolean;

  @ApiProperty(dateTime)
  completedAt!: string;

  @ApiProperty(databaseId)
  completedBy!: string;

  @ApiProperty(reportedQuantityRange)
  reportedQuantity!: number;
}

export class TrackingReportCorrectionDto
  extends TrackingPersonnelDto
  implements TrackingReportCorrection
{
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty(databaseId)
  visitId!: string;

  @ApiProperty(nullableId)
  previousOperatorId!: string | null;

  @ApiProperty(nullableString)
  previousOperatorCode!: string | null;

  @ApiProperty(nullableString)
  previousOperatorName!: string | null;

  @ApiProperty(quantityInput)
  previousInputQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  previousScrapQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  previousReportedQuantity!: number;

  @ApiProperty(quantityInput)
  inputQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  scrapQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  reportedQuantity!: number;

  @ApiProperty(databaseId)
  operatorId!: string;

  @ApiProperty()
  operatorCode!: string;

  @ApiProperty()
  operatorName!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty(databaseId)
  createdBy!: string;

  @ApiProperty(dateTime)
  createdAt!: string;
}

export class TrackingCardDetailDto extends TrackingCardDto implements TrackingCardDetail {
  @ApiProperty({ ...nullableString, description: '当前不能作废的原因。允许作废时为空。' })
  voidBlockedReason!: string | null;

  @ApiProperty({ type: [TrackingVisitDto] })
  visits!: TrackingVisitDto[];
}

export class TrackingCardPageDto extends PageDto {
  @ApiProperty({ type: [TrackingCardDto] })
  items!: TrackingCardDto[];
}

export class TrackingTaskOptionDto extends PickType(TrackingTaskDto, [
  'id',
  'taskNo',
  'taskType',
  'productName',
  'status',
] as const) {}

export class TrackingTaskOptionPageDto extends PageDto {
  @ApiProperty({ type: [TrackingTaskOptionDto] })
  items!: TrackingTaskOptionDto[];
}

export class AuxiliaryStepOptionDto extends PickType(TrackingVisitDto, [
  'id',
  'stepCode',
  'stepName',
]) {}

export class AuxiliaryReportDto
  extends PickType(TrackingReportDto, [
    'id',
    'taskId',
    'taskNo',
    'productName',
    'stepCode',
    'stepName',
    'inputQuantity',
    'scrapQuantity',
    'completedAt',
    'completedBy',
  ])
  implements AuxiliaryReport
{
  @ApiProperty({ enum: ['auxiliary'] })
  reportType!: 'auxiliary';

  @ApiProperty({ ...nullableId, description: '按任务工序登记时所选的任务工序 ID。' })
  stepId!: string | null;

  @ApiProperty({ type: 'integer', nullable: true, minimum: 1 })
  stepOrder!: number | null;

  @ApiProperty(nullableId)
  latestCorrectionId!: string | null;

  @ApiProperty()
  canCorrect!: boolean;

  @ApiProperty(reportedQuantityRange)
  reportedQuantity!: number;

  @ApiProperty(databaseId)
  processStepId!: string;

  @ApiProperty(databaseId)
  operatorId!: string;

  @ApiProperty()
  operatorCode!: string;

  @ApiProperty()
  operatorName!: string;

  @ApiProperty(databaseId)
  reportLeaderId!: string;

  @ApiProperty()
  reportLeaderCode!: string;

  @ApiProperty()
  reportLeaderName!: string;
}

export class StepReportSummaryDto
  extends PickType(TrackingReportDto, [
    'taskId',
    'taskNo',
    'productName',
    'processStepId',
    'stepCode',
    'stepName',
    'operatorId',
    'operatorCode',
    'operatorName',
  ])
  implements StepReportSummary
{
  @ApiProperty({ format: 'date', description: '报工日期，按北京时间计算。' })
  reportDate!: string;

  @ApiProperty({ ...nullableId, description: '任务工序 ID。按标准工序单独登记时为空。' })
  stepId!: string | null;

  @ApiProperty({ type: 'integer', nullable: true, minimum: 1 })
  stepOrder!: number | null;

  @ApiProperty(nonnegativeInteger)
  inputQuantity!: number;
  @ApiProperty(nonnegativeInteger)
  scrapQuantity!: number;
  @ApiProperty(nonnegativeInteger)
  trackingCount!: number;

  @ApiProperty(nonnegativeInteger)
  trackingQuantity!: number;

  @ApiProperty(nonnegativeInteger)
  auxiliaryCount!: number;

  @ApiProperty(nonnegativeInteger)
  auxiliaryQuantity!: number;
}

@ApiExtraModels(TrackingReportDto, AuxiliaryReportDto)
export class TrackingReportPageDto extends PageDto {
  @ApiProperty({
    type: 'array',
    items: {
      oneOf: [
        { $ref: getSchemaPath(TrackingReportDto) },
        { $ref: getSchemaPath(AuxiliaryReportDto) },
      ],
    },
  })
  items!: (TrackingReportDto | AuxiliaryReportDto)[];
}

export class AuxiliaryCorrectionDto
  extends PickType(TrackingReportCorrectionDto, [
    'id',
    'createdAt',
    'createdBy',
    'personnelId',
    'personnelCode',
    'personnelName',
    'reason',
  ])
  implements AuxiliaryCorrection
{
  @ApiProperty()
  previousOperator!: string;

  @ApiProperty()
  operator!: string;

  @ApiProperty()
  previousStep!: string;

  @ApiProperty()
  step!: string;

  @ApiProperty(quantityInput)
  previousInputQuantity!: number;
  @ApiProperty(reportedQuantityRange)
  previousScrapQuantity!: number;
  @ApiProperty(quantityInput)
  inputQuantity!: number;
  @ApiProperty(reportedQuantityRange)
  scrapQuantity!: number;
  @ApiProperty(reportedQuantityRange)
  previousQuantity!: number;

  @ApiProperty(reportedQuantityRange)
  quantity!: number;
}

export class AuxiliaryCorrectionPageDto extends PageDto {
  @ApiProperty({ type: [AuxiliaryCorrectionDto] })
  items!: AuxiliaryCorrectionDto[];
}

export class TrackingReportCorrectionPageDto extends PageDto {
  @ApiProperty({ type: [TrackingReportCorrectionDto] })
  items!: TrackingReportCorrectionDto[];
}

export class TrackingStepDto implements TrackingStep {
  @ApiProperty({ type: [TaskStepSopFileDto], description: '工作台可查看的本次任务工序 SOP。' })
  sopFiles!: TaskStepSopFileDto[];

  @ApiProperty({ description: '该工序是否随卡。' })
  enabled!: boolean;

  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  stepOrder!: number;

  @ApiProperty()
  stepCode!: string;

  @ApiProperty()
  stepName!: string;

  @ApiPropertyOptional({ ...nonnegativeInteger, description: '已到本站且待完工的卡数。' })
  currentCardCount?: number;

  @ApiPropertyOptional({ ...nonnegativeInteger, description: '本站已结束的作业数，包含整盘报废。' })
  completedCardCount?: number;

  @ApiPropertyOptional({ ...nonnegativeInteger, description: '本站累计报工量。' })
  reportedQuantity?: number;
}

export class TrackingWorkbenchSummaryDto implements TrackingWorkbenchSummary {
  @ApiProperty(nonnegativeInteger)
  totalCardCount!: number;

  @ApiProperty(nonnegativeInteger)
  scrappedCardCount!: number;

  @ApiProperty(nonnegativeInteger)
  voidedCardCount!: number;

  @ApiProperty(nonnegativeInteger)
  abnormalityCount!: number;

  @ApiProperty({
    ...nonnegativeInteger,
    description: '当前任务的产品已确认且未撤销的产出量，含手动登记。',
  })
  availableQuantity!: number;
}

export class TrackingWorkbenchDto implements TrackingWorkbench {
  @ApiProperty({ type: TrackingTaskDto })
  task!: TrackingTaskDto;

  @ApiProperty({ type: [TrackingStepDto] })
  steps!: TrackingStepDto[];

  @ApiPropertyOptional({ type: TrackingWorkbenchSummaryDto })
  summary?: TrackingWorkbenchSummaryDto;
}

export class TrackingScanResultDto implements TrackingScanResult {
  @ApiPropertyOptional({ description: '本次扫空盘时新建了追踪卡' })
  createdCard?: boolean;

  @ApiProperty({ type: TrackingCardDetailDto })
  card!: TrackingCardDetailDto;

  @ApiProperty()
  duplicate!: boolean;

  @ApiProperty({ description: '上站待完工时为 true，card 返回原卡和到站记录。' })
  previousStepPending!: boolean;
}

class CreatedTrackingCardDto
  extends PickType(TrackingCardDto, ['id', 'cardNo', 'unit'])
  implements CreatedTrackingCard
{
  @ApiProperty(quantityInput)
  quantity!: number;
}

export class TrackingCardsCreatedDto implements CreateTrackingCardsResult {
  @ApiProperty({
    type: [CreatedTrackingCardDto],
    minItems: 1,
    maxItems: trackingCardBatchLimit,
    description: '按建卡顺序返回，补打使用本批原卡号。',
  })
  cards!: CreatedTrackingCardDto[];
}

export class VoidedTrackingCardDto
  extends PickType(TrackingCardDto, ['id'])
  implements VoidedTrackingCard {}

export class CorrectTrackingReportResultDto
  extends IntersectionType(
    TrackingCardParamDto,
    PickType(TrackingReportCorrectionDto, [
      'visitId',
      'operatorId',
      'inputQuantity',
      'scrapQuantity',
    ]),
  )
  implements CorrectTrackingReportResult
{
  @ApiProperty({ type: 'integer', minimum: 1, description: '本次更正后的追踪卡版本。' })
  cardVersion!: number;
}
