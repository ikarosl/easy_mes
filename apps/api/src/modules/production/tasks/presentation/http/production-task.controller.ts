import { taskPermissions } from '@mes/contracts/production';
import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from '../../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../../common/idempotency/idempotency-key.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import { ProcessRouteOptionDto } from '../../../../product/public.js';
import { ProductionHistoryService } from '../../../application/production-history.service.js';
import { ProductionHistoryPageDto } from '../../../presentation/http/production-history.dto.js';
import {
  ProductionNumberSuggestionDto,
  WorkOrderIdParamDto,
  WorkOrderOutputPageDto,
  WorkOrderOwnerOptionPageDto,
  WorkOrderOwnerOptionsQueryDto,
  WorkOrderPageQueryDto,
  WorkOrderProductOptionPageDto,
  WorkOrderProductOptionsQueryDto,
  WorkOrderReasonDto,
  WorkOrderSearchQueryDto,
  WorkOrderVersionDto,
} from '../../../presentation/http/work-order.dto.js';

import { ProductionTaskService } from '../../application/production-task.service.js';
import { taskErrorCodes } from '../../domain/production-task.js';
import {
  CreateProductionTaskDto,
  ConfigureTaskStepsDto,
  SavedTaskStepsDto,
  SavedProductionTaskDto,
  FinishProductionTaskDto,
  CloseTaskWithMaterialsDto,
  ProductionTaskDetailDto,
  ProductionTaskListQueryDto,
  ProductionTaskOptionPageDto,
  TaskOutputQueryDto,
  ProductionTaskPageDto,
  ProductionTaskSearchQueryDto,
  ProductionTaskWorkOrderOptionPageDto,
  TaskRouteParamDto,
  ProductionTaskStepDto,
  UpdateProductionTaskDto,
} from './production-task.dto.js';

import type { IdentityPrincipal } from '../../../../identity/public.js';
import { taskVisibility } from '../../domain/task-access.js';
import { RequireVisibleTask } from './visible-task.guard.js';

const technicalPermissions = [taskPermissions.assign, taskPermissions.prepare];
const taskOptionsPermissions = [
  taskPermissions.view,
  taskPermissions.create,
  taskPermissions.update,
];

@ApiTags('production-tasks')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('production/tasks')
@RequireVisibleTask()
export class ProductionTaskController {
  constructor(
    private readonly tasks: ProductionTaskService,
    private readonly history: ProductionHistoryService,
  ) {}

  @Get()
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listProductionTasks', summary: '查询生产任务' })
  @ApiOkResponse({ type: ProductionTaskPageDto })
  list(
    @Query() query: ProductionTaskListQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<ProductionTaskPageDto> {
    return this.tasks.list({ ...query, visibility: taskVisibility(actor) });
  }

  @Get('options')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({
    operationId: 'listProductionTaskOptions',
    summary: '分页查询生产任务选项',
    description: '沿用任务列表的可见范围，按任务号、工单号、产品编码、名称或型号查找。',
  })
  @ApiOkResponse({ type: ProductionTaskOptionPageDto })
  listOptions(
    @Query() query: WorkOrderSearchQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<ProductionTaskOptionPageDto> {
    return this.tasks.listOptions(query, taskVisibility(actor));
  }

  @Get('number-suggestion')
  @RequirePermission(taskPermissions.create)
  @ApiOperation({ operationId: 'suggestProductionTaskNumber', summary: '获取建议任务号，不占号' })
  @ApiOkResponse({ type: ProductionNumberSuggestionDto })
  async suggestNumber(): Promise<ProductionNumberSuggestionDto> {
    return { number: await this.tasks.suggestNumber() };
  }

  @Get('owner-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({ operationId: 'listProductionTaskOwnerOptions', summary: '查询市场负责人选项' })
  @ApiOkResponse({ type: WorkOrderOwnerOptionPageDto })
  listOwnerOptions(
    @Query() query: WorkOrderOwnerOptionsQueryDto,
  ): Promise<WorkOrderOwnerOptionPageDto> {
    return this.tasks.listOwnerOptions(query);
  }

  @Get('technical-owner-options')
  @RequirePermission(taskPermissions.assign)
  @ApiOperation({
    operationId: 'listTechnicalOwnerOptions',
    summary: '查询可以接收任务的技术负责人',
  })
  @ApiOkResponse({ type: WorkOrderOwnerOptionPageDto })
  listTechnicalOwners(@Query() query: WorkOrderOwnerOptionsQueryDto) {
    return this.tasks.listTechnicalOwners(query);
  }

  @Get('product-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({ operationId: 'listProductionTaskProductOptions', summary: '查询任务产品选项' })
  @ApiOkResponse({ type: WorkOrderProductOptionPageDto })
  listProductOptions(
    @Query() query: WorkOrderProductOptionsQueryDto,
  ): Promise<WorkOrderProductOptionPageDto> {
    return this.tasks.listProductOptions(query);
  }

  @Get('route-options/:routeId/steps')
  @RequirePermission(technicalPermissions)
  @ApiOperation({
    operationId: 'previewProductionTaskSteps',
    summary: '按路线顺序预览技术准备可选的全部工序',
  })
  @ApiOkResponse({ type: [ProductionTaskStepDto] })
  previewSteps(@Param() { routeId }: TaskRouteParamDto): Promise<ProductionTaskStepDto[]> {
    return this.tasks.previewSteps(routeId);
  }

  @Get('route-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({
    operationId: 'listProductionTaskRouteOptions',
    summary: '查询全部启用的工艺路线选项',
  })
  @ApiOkResponse({ type: [ProcessRouteOptionDto] })
  listRouteOptions(): Promise<ProcessRouteOptionDto[]> {
    return this.tasks.listRouteOptions();
  }

  @Get('work-order-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({
    operationId: 'listProductionTaskWorkOrderOptions',
    summary: '查询可关联的开放工单',
  })
  @ApiOkResponse({ type: ProductionTaskWorkOrderOptionPageDto })
  listWorkOrderOptions(
    @Query() query: ProductionTaskSearchQueryDto,
  ): Promise<ProductionTaskWorkOrderOptionPageDto> {
    return this.tasks.listWorkOrderOptions(query);
  }

  @Get(':id')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'getProductionTask', summary: '查看生产任务详情' })
  @ApiOkResponse({ type: ProductionTaskDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound })
  get(@Param() { id }: WorkOrderIdParamDto): Promise<ProductionTaskDetailDto> {
    return this.tasks.get(id);
  }

