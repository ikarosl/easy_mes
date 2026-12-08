import { ApiTrackingWrite, commandContext, pagination } from './tracking-command.js';
import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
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
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../../../common/http/request-context.middleware.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../../../identity/public.js';
import { TrackingService } from '../../application/tracking.service.js';
import {
  CreateProductionTrackingCardDto,
  CreateProductionTrackingCardsDto,
  ScanProductionTrackingCardDto,
  TrackingCardDetailDto,
  TrackingCardListQueryDto,
  TrackingCardPageDto,
  TrackingCardParamDto,
  TrackingCardsCreatedDto,
  TrackingReportPageDto,
  TrackingReportQueryDto,
  TrackingScanResultDto,
  TrackingTaskOptionsQueryDto,
  TrackingTaskPageDto,
  TrackingTaskParamDto,
  TrackingWorkbenchDto,
  TrackingWorkbenchQueryDto,
  VoidProductionTrackingCardDto,
} from './tracking.dto.js';

const trackingViewPermissions = [trackingPermissions.view, workbenchPermissions.view];

@ApiTags('production-tracking')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('production')
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  @Get('tracking-cards')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'listProductionTrackingCards', summary: '查询追踪卡' })
  @ApiOkResponse({ type: TrackingCardPageDto })
  listCards(@Query() query: TrackingCardListQueryDto): Promise<TrackingCardPageDto> {
    return this.tracking.listCards({ ...query, ...pagination(query) });
  }

  @Get('tracking-cards/:cardId')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'getProductionTrackingCard', summary: '查看追踪卡及到站历史' })
  @ApiOkResponse({ type: TrackingCardDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getCard(@Param() { cardId }: TrackingCardParamDto): Promise<TrackingCardDetailDto> {
    return this.tracking.getCard(cardId);
  }

  @Get('tracking-workbench/task-options')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'listProductionTrackingTaskOptions', summary: '查询追踪任务选项' })
  @ApiOkResponse({ type: TrackingTaskPageDto })
  listTaskOptions(@Query() query: TrackingTaskOptionsQueryDto): Promise<TrackingTaskPageDto> {
    return this.tracking.listTaskOptions({
      ...pagination(query),
      keyword: query.keyword,
      scope: query.scope ?? 'all',
    });
  }

  @Get('tasks/:taskId/tracking-workbench')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'getProductionTrackingWorkbench', summary: '查看任务及工序进度' })
  @ApiOkResponse({ type: TrackingWorkbenchDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getWorkbench(
    @Param() { taskId }: TrackingTaskParamDto,
    @Query() { includeSummary }: TrackingWorkbenchQueryDto,
  ): Promise<TrackingWorkbenchDto> {
    return this.tracking.getWorkbench(taskId, includeSummary);
  }

  @Get('tracking-reports')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'listProductionTrackingReports', summary: '查询已完成的工序报工' })
  @ApiOkResponse({ type: TrackingReportPageDto })
  listReports(@Query() query: TrackingReportQueryDto): Promise<TrackingReportPageDto> {
    return this.tracking.listReports({ ...query, ...pagination(query) });
  }

  @Post('tasks/:taskId/tracking-cards')
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'createProductionTrackingCard', summary: '现场建卡并登记首站' })
  @ApiCreatedResponse({ type: TrackingCardDetailDto })
  @ApiTrackingWrite()
  createCard(
    @Param() { taskId }: TrackingTaskParamDto,
    @Body() input: CreateProductionTrackingCardDto,
    @CurrentActor() actor: IdentityPrincipal,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardDetailDto> {
    if (!permissionMatches(actor.permissions, trackingPermissions.manage))
      throw new ForbiddenException();
    return this.tracking.createCard(taskId, input, commandContext(actor.userId, request));
  }

  @Post('tasks/:taskId/tracking-cards/bulk')
  @RequirePermission(trackingPermissions.manage)
  @ApiOperation({ operationId: 'createProductionTrackingCards', summary: '批量预制追踪卡' })
  @ApiCreatedResponse({ type: TrackingCardsCreatedDto })
  @ApiTrackingWrite()
  createCards(
    @Param() { taskId }: TrackingTaskParamDto,
    @Body() input: CreateProductionTrackingCardsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardsCreatedDto> {
    return this.tracking.createCards(taskId, input, commandContext(actorId, request));
  }

  @Post('tracking-cards/scan')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'scanProductionTrackingCard', summary: '扫码到站并交接前站报工' })
  @ApiOkResponse({ type: TrackingScanResultDto })
  @ApiTrackingWrite()
  scanCard(
    @Body() input: ScanProductionTrackingCardDto,
    @CurrentActor() actor: IdentityPrincipal,
    @Req() request: ApiRequest,
  ): Promise<TrackingScanResultDto> {
    return this.tracking.scanCard(
      input,
      commandContext(actor.userId, request),
      permissionMatches(actor.permissions, trackingPermissions.manage),
    );
  }

  @Post('tracking-cards/:cardId/actions/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(trackingPermissions.manage)
  @ApiOperation({ operationId: 'voidProductionTrackingCard', summary: '作废误建卡并解除正常绑定' })
  @ApiOkResponse({ type: TrackingCardDetailDto })
  @ApiTrackingWrite()
  voidCard(
    @Param() { cardId }: TrackingCardParamDto,
    @Body() input: VoidProductionTrackingCardDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardDetailDto> {
    return this.tracking.voidCard(cardId, input, commandContext(actorId, request));
  }
}
