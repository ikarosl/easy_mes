import { purchaseOrderPermissions, receiptPermissions } from '@mes/contracts/procurement';
import {
  inventoryPermissions,
  batchSupplierMaintenancePermissions,
} from '@mes/contracts/inventory';
import { permissionMatches } from '@mes/utils';
import {
  applyDecorators,
  Body,
  Controller,
  ForbiddenException,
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
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import type { PurchaseCommandContext } from '../../application/ports/purchase-order.repository.js';
import { PurchaseOrderService } from '../../application/purchase-order.service.js';
import {
  PurchaseDemandQueryDto,
  DemandPurchaseDto,
  DemandPurchaseResultDto,
  PurchaseDemandPageDto,
  PurchaseDemandTaskPageDto,
  PurchaseDemandTaskQueryDto,
  CorrectPurchaseAmountsDto,
  DocumentReasonDto,
  DocumentResultDto,
  DocumentVersionDto,
  EditPurchaseDraftDto,
  PurchaseDetailDto,
  PurchaseDraftDto,
  PurchaseHistoryQueryDto,
  PurchaseIdParamDto,
  PurchaseMaterialPageDto,
  PurchaseOrderHistoryPageDto,
  PurchasePageDto,
  PurchasePriceDto,
  PurchaseQueryDto,
  PurchaseSupplierPageDto,
} from './purchase-order.dto.js';
import { SupplierQueryDto } from './supplier.dto.js';

function commandContext(actorId: string, request: ApiRequest): PurchaseCommandContext {
  return {
    actorId,
    requestId: request.requestId,
    keys: request.headersDistinct['idempotency-key'],
  };
}

function requireDemandPermissions(actor: IdentityPrincipal) {
  if (
    !permissionMatches(actor.permissions, purchaseOrderPermissions.view) ||
    !permissionMatches(actor.permissions, inventoryPermissions.view)
  ) {
    throw new ForbiddenException(
      '按需求采购需要「查看采购单」「新建采购单」「查看库存和批次流水」三项权限。',
    );
  }
}
function PurchaseCommandResponses() {
  return applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description:
        '同一账号使用原标识、目标 ID 和请求内容重试时返回首次成功的采购单 ID 或 ID 列表，成功回执至少保留 12 小时。',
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

@ApiTags('purchase-orders')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('procurement')
export class PurchaseOrderController {
  constructor(private readonly service: PurchaseOrderService) {}

  @Get('purchase-orders')
  @RequirePermission(purchaseOrderPermissions.view)
  @ApiOperation({
    operationId: 'listPurchaseOrders',
    summary: '按采购单号、供应商、生产任务号等条件组合查询采购单',
  })
  @ApiOkResponse({ type: PurchasePageDto })
  list(
    @Query() query: PurchaseQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<PurchasePageDto> {
    if (query.demandId && !permissionMatches(actor.permissions, inventoryPermissions.view)) {
      throw new ForbiddenException('按需求行查询采购单需要「查看库存和批次流水」权限。');
    }
    return this.service.list(query);
  }

  @Get('purchase-orders/supplier-options')
  @RequirePermission([purchaseOrderPermissions.view, ...batchSupplierMaintenancePermissions])
  @ApiOperation({ operationId: 'listPurchaseSupplierOptions', summary: '查询采购供应商选项' })
  @ApiOkResponse({ type: PurchaseSupplierPageDto })
  listSuppliers(@Query() query: SupplierQueryDto): Promise<PurchaseSupplierPageDto> {
    return this.service.listSuppliers(query);
  }

  @Get('purchase-orders/material-options')
  @RequirePermission(purchaseOrderPermissions.view)
  @ApiOperation({ operationId: 'listPurchaseMaterialOptions', summary: '查询采购物料选项' })
  @ApiOkResponse({ type: PurchaseMaterialPageDto })
  listMaterials(@Query() query: SupplierQueryDto): Promise<PurchaseMaterialPageDto> {
    return this.service.listMaterials(query);
  }

  @Get('purchase-orders/demand-tasks')
  @RequirePermission(purchaseOrderPermissions.create)
  @ApiOperation({
    operationId: 'listPurchaseDemandTasks',
    summary: '按任务号、产品型号查询有未完成需求的生产任务，需同时有采购单和库存查看权限',
  })
  @ApiOkResponse({ type: PurchaseDemandTaskPageDto })
  listDemandTasks(
    @Query() query: PurchaseDemandTaskQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<PurchaseDemandTaskPageDto> {
    requireDemandPermissions(actor);
    return this.service.listDemandTasks(query);
  }

  @Get('purchase-orders/demands')
  @RequirePermission(purchaseOrderPermissions.create)
  @ApiOperation({
    operationId: 'listPurchaseDemands',
    summary: '按物料汇总所选生产任务的未完成需求，需同时有采购单和库存查看权限',
  })
  @ApiOkResponse({ type: PurchaseDemandPageDto })
  listDemands(
    @Query() query: PurchaseDemandQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<PurchaseDemandPageDto> {
    requireDemandPermissions(actor);
    return this.service.listDemands(query);
  }
  @Post('purchase-orders/from-demands')
  @RequirePermission(purchaseOrderPermissions.create)
  @ApiOperation({
    operationId: 'createDemandPurchaseOrders',
    summary: '按单个任务的需求分供应商生成采购草稿，需同时有采购单和库存查看权限',
  })
  @PurchaseCommandResponses()
  @ApiCreatedResponse({ type: DemandPurchaseResultDto })
  createFromDemands(
    @Body() body: DemandPurchaseDto,
    @CurrentActor() actor: IdentityPrincipal,
    @Req() request: ApiRequest,
  ): Promise<DemandPurchaseResultDto> {
    requireDemandPermissions(actor);
    return this.service.createDemandDrafts(body, commandContext(actor.userId, request));
  }

  @Get('purchase-orders/:id')
  @RequirePermission(purchaseOrderPermissions.view)
  @ApiOperation({ operationId: 'getPurchaseOrder', summary: '查看采购单详情' })
  @ApiOkResponse({ type: PurchaseDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  get(
    @Param() { id }: PurchaseIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<PurchaseDetailDto> {
    return this.service.get(
      id,
      permissionMatches(actor.permissions, receiptPermissions.view),
      permissionMatches(actor.permissions, inventoryPermissions.view),
    );
  }

  @Get('purchase-orders/:id/history')
  @RequirePermission(purchaseOrderPermissions.view)
  @ApiOperation({ operationId: 'listPurchaseOrderHistory', summary: '查看采购变更记录' })
  @ApiOkResponse({ type: PurchaseOrderHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listHistory(
    @Param() { id }: PurchaseIdParamDto,
    @Query() query: PurchaseHistoryQueryDto,
  ): Promise<PurchaseOrderHistoryPageDto> {
    return this.service.listHistory(id, query);
  }

  @Post('purchase-orders')
  @RequirePermission(purchaseOrderPermissions.create)
  @ApiOperation({ operationId: 'createPurchaseOrder', summary: '创建采购草稿' })
  @PurchaseCommandResponses()
  @ApiCreatedResponse({ type: DocumentResultDto })
  create(
    @Body() body: PurchaseDraftDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'create', body }, commandContext(actorId, request));
  }

  @Patch('purchase-orders/:id')
  @RequirePermission(purchaseOrderPermissions.update)
  @ApiOperation({ operationId: 'updatePurchaseOrder', summary: '编辑采购草稿' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  update(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: EditPurchaseDraftDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'update', id, body }, commandContext(actorId, request));
  }

  @Post('purchase-orders/:id/actions/place')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.place)
  @ApiOperation({ operationId: 'placePurchaseOrder', summary: '正式下单' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  place(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: DocumentVersionDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'place', id, body }, commandContext(actorId, request));
  }

  @Post('purchase-orders/:id/actions/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.cancel)
  @ApiOperation({ operationId: 'cancelPurchaseOrder', summary: '取消整单' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  cancel(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: DocumentReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'cancel', id, body }, commandContext(actorId, request));
  }

  @Post('purchase-orders/:id/actions/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.close)
  @ApiOperation({ operationId: 'closePurchaseOrder', summary: '结束整单' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  close(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: DocumentReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'close', id, body }, commandContext(actorId, request));
  }

  @Post('purchase-order-lines/:id/actions/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.close)
  @ApiOperation({ operationId: 'closePurchaseOrderLine', summary: '结束采购行' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  closeLine(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: DocumentReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute({ type: 'close-line', id, body }, commandContext(actorId, request));
  }

  @Post('purchase-order-lines/:id/actions/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.close)
  @ApiOperation({ operationId: 'reopenPurchaseOrderLine', summary: '恢复采购行' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  reopenLine(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: DocumentReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute(
      { type: 'reopen-line', id, body },
      commandContext(actorId, request),
    );
  }

  @Post('purchase-orders/:id/actions/correct-amounts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.price)
  @ApiOperation({ operationId: 'correctPurchaseOrderAmounts', summary: '更正采购金额' })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  correctAmounts(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: CorrectPurchaseAmountsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute(
      { type: 'correct-amounts', id, body },
      commandContext(actorId, request),
    );
  }

  @Post('purchase-order-lines/:id/actions/pricing')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(purchaseOrderPermissions.price)
  @ApiOperation({
    operationId: 'updatePurchaseOrderLinePricing',
    summary: '登记采购行累计免收费数量',
  })
  @PurchaseCommandResponses()
  @ApiOkResponse({ type: DocumentResultDto })
  updatePricing(
    @Param() { id }: PurchaseIdParamDto,
    @Body() body: PurchasePriceDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<DocumentResultDto> {
    return this.service.execute(
      { type: 'update-pricing', id, body },
      commandContext(actorId, request),
    );
  }
}
