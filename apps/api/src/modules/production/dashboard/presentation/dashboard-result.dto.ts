import {
  taskStatuses,
  type TaskStatus,
  reportTypes,
  type ReportType,
} from '@mes/contracts/production';
import { ApiProperty, PickType } from '@nestjs/swagger';
import {
  databaseId,
  dateTime,
  nullableDateTime,
  nullableId,
  nullableString,
  PageDto,
} from '../../presentation/http/work-order.dto.js';
import { dashboardCardStages, type DashboardCardStage } from '../application/dashboard-queries.js';
import type {
  DashboardOption,
  DashboardScheduleItem,
  DashboardScheduleRow,
  DashboardStep,
  DashboardFlow,
  DashboardCard,
  DashboardStepReport,
  DashboardStepAbnormality,
  DashboardOutputItem,
  DashboardAbnormalityItem,
  DashboardAbnormalityDetail,
} from '../application/dashboard-queries.js';

export class DashboardOptionDto implements DashboardOption {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty()
  label!: string;
}

export class DashboardScheduleItemDto implements DashboardScheduleItem {
  @ApiProperty(nullableId)
  workOrderId!: string | null;
  @ApiProperty(nullableString)
  workOrderNo!: string | null;
  @ApiProperty(nullableString)
  workOrderPlanStartDate!: string | null;
  @ApiProperty(nullableString)
  workOrderPlanEndDate!: string | null;
  @ApiProperty()
  productName!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty(nullableId)
  taskId!: string | null;
  @ApiProperty(nullableString)
  taskNo!: string | null;
  @ApiProperty({ enum: [...taskStatuses], nullable: true })
  status!: TaskStatus | null;
  @ApiProperty({ type: 'integer', minimum: 0 })
  plannedQuantity!: number;
  @ApiProperty(nullableString)
  planStartDate!: string | null;
  @ApiProperty(nullableString)
  planEndDate!: string | null;
  @ApiProperty(nullableDateTime)
  startedAt!: string | null;
  @ApiProperty(nullableDateTime)
  endedAt!: string | null;
}

export class DashboardStepDto implements DashboardStep {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: 'integer', minimum: 0 })
  order!: number;
  @ApiProperty({ description: '该工序是否随卡。' })
  required!: boolean;
  @ApiProperty({ type: 'integer', minimum: 0 })
  quantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  cardCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0, description: '本站待报工的盘数' })
  pendingCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0, description: '本站已报工，等待下一站接收的盘数' })
  transferCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0, description: '随卡工序齐全，等待登记产出的盘数' })
  outputCount!: number;
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: '所选日期内完成的追踪卡报工量和辅助报工量之和',
  })
  reportedQuantity!: number;
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: '所选日期内登记在本任务工序上的有效随盘异常条数',
  })
  abnormalityCount!: number;
}

class DashboardFlowTaskDto extends PickType(DashboardScheduleItemDto, ['plannedQuantity', 'unit']) {
  @ApiProperty()
  taskNo!: string;
}
export class DashboardFlowDto implements DashboardFlow {
  @ApiProperty({ type: DashboardFlowTaskDto })
  task!: DashboardFlowTaskDto;
  @ApiProperty(nullableString)
  routeCode!: string | null;
  @ApiProperty(dateTime)
  asOf!: string;
  @ApiProperty({ type: [DashboardStepDto] })
  steps!: DashboardStepDto[];
  @ApiProperty({ type: 'integer', minimum: 0 })
  unusedQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  inProgressQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  outputQuantity!: number;
}

export class DashboardCardDto implements DashboardCard {
  @ApiProperty({ enum: dashboardCardStages, enumName: 'DashboardCardStage' })
  stage!: DashboardCardStage;
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty()
  cardNo!: string;
  @ApiProperty({ type: 'integer', minimum: 0 })
  quantity!: number;
  @ApiProperty(dateTime)
  arrivedAt!: string;
  @ApiProperty(nullableDateTime)
  completedAt!: string | null;
  @ApiProperty()
  personnelName!: string;
  @ApiProperty({ type: 'integer', minimum: 0 })
  abnormalityCount!: number;
}

