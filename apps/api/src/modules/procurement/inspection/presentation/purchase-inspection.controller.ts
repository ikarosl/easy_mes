import { incomingInspectionPermissions } from '@mes/contracts/procurement';
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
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
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { DocumentResultDto } from '../../presentation/http/purchase-order.dto.js';
import { PurchaseInspection } from '../infrastructure/purchase-inspection.js';
import {
  CreateIncomingInspectionReportDto,
  InspectionIdParamDto,
  InspectionReceiptLineDto,
  InspectionReceiptsPageDto,
  InspectionReceiptsQueryDto,
  InspectionReportDto,
  InspectionReportHistoryQueryDto,
  InspectionReportPageDto,
} from './purchase-inspection.dto.js';

@ApiTags('incoming-inspections')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@RequirePermission(incomingInspectionPermissions.view)
@Controller('quality/inbound-inspections')
export class PurchaseInspectionController {
  constructor(private readonly inspections: PurchaseInspection) {}

  @Get('receipts')
  @ApiOperation({ operationId: 'listInspectionReceipts', summary: '分页查询来料质检的到货单' })
  @ApiOkResponse({ type: InspectionReceiptsPageDto })
  listReceipts(@Query() query: InspectionReceiptsQueryDto): Promise<InspectionReceiptsPageDto> {
    return this.inspections.listReceipts(query);
  }

  @Get('receipts/:id/lines')
  @ApiOperation({
    operationId: 'listInspectionReceiptLines',
    summary: '查看到货单的全部检验来源行',
  })
  @ApiOkResponse({ type: [InspectionReceiptLineDto] })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listReceiptLines(@Param() { id }: InspectionIdParamDto): Promise<InspectionReceiptLineDto[]> {
    return this.inspections.listReceiptLines(id);
  }

  @Get('receipt-lines/:id')
  @ApiOperation({ operationId: 'getInspectionReceiptLine', summary: '按到货行 ID 查看检验来源' })
  @ApiOkResponse({ type: InspectionReceiptLineDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  readReceiptLine(@Param() { id }: InspectionIdParamDto): Promise<InspectionReceiptLineDto> {
    return this.inspections.readReceiptLine(id);
  }

  @Get('receipt-lines/:id/reports')
  @ApiOperation({
    operationId: 'listIncomingInspectionReports',
    summary: '分页查询到货行的报告历史',
  })
  @ApiOkResponse({ type: InspectionReportPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  reportHistory(
    @Param() { id }: InspectionIdParamDto,
    @Query() query: InspectionReportHistoryQueryDto,
  ): Promise<InspectionReportPageDto> {
    return this.inspections.reportHistory(id, query);
  }

  @Get('reports/:id')
  @ApiOperation({
    operationId: 'getIncomingInspectionReport',
    summary: '按报告 ID 查看该版完整内容',
  })
  @ApiOkResponse({ type: InspectionReportDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  readReport(@Param() { id }: InspectionIdParamDto): Promise<InspectionReportDto> {
    return this.inspections.readReport(id);
  }

  @Post('receipt-lines/:id/reports')
  @RequirePermission(incomingInspectionPermissions.inspect)
  @ApiOperation({
    operationId: 'saveIncomingInspectionReport',
    summary: '首次登记或修订进料检验报告',
    description:
      '同一登录人员用原 Idempotency-Key、到货行 ID 和完整请求体重试，12 小时内可重获首次成功的报告 ID。',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: DocumentResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: '报告已变化、到货已作废或提交标识冲突' })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({
    type: ApiErrorDto,
    description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
  })
  save(
    @Param() { id }: InspectionIdParamDto,
    @Body() input: CreateIncomingInspectionReportDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.inspections.save(id, input, actorId, request);
  }
}
