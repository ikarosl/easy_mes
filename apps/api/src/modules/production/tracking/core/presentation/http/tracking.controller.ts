import { requireTaskAccess } from '../../../../tasks/domain/task-access.js';
import { readTaskAccess } from '../../../../tasks/infrastructure/task-access.js';
import { ApiTrackingWrite, commandContext, pagination } from './tracking-command.js';
import {
  taskPermissions,
  trackingPermissions,
  workbenchPermissions,
} from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  type StreamableFile,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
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
import { attachmentBinaryContent, streamAttachment } from '../../../../../attachment/public.js';
import type { IdentityPrincipal } from '../../../../../identity/public.js';
import { WorkOrderPageQueryDto } from '../../../../presentation/http/work-order.dto.js';
import { TrackingService, workbenchSopMimeTypes } from '../../application/tracking.service.js';
import {
  AuxiliaryReportInputDto,
  AuxiliaryCorrectionPageDto,
  CorrectAuxiliaryReportDto,
  AuxiliaryStepOptionDto,
  TaskStepReportDto,
  AssignProductionTrackingOperatorDto,
  CompleteProductionTrackingVisitDto,
  CorrectProductionTrackingReportDto,
  CorrectTrackingReportResultDto,
  CreateProductionTrackingCardDto,
  CreateProductionTrackingCardsDto,
  ScanProductionTrackingCardDto,
  ReportSummaryQueryDto,
  StepReportSummaryDto,
  TrackingCardDetailDto,
  TrackingCardListQueryDto,
  TrackingCardPageDto,
  TrackingCardParamDto,
  TrackingCardsCreatedDto,
  TrackingReportCorrectionPageDto,
  TrackingReportPageDto,
  TrackingReportQueryDto,
  TrackingScanResultDto,
  TrackingTaskOptionsQueryDto,
  TrackingTaskOptionPageDto,
  TrackingTaskParamDto,
  TrackingVisitParamDto,
  TrackingWorkbenchDto,
  TrackingWorkbenchQueryDto,
  WorkbenchStepSopParamDto,
  VoidProductionTrackingCardDto,
  VoidedTrackingCardDto,
} from './tracking.dto.js';

