import { receiptPermissions } from '@mes/contracts/procurement';
import { readablePurchaseSourceOrders } from '@mes/contracts/inventory';
import { permissionMatches } from '@mes/utils';
import type { IdentityPrincipal } from '../../../../identity/public.js';
import {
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
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../../common/http/request-context.middleware.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import { SupplierQueryDto } from '../../../presentation/http/supplier.dto.js';
import { ReceiptRepository } from '../../application/receipt.repository.js';
import {
  ConfirmReceiptDto,
  ReceiptCommandResultDto,
  ReceiptDetailDto,
  ReceiptHandlingPageDto,
  ReceiptHandlingQueryDto,
  ReceiptIdParamDto,
  ReceiptLineLocationDto,
  ReceiptPageDto,
  ReceiptPurchaseOrderDetailDto,
  ReceiptPurchaseOrderOptionPageDto,
  ReceiptQueryDto,
  RecordReceiptHandlingDto,
  VoidReceiptDto,
} from './receipt.dto.js';

const receiptIdempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '同一账号用相同标识重试相同路径参数和请求体时，返回首次结果。结果保留至少 12 小时。',
  schema: { type: 'string' as const, minLength: 1, maxLength: 150 },
};

@ApiTags('procurement-receipts')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('procurement')
export class ReceiptController {
  constructor(private readonly receipts: ReceiptRepository) {}

  @Get('receipts')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({ operationId: 'listPurchaseReceipts', summary: '查询到货单列表' })
  @ApiOkResponse({ type: ReceiptPageDto })
  list(@Query() query: ReceiptQueryDto): Promise<ReceiptPageDto> {
    return this.receipts.list(query);
  }

  @Get('receipts/:id')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({ operationId: 'getPurchaseReceipt', summary: '查询到货单及全部明细' })
  @ApiOkResponse({ type: ReceiptDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  get(
    @Param() { id }: ReceiptIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<ReceiptDetailDto> {
    return this.receipts.get(
      id,
      readablePurchaseSourceOrders((code) => permissionMatches(actor.permissions, code)),
    );
  }

  @Get('receipt-lines/:id/location')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({ operationId: 'getReceiptLineLocation', summary: '按到货明细 ID 定位到货单' })
  @ApiOkResponse({ type: ReceiptLineLocationDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  locateLine(@Param() { id }: ReceiptIdParamDto): Promise<ReceiptLineLocationDto> {
    return this.receipts.locateLine(id);
  }

  @Get('receipt-lines/:id/handlings')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({ operationId: 'listReceiptLineHandling', summary: '查询到货行事项' })
  @ApiOkResponse({ type: ReceiptHandlingPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listHandling(
    @Param() { id }: ReceiptIdParamDto,
    @Query() query: ReceiptHandlingQueryDto,
  ): Promise<ReceiptHandlingPageDto> {
    return this.receipts.listHandling(id, query);
  }

  @Get('receipt-order-options')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({
    operationId: 'listReceiptPurchaseOrderOptions',
    summary: '查询可登记到货的采购单选项',
  })
  @ApiOkResponse({ type: ReceiptPurchaseOrderOptionPageDto })
  listOrderOptions(@Query() query: SupplierQueryDto): Promise<ReceiptPurchaseOrderOptionPageDto> {
    return this.receipts.listOrderOptions(query);
  }

  @Get('receipt-order-options/:id')
  @RequirePermission(receiptPermissions.view)
  @ApiOperation({ operationId: 'getReceiptPurchaseOrder', summary: '查询到货登记所需的采购单明细' })
  @ApiOkResponse({ type: ReceiptPurchaseOrderDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getOrder(@Param() { id }: ReceiptIdParamDto): Promise<ReceiptPurchaseOrderDetailDto> {
    return this.receipts.getOrder(id);
  }

  @Post('receipts/actions/confirm')
  @RequirePermission(receiptPermissions.confirm)
  @ApiOperation({ operationId: 'confirmPurchaseReceipt', summary: '登记到货' })
  @ApiHeader(receiptIdempotencyHeader)
  @ApiCreatedResponse({ type: ReceiptCommandResultDto, description: 'id 为到货单 ID' })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  confirm(
    @Body() body: ConfirmReceiptDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ReceiptCommandResultDto> {
    return this.receipts.confirm(body, { actorId, request });
  }

  @Post('receipts/:id/actions/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(receiptPermissions.void)
  @ApiOperation({ operationId: 'voidPurchaseReceipt', summary: '整单作废到货' })
  @ApiHeader(receiptIdempotencyHeader)
  @ApiOkResponse({ type: ReceiptCommandResultDto, description: 'id 为到货单 ID' })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  void(
    @Param() { id }: ReceiptIdParamDto,
    @Body() body: VoidReceiptDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ReceiptCommandResultDto> {
    return this.receipts.void(id, body, { actorId, request });
  }

  @Post('receipt-lines/:id/handlings')
  @RequirePermission(receiptPermissions.handle)
  @ApiOperation({ operationId: 'recordReceiptHandling', summary: '追加到货行事项' })
  @ApiHeader(receiptIdempotencyHeader)
  @ApiCreatedResponse({ type: ReceiptCommandResultDto, description: 'id 为到货事项 ID' })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  recordHandling(
    @Param() { id }: ReceiptIdParamDto,
    @Body() { note }: RecordReceiptHandlingDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<ReceiptCommandResultDto> {
    return this.receipts.recordHandling(id, note, { actorId, request });
  }
}
