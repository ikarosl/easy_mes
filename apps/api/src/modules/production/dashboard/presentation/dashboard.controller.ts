import { taskVisibility } from '../../tasks/domain/task-access.js';
import { RequireVisibleTask } from '../../tasks/presentation/http/visible-task.guard.js';
import { dashboardMaxDays, taskPermissions, trackingPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import { WorkOrderIdParamDto } from '../../presentation/http/work-order.dto.js';
import { DashboardQueries } from '../application/dashboard-queries.js';
import {
  DashboardOptionsParamDto,
  DashboardOptionsQueryDto,
  DashboardRangeDto,
  DashboardScheduleQueryDto,
  DashboardOutputQueryDto,
  DashboardCardQueryDto,
  DashboardStepDetailsQueryDto,
  DashboardAbnormalityQueryDto,
  DashboardDetailQueryDto,
} from './dashboard-query.dto.js';
import {
  DashboardOptionPageDto,
  DashboardScheduleItemPageDto,
  DashboardOutputItemPageDto,
  DashboardFlowDto,
  DashboardCardPageDto,
  DashboardStepReportPageDto,
  DashboardStepAbnormalityPageDto,
  DashboardAbnormalityItemPageDto,
  DashboardAbnormalityDetailPageDto,
} from './dashboard-result.dto.js';

function requireTracking(actor: IdentityPrincipal) {
  if (!permissionMatches(actor.permissions, trackingPermissions.view))
    throw new BusinessRuleError(
      'forbidden',
      'FORBIDDEN',
      '查看工序流转和随盘异常需要「查看追踪卡和报工」权限。',
    );
}
function checkRange({ startDate, endDate }: DashboardRangeDto) {
  if (
    startDate > endDate ||
    Date.parse(endDate) - Date.parse(startDate) >= dashboardMaxDays * 86400000
  )
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `开始日期不能晚于结束日期，一次最多查 ${dashboardMaxDays} 天。`,
    );
}

@ApiTags('production-dashboard')
@ApiBearerAuth()
@RequirePermission(taskPermissions.view)
@Controller('production/dashboard')
@RequireVisibleTask()
export class DashboardController {
  constructor(private readonly dashboard: DashboardQueries) {}
  @Get('options/:kind')
  @ApiOperation({ operationId: 'getDashboardOptions', summary: '搜索看板工单、任务和产品' })
  @ApiOkResponse({ type: DashboardOptionPageDto })
  options(
    @Param() { kind }: DashboardOptionsParamDto,
    @Query() query: DashboardOptionsQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    return this.dashboard.options(kind, { ...query, visibility: taskVisibility(actor) });
  }

  @Get('schedule')
  @ApiOperation({ operationId: 'getDashboardSchedule', summary: '查询工单和任务排期' })
  @ApiOkResponse({ type: DashboardScheduleItemPageDto })
  schedule(@Query() query: DashboardScheduleQueryDto, @CurrentActor() actor: IdentityPrincipal) {
    checkRange(query);
    return this.dashboard.schedule({ ...query, visibility: taskVisibility(actor) });
  }

  @Get('output')
  @ApiOperation({ operationId: 'getDashboardOutput', summary: '按任务或确认日期对比产出' })
  @ApiOkResponse({ type: DashboardOutputItemPageDto })
  output(@Query() query: DashboardOutputQueryDto, @CurrentActor() actor: IdentityPrincipal) {
    checkRange(query);
    return this.dashboard.output({ ...query, visibility: taskVisibility(actor) });
  }

  @Get('tasks/:id/flow')
  @ApiOperation({
    operationId: 'getDashboardFlow',
    summary: '查看任务当前在制及所选日期的工序报工量和随盘异常',
  })
  @ApiOkResponse({ type: DashboardFlowDto })
  flow(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: DashboardRangeDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);
    checkRange(query);
    return this.dashboard.flow(id, query);
  }

  @Get('tasks/:id/cards')
  @ApiOperation({ operationId: 'getDashboardCards', summary: '查询当前在制的追踪卡' })
  @ApiOkResponse({ type: DashboardCardPageDto })
  cards(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: DashboardCardQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);

    return this.dashboard.cards(id, query);
  }

  @Get('tasks/:id/step-reports')
  @ApiOperation({
    operationId: 'getDashboardStepReports',
    summary: '按任务工序查询已完成的追踪卡报工和辅助报工',
  })
  @ApiOkResponse({ type: DashboardStepReportPageDto })
  stepReports(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: DashboardStepDetailsQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);
    checkRange(query);
    return this.dashboard.stepReports(id, query);
  }

  @Get('tasks/:id/step-abnormalities')
  @ApiOperation({
    operationId: 'getDashboardStepAbnormalities',
    summary: '按任务工序查询有效随盘异常',
  })
  @ApiOkResponse({ type: DashboardStepAbnormalityPageDto })
  stepAbnormalities(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: DashboardStepDetailsQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);
    checkRange(query);
    return this.dashboard.stepAbnormalities(id, query);
  }

  @Get('abnormalities')
  @ApiOperation({
    operationId: 'getDashboardAbnormalities',
    summary: '按标签或发现工序查看随盘异常排行',
  })
  @ApiOkResponse({ type: DashboardAbnormalityItemPageDto })
  abnormalities(
    @Query() query: DashboardAbnormalityQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);
    checkRange(query);
    return this.dashboard.abnormalities({ ...query, visibility: taskVisibility(actor) });
  }

  @Get('abnormality-details')
  @ApiOperation({ operationId: 'getDashboardAbnormalityDetails', summary: '核对随盘异常明细' })
  @ApiOkResponse({ type: DashboardAbnormalityDetailPageDto })
  abnormalityDetails(
    @Query() query: DashboardDetailQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    requireTracking(actor);
    checkRange(query);
    return this.dashboard.abnormalityDetails({ ...query, visibility: taskVisibility(actor) });
  }
}