const trackingViewPermissions = [trackingPermissions.view, workbenchPermissions.view];
const workbenchSopContent = Object.fromEntries(
  Object.entries(attachmentBinaryContent).filter(([mime]) => workbenchSopMimeTypes.has(mime)),
);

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
  @ApiOkResponse({ type: TrackingTaskOptionPageDto })
  listTaskOptions(@Query() query: TrackingTaskOptionsQueryDto): Promise<TrackingTaskOptionPageDto> {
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
    @Query() { statistics, includeSops }: TrackingWorkbenchQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TrackingWorkbenchDto> {
    return this.tracking.getWorkbench(
      taskId,
      statistics ?? 'none',
      includeSops === true && permissionMatches(actor.permissions, workbenchPermissions.view),
    );
  }

  @Get('tasks/:taskId/tracking-workbench/steps/:stepId/sops/:fileId/content')
  @RequirePermission(workbenchPermissions.view)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    operationId: 'getWorkbenchStepSopContent',
    summary: '在生产工作台预览任务工序的 SOP',
  })
  @ApiOkResponse({ content: workbenchSopContent })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  async getWorkbenchStepSopContent(
    @Param() { taskId, stepId, fileId }: WorkbenchStepSopParamDto,
  ): Promise<StreamableFile> {
    return streamAttachment(await this.tracking.getWorkbenchStepSopContent(taskId, stepId, fileId));
  }

  @Get('tracking-workbench/auxiliary-steps')
  @RequirePermission([workbenchPermissions.view, workbenchPermissions.operate])
  @ApiOperation({ operationId: 'listAuxiliarySteps', summary: '查询全部启用的辅助工序' })
  @ApiOkResponse({ type: [AuxiliaryStepOptionDto] })
  listAuxiliarySteps(): Promise<AuxiliaryStepOptionDto[]> {
    return this.tracking.listAuxiliarySteps();
  }

  @Post('tasks/:taskId/work-reports')
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'createTaskStepReport',
    summary: '从批量任务的全部任务工序中选择一道登记辅助报工',
  })
  @ApiCreatedResponse({ type: TrackingVisitParamDto })
  @ApiTrackingWrite()
  reportTaskStep(
    @Param() { taskId }: TrackingTaskParamDto,
    @Body() input: TaskStepReportDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.tracking.reportAuxiliary({ taskId, ...input }, commandContext(actorId, request));
  }

  @Post('auxiliary-reports')
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'createAuxiliaryReport',
    summary: '按启用的辅助工序为批量任务登记辅助报工',
  })
  @ApiCreatedResponse({ type: TrackingVisitParamDto })
  @ApiTrackingWrite()
  reportAuxiliary(
    @Body() input: AuxiliaryReportInputDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.tracking.reportAuxiliary(input, commandContext(actorId, request));
  }

  @Post('auxiliary-reports/:id/actions/correct')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'correctAuxiliaryReport', summary: '更正辅助报工' })
  @ApiOkResponse({ type: TrackingVisitParamDto })
  @ApiTrackingWrite()
  correctAuxiliaryReport(
    @Param() { id }: TrackingVisitParamDto,
    @Body() input: CorrectAuxiliaryReportDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.tracking.correctAuxiliaryReport(id, input, commandContext(actorId, request));
  }

  @Get('auxiliary-reports/:id/corrections')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({ operationId: 'listAuxiliaryCorrections', summary: '查询辅助报工更正记录' })
  @ApiOkResponse({ type: AuxiliaryCorrectionPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listAuxiliaryCorrections(
    @Param() { id }: TrackingVisitParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<AuxiliaryCorrectionPageDto> {
    return this.tracking.listAuxiliaryCorrections(id, pagination(query));
  }

  @Get('tracking-reports/summary')
  @RequirePermission(trackingPermissions.view)
  @ApiOperation({
    operationId: 'getProductionReportSummary',
    summary: '按日期、任务、工序和操作员汇总报工，按各组最后报工时间倒序返回',
    description: '报工起止日期须同时填写。只查一张任务时可省略起止日期，汇总任务全程。',
  })
  @ApiOkResponse({ type: [StepReportSummaryDto] })
  getReportSummary(@Query() query: ReportSummaryQueryDto): Promise<StepReportSummaryDto[]> {
    return this.tracking.getReportSummary(query);
  }

  @Get('tracking-reports')
  @RequirePermission([...trackingViewPermissions, taskPermissions.view])
  @ApiOperation({
    operationId: 'listProductionTrackingReports',
    summary: '查询追踪卡报工、整盘报废和辅助报工记录',
  })
  @ApiOkResponse({ type: TrackingReportPageDto })
  async listReports(
    @Query() query: TrackingReportQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<TrackingReportPageDto> {
    if (
      !trackingViewPermissions.some((permission) =>
        permissionMatches(actor.permissions, permission),
      ) &&
      !(query.taskId && query.reportType === 'auxiliary')
    )
      throw new ForbiddenException();
    if (
      query.taskId &&
      !trackingViewPermissions.some((permission) =>
        permissionMatches(actor.permissions, permission),
      )
    )
      requireTaskAccess(await readTaskAccess(query.taskId), actor);
    return this.tracking.listReports({ ...query, ...pagination(query) });
  }

  @Post('tasks/:taskId/tracking-cards')
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'createProductionTrackingCard',
    summary: '现场建卡并在首道随卡工序到站',
  })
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
  @ApiOperation({ operationId: 'scanProductionTrackingCard', summary: '扫码登记到站' })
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

  @Post('tracking-visits/:id/actions/assign-operator')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'assignProductionTrackingOperator', summary: '选择本工序操作员' })
  @ApiOkResponse({ type: TrackingCardDetailDto })
  @ApiTrackingWrite()
  assignOperator(
    @Param() { id }: TrackingVisitParamDto,
    @Body() input: AssignProductionTrackingOperatorDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardDetailDto> {
    return this.tracking.assignOperator(id, input, commandContext(actorId, request));
  }

  @Post('tracking-visits/:id/actions/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'completeProductionTrackingVisit', summary: '确认本工序报工' })
  @ApiOkResponse({ type: TrackingCardDetailDto })
  @ApiTrackingWrite()
  completeVisit(
    @Param() { id }: TrackingVisitParamDto,
    @Body() input: CompleteProductionTrackingVisitDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<TrackingCardDetailDto> {
    return this.tracking.completeVisit(id, input, commandContext(actorId, request));
  }

  @Post('tracking-visits/:id/actions/correct-report')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'correctProductionTrackingReport',
    summary: '更正追踪卡报工的操作员和数量',
  })
  @ApiOkResponse({ type: CorrectTrackingReportResultDto })
  @ApiTrackingWrite()
  correctReport(
    @Param() { id }: TrackingVisitParamDto,
    @Body() input: CorrectProductionTrackingReportDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<CorrectTrackingReportResultDto> {
    return this.tracking.correctReport(id, input, commandContext(actorId, request));
  }

  @Get('tracking-visits/:id/report-corrections')
  @RequirePermission(trackingViewPermissions)
  @ApiOperation({
    operationId: 'listProductionTrackingReportCorrections',
    summary: '查询追踪卡报工更正记录',
  })
  @ApiOkResponse({ type: TrackingReportCorrectionPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listReportCorrections(
    @Param() { id }: TrackingVisitParamDto,
    @Query() query: WorkOrderPageQueryDto,
  ): Promise<TrackingReportCorrectionPageDto> {
    return this.tracking.listReportCorrections(id, pagination(query));
  }

  @Post('tracking-cards/:cardId/actions/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(trackingPermissions.manage)
  @ApiOperation({ operationId: 'voidProductionTrackingCard', summary: '作废误建卡并解除正常绑定' })
  @ApiOkResponse({ type: VoidedTrackingCardDto })
  @ApiTrackingWrite()
  voidCard(
    @Param() { cardId }: TrackingCardParamDto,
    @Body() input: VoidProductionTrackingCardDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<VoidedTrackingCardDto> {
    return this.tracking.voidCard(cardId, input, commandContext(actorId, request));
  }
}
