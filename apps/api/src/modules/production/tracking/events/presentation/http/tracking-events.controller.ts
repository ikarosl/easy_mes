import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
import {
  applyDecorators,
  Body,
  Controller,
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
import type { ApiRequest } from '../../../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../../../common/idempotency/idempotency-key.js';
import {
  CurrentActorId,
  RequirePermission,
} from '../../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../../presentation/http/api-error.dto.js';
import { WorkOrderPageQueryDto } from '../../../../presentation/http/work-order.dto.js';
import { ProductionHistoryPageDto } from '../../../../presentation/http/production-history.dto.js';
import { ProductionHistoryService } from '../../../../application/production-history.service.js';
import type { TrackingEventCommandContext } from '../../application/tracking-events.repository.js';
import { TrackingEventsService } from '../../application/tracking-events.service.js';
import {
  AdjustTrackingQuantityDto,
  CorrectTrackingScrapDto,
  CreateTrackingAbnormalityDto,
  SaveTrackingItemMarksDto,
  SaveTrackingItemMarksResultDto,
  TrackingAbnormalityPageDto,
  TrackingAbnormalityDto,
  TrackingCardEventResultDto,
  TrackingEventAbnormalityParamDto,
  TrackingEventCardParamDto,
  TrackingEventTaskParamDto,
  TrackingItemMarkAvailabilityInputDto,
  TrackingItemMarkAvailabilityResultDto,
  TrackingItemMarkHistoryPageDto,
  TrackingItemMarkIdParamDto,
  TrackingItemMarkPageDto,
  TrackingItemMarkQueryDto,
  TrackingLabelPageDto,
  TrackingLabelQueryDto,
  TrackingQuantityChangePageDto,
} from './tracking-events.dto.js';

const trackingReaders = [trackingPermissions.view, workbenchPermissions.view];

@ApiTags('production-tracking')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('production/tracking')
export class TrackingEventsController {
  constructor(
    private readonly events: TrackingEventsService,
    private readonly history: ProductionHistoryService,
  ) {}

  @Get('item-marks')
  @RequirePermission(trackingReaders)
  @ApiOperation({ operationId: 'listProductionTrackingItemMarks', summary: '查询实物码绑定' })
  @ApiOkResponse({ type: TrackingItemMarkPageDto })
  listItemMarks(@Query() query: TrackingItemMarkQueryDto): Promise<TrackingItemMarkPageDto> {
    return this.events.listItemMarks(query);
  }

  @Post('item-marks/availability')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'checkProductionTrackingItemMarkAvailability',
    summary: '检查实物码是否已占用',
    description: '只查询当前占用情况，绑定时重新核对。',
  })
  @ApiOkResponse({ type: TrackingItemMarkAvailabilityResultDto })
  itemMarkAvailability(
    @Body() { markCodes }: TrackingItemMarkAvailabilityInputDto,
  ): Promise<TrackingItemMarkAvailabilityResultDto> {
    return this.events.itemMarkAvailability(markCodes);
  }

  @Get('item-marks/:id/history')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingItemMarkHistory',
    summary: '查询实物码绑定、改号和解绑记录',
  })
  @ApiOkResponse({ type: TrackingItemMarkHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listItemMarkHistory(
    @Param() { id }: TrackingItemMarkIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TrackingItemMarkHistoryPageDto> {
    return this.events.listItemMarkHistory(id, query);
  }

  @Get('item-marks/:id/changes')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingItemMarkChanges',
    summary: '查看单件刻码变更记录',
  })
  @ApiOkResponse({ type: ProductionHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  itemMarkChanges(
    @Param() { id }: TrackingItemMarkIdParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<ProductionHistoryPageDto> {
    return this.history.list('tracking-item-mark', id, query);
  }

  @Post('tasks/:taskId/item-marks')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'saveProductionTrackingItemMarks',
    summary: '保存同一任务的实物码绑定、改号和解绑',
    description: '一次保存同任务多张卡的修改。接口核对任务 ID、卡和绑定版本及提交内容。',
  })
  @ApiOkResponse({ type: SaveTrackingItemMarksResultDto })
  @ApiIdempotentTrackingEvent()
  saveItemMarks(
    @Param() { taskId }: TrackingEventTaskParamDto,
    @Body() body: SaveTrackingItemMarksDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SaveTrackingItemMarksResultDto> {
    return this.events.saveItemMarks(taskId, body, eventCommandContext(actorId, request));
  }

  @Get('abnormality-labels')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingAbnormalityLabels',
    summary: '查询随盘异常标签',
  })
  @ApiOkResponse({ type: TrackingLabelPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listAbnormalityLabels(@Query() query: TrackingLabelQueryDto): Promise<TrackingLabelPageDto> {
    return this.events.listAbnormalityLabels(query);
  }

  @Get('cards/:cardId/abnormalities')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingAbnormalities',
    summary: '查询卡的随盘异常及处置记录',
  })
  @ApiOkResponse({ type: TrackingAbnormalityPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listAbnormalities(
    @Param() { cardId }: TrackingEventCardParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TrackingAbnormalityPageDto> {
    return this.events.listAbnormalities(cardId, query);
  }

  @Get('cards/:cardId/abnormalities/:abnormalityId')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'getProductionTrackingAbnormality',
    summary: '查看本卡的一笔随盘异常',
  })
  @ApiOkResponse({ type: TrackingAbnormalityDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getAbnormality(
    @Param() { cardId, abnormalityId }: TrackingEventAbnormalityParamDto,
  ): Promise<TrackingAbnormalityDto> {
    return this.events.getAbnormality(cardId, abnormalityId);
  }

  @Get('cards/:cardId/abnormalities/:abnormalityId/history')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingScrapHistory',
    summary: '查看原报废记录的历次更正',
  })
  @ApiOkResponse({ type: ProductionHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  scrapHistory(
    @Param() { cardId, abnormalityId }: TrackingEventAbnormalityParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<ProductionHistoryPageDto> {
    return this.history.list({ kind: 'tracking-scrap', cardId }, abnormalityId, query);
  }

  @Post('cards/:cardId/abnormalities')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'createProductionTrackingAbnormality',
    summary: '登记当次随盘异常和返修或报废结果',
    description: '接口核对卡 ID、卡版本和本次登记内容。',
  })
  @ApiOkResponse({ type: TrackingCardEventResultDto })
  @ApiIdempotentTrackingEvent()
  createAbnormality(
    @Param() { cardId }: TrackingEventCardParamDto,
    @Body() body: CreateTrackingAbnormalityDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardEventResultDto> {
    return this.events.createAbnormality(cardId, body, eventCommandContext(actorId, request));
  }

  @Post('cards/:cardId/abnormalities/:abnormalityId/actions/correct-scrap')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'correctProductionTrackingScrap',
    summary: '更正异常登记中的报废实物码',
    description: '接口核对卡 ID、异常登记 ID、卡版本、所选实物码和更正原因。',
  })
  @ApiOkResponse({ type: TrackingCardEventResultDto })
  @ApiIdempotentTrackingEvent()
  correctScrap(
    @Param() { cardId, abnormalityId }: TrackingEventAbnormalityParamDto,
    @Body() body: CorrectTrackingScrapDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardEventResultDto> {
    return this.events.correctScrap(
      cardId,
      abnormalityId,
      body,
      eventCommandContext(actorId, request),
    );
  }

  @Get('cards/:cardId/quantity-changes')
  @RequirePermission(trackingReaders)
  @ApiOperation({
    operationId: 'listProductionTrackingQuantityChanges',
    summary: '查询卡的报废和盘量更正记录',
  })
  @ApiOkResponse({ type: TrackingQuantityChangePageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listQuantityChanges(
    @Param() { cardId }: TrackingEventCardParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TrackingQuantityChangePageDto> {
    return this.events.listQuantityChanges(cardId, query);
  }

  @Post('cards/:cardId/actions/adjust-quantity')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(trackingPermissions.manage)
  @ApiOperation({
    operationId: 'adjustProductionTrackingQuantity',
    summary: '留痕更正当前盘量',
    description: '接口核对卡 ID、卡版本和本次更正内容。',
  })
  @ApiOkResponse({ type: TrackingCardEventResultDto })
  @ApiIdempotentTrackingEvent()
  adjustQuantity(
    @Param() { cardId }: TrackingEventCardParamDto,
    @Body() body: AdjustTrackingQuantityDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardEventResultDto> {
    return this.events.adjustQuantity(cardId, body, eventCommandContext(actorId, request));
  }
}

function ApiIdempotentTrackingEvent(): MethodDecorator {
  return applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description: '同一账号用原标识和内容重试时，返回首次成功结果。至少保留 12 小时。',
      schema: { type: 'string', minLength: 1, maxLength: 150 },
    }),
    ApiNotFoundResponse({ type: ApiErrorDto }),
    ApiConflictResponse({ type: ApiErrorDto }),
    ApiPayloadTooLargeResponse({ type: ApiErrorDto }),
    ApiServiceUnavailableResponse({
      type: ApiErrorDto,
      description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
    }),
  );
}

function eventCommandContext(actorId: string, request: ApiRequest): TrackingEventCommandContext {
  const keys = request.headersDistinct['idempotency-key'];
  return {
    actorId,
    requestId: request.requestId ?? randomUUID(),
    key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
  };
}
