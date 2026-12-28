import { taskStatuses, type TaskStatus } from '@mes/contracts/production';
import { ApiProperty } from '@nestjs/swagger';
import {
  databaseId,
  dateTime,
  nullableDateTime,
  nullableId,
  nullableString,
  PageDto,
} from '../../presentation/http/work-order.dto.js';
import type {
  DashboardOption,
  DashboardScheduleItem,
  DashboardScheduleRow,
  DashboardStep,
  DashboardPeriodStep,
  DashboardFlow,
  DashboardPeriodFlow,
  DashboardCard,
  DashboardPeriodVisit,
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
  @ApiProperty(nullableDateTime)
  oldestArrival!: string | null;
  @ApiProperty({ type: 'integer', minimum: 0 })
  reportedQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  auxiliaryQuantity!: number;
}

export class DashboardPeriodStepDto implements DashboardPeriodStep {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: 'integer', minimum: 0 })
  order!: number;
  @ApiProperty({ description: '该工序是否随卡。' })
  required!: boolean;
  @ApiProperty({ type: 'integer', minimum: 0 })
  arrivedCardCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  completedCardCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  reportedQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  auxiliaryQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  abnormalityCount!: number;
}

export class DashboardFlowDto implements DashboardFlow {
  @ApiProperty({ type: DashboardScheduleItemDto })
  task!: DashboardScheduleItemDto;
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

export class DashboardPeriodFlowDto implements DashboardPeriodFlow {
  @ApiProperty({ type: DashboardScheduleItemDto })
  task!: DashboardScheduleItemDto;
  @ApiProperty(nullableString)
  routeCode!: string | null;
  @ApiProperty(dateTime)
  asOf!: string;
  @ApiProperty({ type: [DashboardPeriodStepDto] })
  steps!: DashboardPeriodStepDto[];
  @ApiProperty({ type: 'integer', minimum: 0 })
  outputQuantity!: number;
  @ApiProperty({ type: 'integer', minimum: 0 })
  abnormalityCount!: number;
}

export class DashboardCardDto implements DashboardCard {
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

export class DashboardPeriodVisitDto implements DashboardPeriodVisit {
  @ApiProperty(databaseId)
  id!: string;
  @ApiProperty(databaseId)
  cardId!: string;
  @ApiProperty()
  cardNo!: string;
  @ApiProperty()
  stepName!: string;
  @ApiProperty(dateTime)
  arrivedAt!: string;
  @ApiProperty(nullableDateTime)
  completedAt!: string | null;
  @ApiProperty()
  arrivedInPeriod!: boolean;
  @ApiProperty()
  completedInPeriod!: boolean;
  @ApiProperty({ type: 'integer', minimum: 0, nullable: true })
  reportedQuantity!: number | null;
  @ApiProperty()
  personnelName!: string;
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

export class DashboardPeriodVisitPageDto extends PageDto {
  @ApiProperty({ type: [DashboardPeriodVisitDto] })
  items!: DashboardPeriodVisitDto[];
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