  @Get(':id/history')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listProductionTaskHistory', summary: '查询任务的操作历史' })
  @ApiOkResponse({ type: ProductionHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound })
  listHistory(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<ProductionHistoryPageDto> {
    return this.history.list('task', id, query);
  }

  @Get(':id/outputs')
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listProductionTaskOutputs', summary: '查询任务的产出明细' })
  @ApiOkResponse({ type: WorkOrderOutputPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound })
  listOutputs(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: TaskOutputQueryDto,
  ): Promise<WorkOrderOutputPageDto> {
    return this.tasks.listOutputs(id, query);
  }

  @Post()
  @RequirePermission(taskPermissions.create)
  @ApiOperation({
    operationId: 'createProductionTask',
    summary: '创建生产任务草稿',
    description: '填写市场资料，等待技术部主管分派。',
  })
  @ApiCreatedResponse({ type: SavedProductionTaskDto })
  @ApiIdempotentTaskRequest()
  create(
    @Body() body: CreateProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.create(body, taskCommandContext(actorId, request));
  }

  @Patch(':id')
  @RequirePermission([...technicalPermissions, taskPermissions.create, taskPermissions.update])
  @ApiOperation({
    operationId: 'updateProductionTask',
    summary: '编辑生产任务',
    description:
      '按权限编辑市场资料、分派技术负责人、补齐产品与路线或调整工单归属。分派或重新分派时只提交版本和技术负责人。技术准备选定路线或调整工序时，同时提交随卡工序和全部工序的顺序。下达前可按路线步骤提交任务工序 SOP 的变动，需有关联和移除文件权限。',
  })
  @ApiOkResponse({ type: SavedProductionTaskDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound })
  @ApiIdempotentTaskRequest()
  update(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: UpdateProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.update(id, body, taskCommandContext(actorId, request));
  }

  @Post(':id/actions/configure-steps')
  @RequirePermission(technicalPermissions)
  @ApiOperation({
    operationId: 'configureProductionTaskSteps',
    summary: '调整随卡工序和任务工序顺序',
  })
  @ApiProductionTaskAction(SavedTaskStepsDto)
  configureSteps(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, routeStepIds, orderedRouteStepIds }: ConfigureTaskStepsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedTaskStepsDto> {
    return this.tasks.configureSteps(
      id,
      version,
      { type: 'configure-steps', routeStepIds, orderedRouteStepIds },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/release')
  @RequirePermission(technicalPermissions)
  @ApiOperation({ operationId: 'releaseProductionTask', summary: '下达生产任务' })
  @ApiProductionTaskAction()
  release(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version }: WorkOrderVersionDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'release' },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/start')
  @RequirePermission(taskPermissions.transition)
  @ApiOperation({ operationId: 'startProductionTask', summary: '开工生产任务' })
  @ApiProductionTaskAction()
  start(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version }: WorkOrderVersionDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'start' },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/finish')
  @RequirePermission(taskPermissions.transition)
  @ApiOperation({ operationId: 'finishProductionTask', summary: '结束生产任务' })
  @ApiProductionTaskAction()
  finish(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, mode, reason, reviewedDemands }: FinishProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'finish', mode, reason, reviewedDemands },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/cancel')
  @RequirePermission([taskPermissions.create, taskPermissions.transition])
  @ApiOperation({ operationId: 'cancelProductionTask', summary: '取消生产任务' })
  @ApiProductionTaskAction()
  cancel(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, reason, reviewedDemands }: CloseTaskWithMaterialsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'cancel', reason, reviewedDemands },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/reopen')
  @RequirePermission(taskPermissions.transition)
  @ApiOperation({ operationId: 'reopenProductionTask', summary: '重新打开生产任务' })
  @ApiProductionTaskAction()
  reopen(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, reason }: WorkOrderReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductionTaskDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'reopen', reason },
      taskCommandContext(actorId, request),
    );
  }
}

function ApiIdempotentTaskRequest(): MethodDecorator {
  const description =
    '账号仍有权限时，使用相同标识和请求内容重试可取回该账号首次成功的结果。至少保留 12 小时。';
  return applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description,
      schema: { type: 'string', minLength: 1, maxLength: 150 },
    }),
    ApiConflictResponse({ type: ApiErrorDto }),
    ApiPayloadTooLargeResponse({ type: ApiErrorDto }),
    ApiServiceUnavailableResponse({
      type: ApiErrorDto,
      description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
    }),
  );
}

function ApiProductionTaskAction(
  type: typeof SavedProductionTaskDto | typeof SavedTaskStepsDto = SavedProductionTaskDto,
): MethodDecorator {
  return applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiOkResponse({ type }),
    ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound }),
    ApiIdempotentTaskRequest(),
  );
}

function taskCommandContext(actorId: string, request: ApiRequest) {
  const keys = request.headersDistinct['idempotency-key'];
  return {
    actorId,
    permissions: request.principal?.permissions ?? [],
    requestId: request.requestId ?? randomUUID(),
    key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
  };
}
