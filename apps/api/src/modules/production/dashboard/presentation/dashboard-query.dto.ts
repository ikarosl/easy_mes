import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import {
  dashboardOptionKinds,
  dashboardOutputGroups,
  dashboardAbnormalityGroups,
  taskStatuses,
  type TaskStatus,
  workOrderMaxLength,
} from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ValidateIf, ValidateBy, IsIn, IsString } from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { isWorkOrderDate } from '../../domain/work-order.js';
import {
  databaseId,
  WorkOrderPageQueryDto,
  WorkOrderSearchQueryDto,
  trimString,
} from '../../presentation/http/work-order.dto.js';
import {
  dashboardCardStages,
  type DashboardCardStage,
  type OptionKind,
} from '../application/dashboard-queries.js';

export class DashboardOptionsParamDto {
  @ApiProperty({ enum: [...dashboardOptionKinds] })
  @IsIn(dashboardOptionKinds)
  kind!: OptionKind;
}
class DashboardFilterDto extends WorkOrderSearchQueryDto {
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  workOrderId?: string;
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId?: string;
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  productId?: string;
  @ApiPropertyOptional({ enum: [...taskStatuses] })
  @ValidateIf((_o, value) => value !== undefined)
  @IsIn(taskStatuses)
  status?: TaskStatus;
}
export class DashboardOptionsQueryDto extends DashboardFilterDto {
  @ApiPropertyOptional({ maxLength: workOrderMaxLength.keyword })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  search?: string;
}
export class DashboardRangeDto {
  @ApiProperty({ format: 'date' })
  @ValidateBy({ name: 'startDate', validator: { validate: isWorkOrderDate } })
  startDate!: string;
  @ApiProperty({ format: 'date' })
  @ValidateBy({ name: 'endDate', validator: { validate: isWorkOrderDate } })
  endDate!: string;
}
export class DashboardScheduleQueryDto extends IntersectionType(
  DashboardFilterDto,
  DashboardRangeDto,
) {}
export class DashboardOutputQueryDto extends DashboardScheduleQueryDto {
  @ApiProperty({ enum: [...dashboardOutputGroups] })
  @IsIn(dashboardOutputGroups)
  groupBy!: (typeof dashboardOutputGroups)[number];
}
export class DashboardAbnormalityQueryDto extends DashboardScheduleQueryDto {
  @ApiProperty({ enum: [...dashboardAbnormalityGroups] })
  @IsIn(dashboardAbnormalityGroups)
  groupBy!: (typeof dashboardAbnormalityGroups)[number];
}
export class DashboardDetailQueryDto extends DashboardAbnormalityQueryDto {
  @ApiProperty({ maxLength: 20 })
  @ValidateBy({
    name: 'groupKey',
    validator: { validate: (value: unknown) => value === 'unassigned' || isDatabaseId(value) },
  })
  groupKey!: string;
}
class DashboardStepQueryDto extends WorkOrderPageQueryDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId!: string;
}
export class DashboardCardQueryDto extends DashboardStepQueryDto {
  @ApiPropertyOptional({ enum: dashboardCardStages, enumName: 'DashboardCardStage' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsIn(dashboardCardStages)
  stage?: DashboardCardStage;
}
export class DashboardStepDetailsQueryDto extends IntersectionType(
  DashboardStepQueryDto,
  DashboardRangeDto,
) {}
