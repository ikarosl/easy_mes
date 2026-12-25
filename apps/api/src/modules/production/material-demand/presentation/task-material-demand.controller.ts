import { RequireVisibleTask } from '../../tasks/presentation/http/visible-task.guard.js';
import {
  batchPricingPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
} from '@mes/contracts/inventory';
import { taskPermissions, workOrderPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiOperation,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import {
  WorkOrderIdParamDto,
  WorkOrderPageQueryDto,
  WorkOrderSearchQueryDto,
} from '../../presentation/http/work-order.dto.js';
import type { TaskCommandContext } from '../../tasks/application/production-task.repository.js';
import { TaskMaterialDemandService } from '../application/task-material-demand.service.js';
import {
  AddTaskMaterialDemandsDto,
  CloseTaskMaterialDemandDto,
  ConfirmTaskInitialMaterialsDto,
  RetainedWorkOrderMaterialPageDto,
  TaskMaterialCloseResultDto,
  TaskMaterialDemandIdParamDto,
  TaskMaterialDemandPageDto,
  TaskMaterialDemandGroupDemandsQueryDto,
  TaskMaterialDemandGroupPageDto,
  TaskMaterialRequestIdParamDto,
  TaskMaterialPreviewDto,
  TaskMaterialRequestResultDto,
  TaskMaterialOptionPageDto,
  TaskMaterialSummaryDto,
} from './task-material-demand.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '同一账号使用相同标识、路径 ID 和请求内容重试时，至少 12 小时内返回首次成功结果。',
  schema: { type: 'string', minLength: 1, maxLength: 150 },
};

@ApiTags('production-tasks')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto })
@Controller('production/tasks/:id/material-demands')
@RequireVisibleTask()
export class TaskMaterialDemandController {
  constructor(private readonly service: TaskMaterialDemandService) {}

  @Get()
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listTaskMaterialDemands', summary: '查询任务的用料需求' })
  @ApiOkResponse({ type: TaskMaterialDemandPageDto })
  list(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TaskMaterialDemandPageDto> {
    return this.service.list(id, query);
  }

  @Get('summary')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'getTaskMaterialSummary',
    summary: '查询单个任务全部用料、领退料和试算单价',
  })
  @ApiOkResponse({ type: TaskMaterialSummaryDto })
  summary(
    @Param() { id }: WorkOrderIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TaskMaterialSummaryDto> {
    const required = [
      productionIssuePermissions.view,
      productionReturnPermissions.view,
      batchPricingPermissions.view,
    ];
    if (!required.every((code) => permissionMatches(actor.permissions, code))) {
      throw new ForbiddenException('用料与核算需要查看生产领料、生产退料和批次取价的权限。');
    }
    return this.service.summary(id);
  }

  @Get('initial-preview')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'previewTaskInitialMaterials',
    summary: '预览任务当前产品的物料清单，供确认初始需求和人工追加使用',
  })
  @ApiOkResponse({ type: TaskMaterialPreviewDto })
  preview(@Param() { id }: WorkOrderIdParamDto): Promise<TaskMaterialPreviewDto> {
    return this.service.preview(id);
  }

  @Get('material-options')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'listTaskMaterialOptions',
    summary: '查询任务可选的物料',
  })
  @ApiOkResponse({ type: TaskMaterialOptionPageDto })
  listMaterialOptions(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderSearchQueryDto,
  ): Promise<TaskMaterialOptionPageDto> {
    return this.service.listMaterialOptions(id, query);
  }

  @Post('actions/confirm-initial')
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'confirmTaskInitialMaterials', summary: '确认任务的初始需求' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: TaskMaterialRequestResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  confirmInitial(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() input: ConfirmTaskInitialMaterialsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TaskMaterialRequestResultDto> {
    return this.service.confirmInitial(id, input, taskMaterialContext(actorId, request));
  }

  @Post('actions/add-manual')
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'addTaskMaterialDemands', summary: '人工追加任务用料需求' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: TaskMaterialRequestResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  addManual(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() input: AddTaskMaterialDemandsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TaskMaterialRequestResultDto> {
    return this.service.addManual(id, input, taskMaterialContext(actorId, request));
  }

  @Post(':demandId/actions/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'closeTaskMaterialDemand', summary: '关闭一行任务用料的剩余需求' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: TaskMaterialCloseResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  close(
    @Param() { id, demandId }: TaskMaterialDemandIdParamDto,
    @Body() input: CloseTaskMaterialDemandDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TaskMaterialCloseResultDto> {
    return this.service.close(id, demandId, input, taskMaterialContext(actorId, request));
  }
}

@ApiTags('production-tasks')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto })
@Controller('production/tasks/:id/material-demand-groups')
@RequireVisibleTask()
export class TaskMaterialDemandGroupController {
  constructor(private readonly service: TaskMaterialDemandService) {}

  @Get()
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listTaskMaterialDemandGroups', summary: '查询任务的需求分组' })
  @ApiOkResponse({ type: TaskMaterialDemandGroupPageDto })
  listGroups(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TaskMaterialDemandGroupPageDto> {
    return this.service.listGroups(id, query);
  }

  @Get(':requestId/demands')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'listTaskMaterialDemandGroupDemands',
    summary: '查询需求分组的明细',
  })
  @ApiOkResponse({ type: TaskMaterialDemandPageDto })
  listGroupDemands(
    @Param() { id, requestId }: TaskMaterialRequestIdParamDto,
    @Query() query: TaskMaterialDemandGroupDemandsQueryDto,
  ): Promise<TaskMaterialDemandPageDto> {
    return this.service.listGroupDemands(id, requestId, query);
  }
}

@ApiTags('work-orders')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto })
@Controller('production/work-orders/:id/retained-material-demands')
export class RetainedWorkOrderMaterialController {
  constructor(private readonly service: TaskMaterialDemandService) {}

  @Get()
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({
    operationId: 'listWorkOrderRetainedMaterialDemands',
    summary: '查询留给原工单备料的需求',
  })
  @ApiOkResponse({ type: RetainedWorkOrderMaterialPageDto })
  list(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<RetainedWorkOrderMaterialPageDto> {
    return this.service.listRetainedForWorkOrder(id, query);
  }
}

function taskMaterialContext(actorId: string, request: ApiRequest): TaskCommandContext {
  const keys = request.headersDistinct['idempotency-key'];
  return {
    actorId,
    key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
    requestId: request.requestId ?? randomUUID(),
  };
}
