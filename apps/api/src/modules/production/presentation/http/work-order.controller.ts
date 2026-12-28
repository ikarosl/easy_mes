import { workOrderPermissions } from '@mes/contracts/production';
import {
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
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { ProductionHistoryService } from '../../application/production-history.service.js';
import { WorkOrderService } from '../../application/work-order.service.js';
import { workOrderErrorCodes } from '../../domain/work-order.js';
import { ProductionHistoryPageDto } from './production-history.dto.js';
import {
  CreateWorkOrderDto,
  SavedWorkOrderDto,
  UpdateWorkOrderDto,
  WorkOrderCloseDto,
  WorkOrderDetailDto,
  ProductionNumberSuggestionDto,
  WorkOrderIdParamDto,
  WorkOrderListQueryDto,
  WorkOrderOutputPageDto,
  WorkOrderOwnerOptionPageDto,
  WorkOrderOwnerOptionsQueryDto,
  WorkOrderPageDto,
  WorkOrderPageQueryDto,
  WorkOrderProductOptionPageDto,
  WorkOrderProductOptionsQueryDto,
  WorkOrderReasonDto,
  WorkOrderVersionDto,
} from './work-order.dto.js';

const changeConflict = `${workOrderErrorCodes.concurrentModification} 或 ${workOrderErrorCodes.invalidState}`;

@ApiTags('work-orders')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('production/work-orders')
export class WorkOrderController {
  constructor(
    private readonly service: WorkOrderService,
    private readonly history: ProductionHistoryService,
  ) {}

  @Get()
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'listWorkOrders', summary: '查询工单列表' })
  @ApiOkResponse({ type: WorkOrderPageDto })
  list(@Query() query: WorkOrderListQueryDto): Promise<WorkOrderPageDto> {
    return this.service.list(query);
  }

  @Get('number-suggestion')
  @RequirePermission(workOrderPermissions.create)
  @ApiOperation({ operationId: 'suggestWorkOrderNumber', summary: '获取建议工单号，不占号' })
  @ApiOkResponse({ type: ProductionNumberSuggestionDto })
  async suggestNumber(): Promise<ProductionNumberSuggestionDto> {
    return { number: await this.service.suggestNumber() };
  }

  @Get('owner-options')
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'listWorkOrderOwnerOptions', summary: '查询工单负责人选项' })
  @ApiOkResponse({ type: WorkOrderOwnerOptionPageDto })
  listOwnerOptions(
    @Query() query: WorkOrderOwnerOptionsQueryDto,
  ): Promise<WorkOrderOwnerOptionPageDto> {
    return this.service.listOwnerOptions(query);
  }

  @Get('product-options')
  @RequirePermission([
    workOrderPermissions.view,
    workOrderPermissions.create,
    workOrderPermissions.update,
  ])
  @ApiOperation({ operationId: 'listWorkOrderProductOptions', summary: '查询工单产品选项' })
  @ApiOkResponse({ type: WorkOrderProductOptionPageDto })
  listProductOptions(
    @Query() query: WorkOrderProductOptionsQueryDto,
  ): Promise<WorkOrderProductOptionPageDto> {
    return this.service.listProductOptions(query);
  }

  @Get(':id')
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'getWorkOrder', summary: '查看工单详情' })
  @ApiOkResponse({ type: WorkOrderDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  get(@Param() { id }: WorkOrderIdParamDto): Promise<WorkOrderDetailDto> {
    return this.service.get(id);
  }

  @Get(':id/history')
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'listWorkOrderHistory', summary: '查询工单的操作历史' })
  @ApiOkResponse({ type: ProductionHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  listHistory(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<ProductionHistoryPageDto> {
    return this.history.list('work-order', id, query);
  }

  @Get(':id/outputs')
  @RequirePermission(workOrderPermissions.view)
  @ApiOperation({ operationId: 'listWorkOrderOutputs', summary: '查询工单的产出明细' })
  @ApiOkResponse({ type: WorkOrderOutputPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  listOutputs(
    @Param() { id }: WorkOrderIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<WorkOrderOutputPageDto> {
    return this.service.listOutputs(id, query);
  }

  @Post()
  @RequirePermission(workOrderPermissions.create)
  @ApiOperation({
    operationId: 'createWorkOrder',
    summary: '创建工单草稿',
    description: '省略工单类型时按批量生产保存。',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      '相同账号使用同一标识重试相同的建单内容时，返回首次保存的工单 ID、工单号和版本。至少保留 12 小时。',
    schema: { type: 'string', minLength: 1, maxLength: 150 },
  })
  @ApiCreatedResponse({ type: SavedWorkOrderDto })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'NUMBER_ALREADY_USED 或 IDEMPOTENCY_CONFLICT',
  })
  @ApiServiceUnavailableResponse({
    type: ApiErrorDto,
    description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateWorkOrderDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedWorkOrderDto> {
    const keys = request.headersDistinct['idempotency-key'];
    return this.service.create(body, {
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
      actorId,
      requestId: request.requestId ?? randomUUID(),
    });
  }

  @Patch(':id')
  @RequirePermission(workOrderPermissions.update)
  @ApiOperation({ operationId: 'updateWorkOrder', summary: '编辑工单草稿' })
  @ApiOkResponse({ type: SavedWorkOrderDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: changeConflict })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: UpdateWorkOrderDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedWorkOrderDto> {
    return this.service.update(id, body, actorId);
  }

  @Post(':id/actions/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workOrderPermissions.transition)
  @ApiOperation({ operationId: 'releaseWorkOrder', summary: '下达工单' })
  @ApiOkResponse({ type: SavedWorkOrderDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: changeConflict })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  release(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version }: WorkOrderVersionDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedWorkOrderDto> {
    return this.service.transition(id, version, { type: 'release' }, actorId);
  }

  @Post(':id/actions/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workOrderPermissions.transition)
  @ApiOperation({ operationId: 'cancelWorkOrder', summary: '取消工单草稿' })
  @ApiOkResponse({ type: SavedWorkOrderDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: changeConflict })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  cancel(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, reason }: WorkOrderReasonDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedWorkOrderDto> {
    return this.service.transition(id, version, { type: 'cancel', reason }, actorId);
  }

  @Post(':id/actions/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workOrderPermissions.transition)
  @ApiOperation({
    operationId: 'completeWorkOrder',
    summary: '确认工单完工',
    description: '已下达的工单须至少有一张未取消任务，且所有未取消任务均已结束。',
  })
  @ApiOkResponse({ type: SavedWorkOrderDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: `${changeConflict} 或 ${workOrderErrorCodes.completionNotAllowed}`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  complete(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version }: WorkOrderVersionDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedWorkOrderDto> {
    return this.service.transition(id, version, { type: 'complete' }, actorId);
  }

  @Post(':id/actions/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workOrderPermissions.transition)
  @ApiOperation({
    operationId: 'closeWorkOrder',
    summary: '未生产关闭或完工归档',
    description: '已下达的工单没有未取消任务时可以填写原因关闭。已完工的工单可以归档。',
  })
  @ApiOkResponse({ type: SavedWorkOrderDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: workOrderErrorCodes.notFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: `${changeConflict} 或 ${workOrderErrorCodes.closeNotAllowed}`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  close(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() { version, reason }: WorkOrderCloseDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedWorkOrderDto> {
    return this.service.transition(id, version, { type: 'close', reason: reason ?? null }, actorId);
  }
}
