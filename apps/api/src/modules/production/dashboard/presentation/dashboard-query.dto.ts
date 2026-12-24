import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import {
  dashboardOptionKinds,
  dashboardOutputGroups,
  dashboardAbnormalityGroups,
  taskStatuses,
  type TaskStatus,
  workOrderMaxLength,
} from '@mes/contracts/production';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ValidateIf, ValidateBy, IsIn, IsString, IsBoolean } from 'class-validator';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { toQueryBoolean } from '../../../../presentation/http/query-transform.js';
import { isWorkOrderDate } from '../../domain/work-order.js';
import {
  databaseId,
  WorkOrderPageQueryDto,
  trimString,
} from '../../presentation/http/work-order.dto.js';
import { ProductionTaskListQueryDto } from '../../tasks/presentation/http/production-task.dto.js';
import type { OptionKind } from '../application/dashboard-queries.js';

export class DashboardOptionsParamDto {
  @ApiProperty({ enum: [...dashboardOptionKinds] })
  @IsIn(dashboardOptionKinds)
  kind!: OptionKind;
}
class DashboardFilterDto extends PickType(ProductionTaskListQueryDto, [
  'page',
  'pageSize',
  'workOrderId',
  'productId',
  'taskNo',
  'workOrderNo',
  'productModel',
]) {
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  taskId?: string;
  @ApiPropertyOptional({
    maxLength: workOrderMaxLength.keyword,
    description: '按产品编码或名称包含匹配。按日统计产出时查登记时的产品。',
  })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  productKeyword?: string;
  @ApiPropertyOptional({ enum: [...taskStatuses] })
  @ValidateIf((_o, value) => value !== undefined)
  @IsIn(taskStatuses)
  status?: TaskStatus;
}
export class DashboardOptionsQueryDto extends DashboardFilterDto {
  @ApiPropertyOptional({
    maxLength: workOrderMaxLength.keyword,
    description: '工单候选只查工单号，任务候选只查任务号，产品候选只查产品编码或名称。',
  })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(workOrderMaxLength.keyword)
  search?: string;
  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(toQueryBoolean)
  @IsBoolean()
  onlyInProgress?: boolean;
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
export class DashboardCardQueryDto extends WorkOrderPageQueryDto {
  @ApiPropertyOptional(databaseId)
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  stepId?: string;
}
export class DashboardVisitQueryDto extends IntersectionType(
  DashboardCardQueryDto,
  DashboardRangeDto,
) {}
