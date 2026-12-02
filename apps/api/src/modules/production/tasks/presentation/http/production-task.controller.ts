import { taskPermissions, workOrderPermissions } from '@mes/contracts/production';
import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  type StreamableFile,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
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
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import { attachmentBinaryContent, streamAttachment } from '../../../../attachment/public.js';
import { ProcessRouteOptionDto } from '../../../../product/public.js';
import { ProductionHistoryService } from '../../../application/production-history.service.js';
import { ProductionHistoryPageDto } from '../../../presentation/http/production-history.dto.js';
import {
  WorkOrderIdParamDto,
  WorkOrderOutputPageDto,
  WorkOrderOwnerOptionPageDto,
  WorkOrderOwnerOptionsQueryDto,
  WorkOrderPageQueryDto,
  WorkOrderProductOptionPageDto,
  WorkOrderProductOptionsQueryDto,
  WorkOrderReasonDto,
  WorkOrderVersionDto,
} from '../../../presentation/http/work-order.dto.js';
import type { TaskCommandContext } from '../../application/production-task.repository.js';
import { ProductionTaskService } from '../../application/production-task.service.js';
import { taskErrorCodes } from '../../domain/production-task.js';
import {
  AssignProductionTaskWorkOrderDto,
  CorrectProductionTaskProductDto,
  CreateProductionTaskDto,
  FinishProductionTaskDto,
  ProductionTaskAssignmentCandidatePageDto,
  ProductionTaskAssignmentCandidatesQueryDto,
  ProductionTaskDetailDto,
  ProductionTaskListQueryDto,
  ProductionTaskPageDto,
  ProductionTaskSearchQueryDto,
  ProductionTaskStepParamDto,
  ProductionTaskWorkOrderOptionPageDto,
  ReleaseProductionTaskDto,
  UpdateProductionTaskDto,
} from './production-task.dto.js';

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
export class ProductionTaskController {
  constructor(
    private readonly tasks: ProductionTaskService,
    private readonly history: ProductionHistoryService,
  ) {}

  @Get()
  @RequirePermission(taskPermissions.view)
  @ApiOperation({ operationId: 'listProductionTasks', summary: '查询生产任务' })
  @ApiOkResponse({ type: ProductionTaskPageDto })
  list(@Query() query: ProductionTaskListQueryDto): Promise<ProductionTaskPageDto> {
    return this.tasks.list(query);
  }

  @Get('owner-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({ operationId: 'listProductionTaskOwnerOptions', summary: '查询任务负责人选项' })
  @ApiOkResponse({ type: WorkOrderOwnerOptionPageDto })
  listOwnerOptions(
    @Query() query: WorkOrderOwnerOptionsQueryDto,
  ): Promise<WorkOrderOwnerOptionPageDto> {
    return this.tasks.listOwnerOptions(query);
  }

  @Get('product-options')
  @RequirePermission(taskOptionsPermissions)
  @ApiOperation({ operationId: 'listProductionTaskProductOptions', summary: '查询任务成品选项' })
  @ApiOkResponse({ type: WorkOrderProductOptionPageDto })
  listProductOptions(
    @Query() query: WorkOrderProductOptionsQueryDto,
  ): Promise<WorkOrderProductOptionPageDto> {
    return this.tasks.listProductOptions(query);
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

  @Get('assignment-candidates')
  @RequirePermission([taskPermissions.view, workOrderPermissions.view])
  @ApiOperation({
    operationId: 'listProductionTaskAssignmentCandidates',
    summary: '查询可关联至指定工单的任务',
  })
  @ApiOkResponse({ type: ProductionTaskAssignmentCandidatePageDto })
  listAssignmentCandidates(
    @Query() query: ProductionTaskAssignmentCandidatesQueryDto,
  ): Promise<ProductionTaskAssignmentCandidatePageDto> {
    return this.tasks.listAssignmentCandidates(query);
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
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<WorkOrderOutputPageDto> {
    return this.tasks.listOutputs(id, query);
  }

  @Get(':id/steps/:stepId/sop')
  @RequirePermission(taskPermissions.view)
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'downloadProductionTaskStepSop', summary: '下载任务工序的 SOP' })
  @ApiOkResponse({ content: attachmentBinaryContent })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  async downloadStepSop(
    @Param() { id, stepId }: ProductionTaskStepParamDto,
  ): Promise<StreamableFile> {
    return streamAttachment(await this.tasks.readStepSop(id, stepId));
  }

  @Post()
  @RequirePermission(taskPermissions.create)
  @ApiOperation({ operationId: 'createProductionTask', summary: '创建生产任务草稿' })
  @ApiCreatedResponse({ type: ProductionTaskDetailDto })
  @ApiIdempotentTaskRequest()
  create(
    @Body() body: CreateProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.create(body, taskCommandContext(actorId, request));
  }

  @Patch(':id')
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'updateProductionTask', summary: '编辑生产任务' })
  @ApiOkResponse({ type: ProductionTaskDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: UpdateProductionTaskDto,
    @CurrentActorId() actorId: string,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.update(id, body, actorId);
  }

  @Post(':id/actions/release')
  @RequirePermission(taskPermissions.transition)
  @ApiOperation({ operationId: 'releaseProductionTask', summary: '下达生产任务' })
  @ApiProductionTaskAction()
  release(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, stepOverrides }: ReleaseProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'release', stepOverrides },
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
  ): Promise<ProductionTaskDetailDto> {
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
    @Body() { version, mode, reason }: FinishProductionTaskDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'finish', mode, reason },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/cancel')
  @RequirePermission(taskPermissions.transition)
  @ApiOperation({ operationId: 'cancelProductionTask', summary: '取消生产任务' })
  @ApiProductionTaskAction()
  cancel(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, reason }: WorkOrderReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'cancel', reason },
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
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'reopen', reason },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/assign-work-order')
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'assignProductionTaskWorkOrder', summary: '更改或解除所属工单' })
  @ApiProductionTaskAction()
  assignWorkOrder(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, workOrderId, reason }: AssignProductionTaskWorkOrderDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'assign-work-order', workOrderId, reason },
      taskCommandContext(actorId, request),
    );
  }

  @Post(':id/actions/correct-product')
  @RequirePermission(taskPermissions.update)
  @ApiOperation({ operationId: 'correctProductionTaskProduct', summary: '更正任务成品' })
  @ApiProductionTaskAction()
  correctProduct(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, productId, reason }: CorrectProductionTaskProductDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ProductionTaskDetailDto> {
    return this.tasks.runAction(
      id,
      version,
      { type: 'correct-product', productId, reason },
      taskCommandContext(actorId, request),
    );
  }
}

function ApiIdempotentTaskRequest(): MethodDecorator {
  return applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description: '同一账号使用相同标识和请求内容重试时，返回首次成功结果。至少保留 12 小时。',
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

function ApiProductionTaskAction(): MethodDecorator {
  return applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiOkResponse({ type: ProductionTaskDetailDto }),
    ApiNotFoundResponse({ type: ApiErrorDto, description: taskErrorCodes.notFound }),
    ApiIdempotentTaskRequest(),
  );
}

function taskCommandContext(actorId: string, request: ApiRequest): TaskCommandContext {
  const keys = request.headersDistinct['idempotency-key'];
  return {
    actorId,
    requestId: request.requestId ?? randomUUID(),
    key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
  };
}