export class DashboardStepReportDto implements DashboardStepReport {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty(nullableId)
  cardId!: string | null;
  @ApiProperty(nullableString)
  cardNo!: string | null;
  @ApiProperty({ enum: reportTypes, enumName: 'ReportType' })
  reportType!: ReportType;
  @ApiProperty(nullableString)
  operatorName!: string | null;
  @ApiProperty({ type: 'integer', minimum: 0 })
  inputQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  scrapQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  reportedQuantity!: number;
  @ApiProperty(dateTime)
  completedAt!: string;
}

export class DashboardOutputItemDto implements DashboardOutputItem {
  @ApiProperty()
  key!: string;
  @ApiProperty()
  label!: string;
  @ApiProperty()
  productCode!: string;
  @ApiProperty()
  productName!: string;
  @ApiProperty()
  unit!: string;
  @ApiProperty({ type: 'integer', minimum: 0, nullable: true })
  plannedQuantity!: number | null;
  @ApiProperty({ type: 'integer', minimum: 0 })
  outputQuantity!: number;
}

export class DashboardAbnormalityItemDto implements DashboardAbnormalityItem {
  @ApiProperty()
  key!: string;
  @ApiProperty()
  label!: string;
  @ApiProperty({ type: 'integer', minimum: 0 })
  count!: number;
}

export class DashboardAbnormalityDetailDto implements DashboardAbnormalityDetail {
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
  @ApiProperty()
  description!: string;
  @ApiProperty(nullableString)
  stepName!: string | null;
  @ApiProperty(dateTime)
  createdAt!: string;
}

export class DashboardOptionPageDto extends PageDto {
  @ApiProperty({ type: [DashboardOptionDto] })
  items!: DashboardOptionDto[];
}

export class DashboardScheduleRowDto
  extends DashboardScheduleItemDto
  implements DashboardScheduleRow
{
  @ApiProperty({
    type: 'integer',
    nullable: true,
    description: '按任务累计的已确认产出，未建任务、未关联产品或已取消时为空',
  })
  outputQuantity!: number | null;
}

export class DashboardScheduleItemPageDto extends PageDto {
  @ApiProperty({ type: [DashboardScheduleRowDto] })
  items!: DashboardScheduleRowDto[];
}

export class DashboardCardPageDto extends PageDto {
  @ApiProperty({ type: [DashboardCardDto] })
  items!: DashboardCardDto[];
}

export class DashboardStepReportPageDto extends PageDto {
  @ApiProperty({ type: [DashboardStepReportDto] })
  items!: DashboardStepReportDto[];
}

export class DashboardStepAbnormalityDto
  extends PickType(DashboardAbnormalityDetailDto, [
    'id',
    'cardId',
    'cardNo',
    'description',
    'createdAt',
  ])
  implements DashboardStepAbnormality {}
export class DashboardStepAbnormalityPageDto extends PageDto {
  @ApiProperty({ type: [DashboardStepAbnormalityDto] })
  items!: DashboardStepAbnormalityDto[];
}

export class DashboardOutputItemPageDto extends PageDto {
  @ApiProperty({ type: [DashboardOutputItemDto] })
  items!: DashboardOutputItemDto[];
}

export class DashboardAbnormalityItemPageDto extends PageDto {
  @ApiProperty({ type: [DashboardAbnormalityItemDto] })
  items!: DashboardAbnormalityItemDto[];
  @ApiProperty({ type: 'integer', minimum: 0 })
  abnormalityCount!: number;
}

export class DashboardAbnormalityDetailPageDto extends PageDto {
  @ApiProperty({ type: [DashboardAbnormalityDetailDto] })
  items!: DashboardAbnormalityDetailDto[];
}
