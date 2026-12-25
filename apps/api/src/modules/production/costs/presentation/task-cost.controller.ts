import { randomUUID } from 'node:crypto';
import {
  batchPricingPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
} from '@mes/contracts/inventory';
import { taskPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { Body, Controller, ForbiddenException, Get, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import {
  WorkOrderIdParamDto,
  WorkOrderPageQueryDto,
} from '../../presentation/http/work-order.dto.js';
import { RequireVisibleTask } from '../../tasks/presentation/http/visible-task.guard.js';
import { TaskCostService } from '../application/task-cost.service.js';
import {
  SaveTaskCostDto,
  TaskCostIdParamDto,
  TaskCostPageDto,
  TaskCostRecordDto,
  TaskMaterialSummaryDto,
} from './task-cost.dto.js';

function requireCostAccess(actor: IdentityPrincipal) {
  const required = [
    taskPermissions.view,
    productionIssuePermissions.view,
    productionReturnPermissions.view,
    batchPricingPermissions.view,
  ];
  if (!required.every((code) => permissionMatches(actor.permissions, code))) {
    throw new ForbiddenException(
      '用料与核算需要查看任务、生产领料单、生产退料单和批次单价的权限。',
    );
  }
}

@ApiTags('production-tasks')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto })
@Controller('production/tasks/:id')
@RequireVisibleTask()
export class TaskCostController {
  constructor(private readonly service: TaskCostService) {}

  @Get('material-demands/summary')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'getTaskMaterialSummary',
    summary: '查询本任务用料、领退料、试算单价和最新核算结果',
  })
  @ApiOkResponse({ type: TaskMaterialSummaryDto })
  summary(
    @Param() { id }: WorkOrderIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TaskMaterialSummaryDto> {
    requireCostAccess(actor);
    return this.service.summary(id);
  }

  @Post('costs')
  @RequirePermission(taskPermissions.saveCost)
  @ApiOperation({
    operationId: 'saveTaskCost',
    summary: '按已确认产出和领退料保存一版材料费核算结果',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 150 },
    description:
      '同一账号在 12 小时内以相同任务、核算依据和改选来源列表重试，返回首次保存的记录 ID。',
  })
  @ApiCreatedResponse({ type: WorkOrderIdParamDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  save(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() input: SaveTaskCostDto,
    @CurrentActor() actor: IdentityPrincipal,
    @Req() request: ApiRequest,
  ): Promise<WorkOrderIdParamDto> {
    requireCostAccess(actor);
    const keys = request.headersDistinct['idempotency-key'];
    return this.service.save(id, input, {
      actor,
      actorId: actor.userId,
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
      requestId: request.requestId ?? randomUUID(),
    });
  }

  @Get('costs')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listTaskCosts', summary: '按保存版本倒序查看本任务的核算历史' })
  @ApiOkResponse({ type: TaskCostPageDto })
  list(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TaskCostPageDto> {
    requireCostAccess(actor);
    return this.service.list(id, query);
  }

  @Get('costs/:costId')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'getTaskCost', summary: '查看保存时的产出、领退料和明细采用单价' })
  @ApiOkResponse({ type: TaskCostRecordDto })
  get(
    @Param() { id, costId }: TaskCostIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TaskCostRecordDto> {
    requireCostAccess(actor);
    return this.service.get(id, costId);
  }
}
