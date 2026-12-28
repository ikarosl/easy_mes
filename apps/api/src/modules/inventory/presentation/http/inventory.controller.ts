import {
  inventoryPermissions,
  inventorySourceTypes,
  inventoryViewPermissions,
  isProductionStockSource,
  materialAllocationPermissions,
  otherInboundPermissions as inbound,
  otherOutboundPermissions as outbound,
  outputInboundPermissions as outputInbound,
  productionIssuePermissions as issue,
  productionReturnPermissions as materialReturn,
  purchaseInboundPermissions as purchaseInbound,
  batchSupplierMaintenancePermissions,
  purchaseInboundRecordPermissions,
  shipmentOutboundPermissions as shipmentOutbound,
  shipmentPermissions,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { purchaseOrderPermissions } from '@mes/contracts/procurement';
import { permissionMatches } from '@mes/utils';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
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
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { InventoryRepository } from '../../application/inventory.repository.js';
import { type IdentityPrincipal, IdentityService } from '../../../identity/public.js';
import type { InventoryDirection } from '../../application/stock-queries.js';
import {
  CancelInventoryOrderDto,
  ConfirmOutputInboundDto,
  BatchSupplierUpdateDto,
  CorrectInventoryLineDto,
  BatchDetailsUpdateDto,
  BatchStatusUpdateDto,
  InventorySourceSearchDto,
  PurchaseBatchQueryDto,
  CreateInventoryOrderDto,
  InventoryBalanceQueryDto,
  InventoryBatchOptionQueryDto,
  InventoryBatchQueryDto,
  InventoryDirectionDto,
  InventoryLedgerQueryDto,
  InventoryMaterialDemandQueryDto,
  InventoryMaterialParamDto,
  InventoryOptionQueryDto,
  InventoryOrderIdDto,
  InventoryOrderLineParamDto,
  InventoryPageQueryDto,
  InventoryOrderParamDto,
  InventoryOrderQueryDto,
  InventoryOrderSourceQueryDto,
  InventoryVersionDto,
  PurchaseInboundDraftDto,
  PurchaseInboundRecordsQueryDto,
  PurchaseInboundSourceQueryDto,
  PurchaseInboundUpdateDto,
  ShipmentOutboundDraftDto,
  ShipmentOutboundUpdateDto,
  UpdateInventoryOrderDto,
} from './inventory.dto.js';
import {
  InventoryBalancePageDto,
  InventoryBatchHistoryPageDto,
  InventoryBatchPageDto,
  InventoryCommandResultDto,
  PurchaseSourceOptionPageDto,
  InventoryItemOptionPageDto,
  InventoryLineCorrectionPageDto,
  InventoryMaterialDemandPageDto,
  InventoryOrderDetailDto,
  InventoryOrderPageDto,
  InventoryTransactionPageDto,
  OutputInboundCandidatePageDto,
  PurchaseInboundRecordPageDto,
  PurchaseInboundSourcePageDto,
} from './inventory-result.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '相同账号、路径及内容可重试原请求至少 12 小时。',
  schema: { type: 'string' as const, maxLength: 150 },
};

const stockViewPermissions = Object.values(inventoryViewPermissions).flat();
const stockBatchOptionPermissions = [
  inbound.create,
  inbound.update,
  outbound.create,
  outbound.update,
];
const shipmentBatchOptionPermissions = [shipmentOutbound.create, shipmentOutbound.update];
type Action = keyof typeof inbound;
const orderViewPermissions = [
  inbound.view,
  outbound.view,
  outputInbound.view,
  purchaseInbound.view,
  issue.view,
  materialReturn.view,
  shipmentOutbound.view,
];

function orderPermission(
  direction: InventoryDirection,
  sourceType: InventorySourceType,
  action: Action,
): string {
  if (sourceType === 'purchase') return purchaseInbound[action];
  if (sourceType === 'shipment') {
    if (direction !== 'outbound') throw new ForbiddenException('发货出库只能办理出库单');
    return shipmentOutbound[action];
  }
  if (sourceType === 'production_output') {
    if (direction !== 'inbound' || (action !== 'view' && action !== 'confirm')) {
      throw new ForbiddenException('请在成品库存的入库单中办理产出入库');
    }
    return outputInbound[action];
  }
  if (isProductionStockSource(sourceType)) {
    if (action === 'update') throw new ForbiddenException('请取消待确认单后重新制单');
    return (sourceType === 'production_issue' ? issue : materialReturn)[action];
  }
  return (direction === 'inbound' ? inbound : outbound)[action];
}

function readableSources(
  request: ApiRequest,
  direction: InventoryDirection,
  sourceType?: InventorySourceType,
): InventorySourceType[] {
  const permissions = request.principal?.permissions ?? [];
  const sources = (sourceType === undefined ? inventorySourceTypes : [sourceType]).filter(
    (source) =>
      (source !== 'production_output' || direction === 'inbound') &&
      (source !== 'shipment' || direction === 'outbound') &&
      permissionMatches(permissions, orderPermission(direction, source, 'view')),
  );
  if (!sources.length) throw new ForbiddenException();
  return sources;
}

function commandContext(
  request: ApiRequest,
  direction: InventoryDirection,
  sourceType: InventorySourceType,
  action: Action,
) {
  const actor = request.principal;
  if (
    !actor ||
    !permissionMatches(actor.permissions, orderPermission(direction, sourceType, action))
  ) {
    throw new ForbiddenException();
  }
  const values = request.headersDistinct['idempotency-key'];
  return {
    actorId: actor.userId,
    permissions: actor.permissions,
    requestId: request.requestId!,
    key: readIdempotencyKey(values?.length === 1 ? values[0] : values),
  };
}

@ApiTags('inventory')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryRepository,
    private readonly identity: IdentityService,
  ) {}

  @Get('balances')
  @RequirePermission(inventoryPermissions.view)
  @ApiOperation({ operationId: 'listInventoryBalances', summary: '按物料查询库存余额' })
  @ApiOkResponse({ type: InventoryBalancePageDto })
  balances(@Query() query: InventoryBalanceQueryDto) {
    return this.inventory.listBalances(query);
  }

  @Get('balances/:materialId/demands')
  @RequirePermission(inventoryPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryMaterialDemands',
    summary: '查询物料的未完成需求',
  })
  @ApiOkResponse({ type: InventoryMaterialDemandPageDto })
  materialDemands(
    @Param() { materialId }: InventoryMaterialParamDto,
    @Query() query: InventoryMaterialDemandQueryDto,
  ): Promise<InventoryMaterialDemandPageDto> {
    return this.inventory.listMaterialDemands(materialId, query);
  }

  @Get('batches')
  @RequirePermission(stockViewPermissions)
  @ApiOperation({ operationId: 'listInventoryBatches', summary: '查询物料或成品的库存批次' })
  @ApiOkResponse({ type: InventoryBatchPageDto })
  batches(@Query() query: InventoryBatchQueryDto, @CurrentActor() actor: IdentityPrincipal) {
    if (!permissionMatches(actor.permissions, inventoryViewPermissions[query.kind])) {
      throw new ForbiddenException();
    }
    return this.inventory.listBatches(query);
  }

  @Get('batches/:id/history')
  @RequirePermission(stockViewPermissions)
  @ApiOperation({ operationId: 'listInventoryBatchHistory', summary: '查看库存批次变更记录' })
  @ApiOkResponse({ type: InventoryBatchHistoryPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  async batchHistory(
    @Param() { id }: InventoryOrderIdDto,
    @Query() query: InventoryPageQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<InventoryBatchHistoryPageDto> {
    const canViewMaterials = permissionMatches(
      actor.permissions,
      inventoryViewPermissions.material,
    );
    const page = await this.inventory.listBatchHistory(id, query, canViewMaterials);
    const actors = await this.identity.findUserOptions(page.items.map((row) => row.actorId));
    return {
      ...page,
      items: page.items.map(({ actorId, ...row }) => ({
        ...row,
        actorName:
          actors.get(actorId)?.displayName || (actorId === '0' ? '系统' : `用户 ID ${actorId}`),
      })),
    };
  }

  @Get('batch-options')
  @RequirePermission([
    ...stockBatchOptionPermissions,
    materialAllocationPermissions.allocate,
    ...shipmentBatchOptionPermissions,
  ])
  @ApiOperation({ operationId: 'listInventoryBatchOptions', summary: '制单时按对象查可用批次' })
  @ApiOkResponse({ type: InventoryBatchPageDto })
  batchOptions(@Query() query: InventoryBatchOptionQueryDto, @Req() request: ApiRequest) {
    if (
      !permissionMatches(request.principal?.permissions ?? [], [
        ...stockBatchOptionPermissions,
        ...(query.kind === 'finished_product'
          ? shipmentBatchOptionPermissions
          : [materialAllocationPermissions.allocate]),
      ])
    ) {
      throw new ForbiddenException();
    }
    const { batchCode, ...options } = query;
    return this.inventory.listBatches({
      ...options,
      exactBatchCode: batchCode,
      batchStatus: 'available',
    });
  }

  @Get('transactions')
  @RequirePermission(stockViewPermissions)
  @ApiOperation({
    operationId: 'listInventoryTransactions',
    summary: '按批次查询已入账流水及来源明细',
  })
  @ApiOkResponse({ type: InventoryTransactionPageDto })
  ledger(@Query() query: InventoryLedgerQueryDto, @CurrentActor() actor: IdentityPrincipal) {
    const canViewMaterials = permissionMatches(
      actor.permissions,
      inventoryViewPermissions.material,
    );
    return this.inventory.listTransactions(query, canViewMaterials);
  }

  @Get('item-options')
  @RequirePermission([
    inventoryPermissions.view,
    inbound.create,
    inbound.update,
    outbound.create,
    outbound.update,
  ])
  @ApiOperation({
    operationId: 'listInventoryItemOptions',
    summary: '查找可以新建库存批次的物料和产品',
  })
  @ApiOkResponse({ type: InventoryItemOptionPageDto })
  options(@Query() query: InventoryOptionQueryDto) {
    return this.inventory.listItemOptions(query);
  }

  @Get('orders/:direction')
  @RequirePermission(orderViewPermissions)
  @ApiOperation({ operationId: 'listInventoryOrders', summary: '按方向和对象查询出入库单' })
  @ApiOkResponse({ type: InventoryOrderPageDto })
  orders(
    @Param() { direction }: InventoryDirectionDto,
    @Query() query: InventoryOrderQueryDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.listOrders(
      direction,
      query,
      readableSources(req, direction, query.sourceType),
    );
  }

  @Get('orders/:direction/:id')
  @RequirePermission(orderViewPermissions)
  @ApiOperation({ operationId: 'getInventoryOrder', summary: '查看整张出入库单及有效行' })
  @ApiOkResponse({ type: InventoryOrderDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  order(@Param() { direction, id }: InventoryOrderParamDto, @Req() req: ApiRequest) {
    return this.inventory.readOrder(direction, id, readableSources(req, direction));
  }

  @Get('orders/:direction/:id/lines/:lineId/corrections')
  @RequirePermission(orderViewPermissions)
  @ApiOperation({ operationId: 'listInventoryLineCorrections', summary: '查看单据行的更正记录' })
  @ApiOkResponse({ type: InventoryLineCorrectionPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  async lineCorrections(
    @Param() { direction, id, lineId }: InventoryOrderLineParamDto,
    @Query() query: InventoryPageQueryDto,
    @Req() req: ApiRequest,
  ): Promise<InventoryLineCorrectionPageDto> {
    const page = await this.inventory.listLineCorrections(
      direction,
      id,
      lineId,
      query,
      readableSources(req, direction),
    );
    const actors = await this.identity.findUserOptions(page.items.map((row) => row.createdBy));
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        createdByName: actors.get(row.createdBy)?.displayName ?? null,
      })),
    };
  }

  @Post('orders/:direction/:id/lines/:lineId/corrections')
  @RequirePermission(orderViewPermissions)
  @ApiOperation({
    operationId: 'correctInventoryLine',
    summary: '更正已确认单据行的有效数量并记账',
  })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  correctLine(
    @Param() { direction, id, lineId }: InventoryOrderLineParamDto,
    @Body() body: CorrectInventoryLineDto,
    @Query() { sourceType = 'other' }: InventoryOrderSourceQueryDto,
    @Req() req: ApiRequest,
  ) {
    const context = commandContext(req, direction, sourceType, 'view');
    return this.inventory.correctLine(direction, id, lineId, body, context, sourceType);
  }

  @Get('output-inbounds/candidates')
  @RequirePermission(outputInbound.view)
  @ApiOperation({
    operationId: 'listOutputInboundCandidates',
    summary: '按产出编号、任务、追踪卡或产品查询待入库产出',
  })
  @ApiOkResponse({ type: OutputInboundCandidatePageDto })
  outputCandidates(@Query() query: InventorySourceSearchDto) {
    return this.inventory.listOutputInboundCandidates(query);
  }

  @Post('output-inbounds/actions/confirm')
  @RequirePermission(outputInbound.confirm)
  @ApiOperation({
    operationId: 'confirmOutputInbound',
    summary: '将同一任务、同一产品的多笔产出合并入库',
  })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  confirmOutputInbound(@Body() body: ConfirmOutputInboundDto, @Req() req: ApiRequest) {
    return this.inventory.confirmOutputInbound(
      body,
      commandContext(req, 'inbound', 'production_output', 'confirm'),
    );
  }

  @Get('purchase-inbound-purchase-lines')
  @RequirePermission([purchaseInbound.create, purchaseInbound.update])
  @ApiOperation({ operationId: 'listPurchaseDraftSources', summary: '采购入库制单时选择采购行' })
  @ApiOkResponse({ type: PurchaseSourceOptionPageDto })
  purchaseDraftSources(@Query() query: InventorySourceSearchDto) {
    return this.inventory.listPurchaseDraftSources(query);
  }

  @Get('purchase-inbound-batches')
  @RequirePermission([purchaseInbound.create, purchaseInbound.update])
  @ApiOperation({
    operationId: 'listPurchaseInboundBatches',
    summary: '按采购行查询可选库存批次',
  })
  @ApiOkResponse({ type: InventoryBatchPageDto })
  purchaseInboundBatches(@Query() query: PurchaseBatchQueryDto) {
    return this.inventory.listBatches({ ...query, kind: 'material', batchStatus: 'available' });
  }

  @Get('purchase-inbound-sources')
  @RequirePermission([purchaseInbound.create, purchaseInbound.update])
  @ApiOperation({ operationId: 'listPurchaseInboundSources', summary: '制单时查询有效的到货明细' })
  @ApiOkResponse({ type: PurchaseInboundSourcePageDto })
  purchaseInboundSources(@Query() query: PurchaseInboundSourceQueryDto) {
    return this.inventory.listPurchaseInboundSources(query);
  }

  @Get('purchase-inbound-records')
  @RequirePermission(purchaseInboundRecordPermissions)
  @ApiOperation({
    operationId: 'listPurchaseInboundRecords',
    summary: '按采购行查询已确认的采购入库明细',
  })
  @ApiOkResponse({ type: PurchaseInboundRecordPageDto })
  listPurchaseInboundRecords(
    @Query() query: PurchaseInboundRecordsQueryDto,
    @CurrentActor() actor: IdentityPrincipal,
  ) {
    if (
      query.includePurchaseLineCheck &&
      !permissionMatches(actor.permissions, purchaseOrderPermissions.view)
    ) {
      throw new ForbiddenException('核对采购行需要查看采购单权限。');
    }
    return this.inventory.listPurchaseInboundRecords(query.purchaseOrderLineId, query);
  }

  @Patch('batches/:id/details')
  @RequirePermission([inbound.confirm, purchaseInbound.confirm])
  @ApiOperation({
    operationId: 'updateInventoryBatchDetails',
    summary: '维护有效期至、库位、参数和批次备注',
  })
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiHeader(idempotencyHeader)
  @ApiConflictResponse({ type: ApiErrorDto })
  updateBatchDetails(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: BatchDetailsUpdateDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateBatchDetails(id, input, this.batchContext(req));
  }

  @Patch('batches/:id/status')
  @RequirePermission([inbound.confirm, purchaseInbound.confirm])
  @ApiOperation({ operationId: 'updateInventoryBatchStatus', summary: '冻结或解冻库存批次' })
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiHeader(idempotencyHeader)
  @ApiConflictResponse({ type: ApiErrorDto })
  updateBatchStatus(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: BatchStatusUpdateDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateBatchStatus(id, input, this.batchContext(req));
  }

  @Patch('batches/:id/supplier')
  @RequirePermission(batchSupplierMaintenancePermissions)
  @ApiOperation({ operationId: 'updateInventoryBatchSupplier', summary: '维护物料批次的供应商' })
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiHeader(idempotencyHeader)
  @ApiConflictResponse({ type: ApiErrorDto })
  updateBatchSupplier(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: BatchSupplierUpdateDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateBatchSupplier(id, input, this.batchContext(req));
  }

  private batchContext(req: ApiRequest) {
    const keys = req.headersDistinct['idempotency-key'];
    return {
      actorId: req.principal!.userId,
      permissions: req.principal!.permissions,
      requestId: req.requestId!,
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
    };
  }

  @Post('shipment-outbounds')
  @RequirePermission(shipmentOutbound.create)
  @ApiOperation({
    operationId: 'createShipmentOutbound',
    summary: '保存发货出库草稿，可同时关联发货单',
  })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  createShipmentOutbound(@Body() body: ShipmentOutboundDraftDto, @Req() req: ApiRequest) {
    const context = commandContext(req, 'outbound', 'shipment', 'create');
    if (
      body.shipmentId !== undefined &&
      !permissionMatches(context.permissions, shipmentPermissions.link)
    ) {
      throw new ForbiddenException('关联发货单需要发货关联权限');
    }
    return this.inventory.createShipmentOutbound(body, context);
  }

  @Put('shipment-outbounds/:id')
  @RequirePermission(shipmentOutbound.update)
  @ApiOperation({
    operationId: 'updateShipmentOutbound',
    summary: '编辑待确认的发货出库明细，保留生产任务和发货单关联',
  })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  updateShipmentOutbound(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: ShipmentOutboundUpdateDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateShipmentOutbound(
      id,
      body,
      commandContext(req, 'outbound', 'shipment', 'update'),
    );
  }

  @Post('purchase-inbounds')
  @RequirePermission(purchaseInbound.create)
  @ApiOperation({ operationId: 'createPurchaseInbound', summary: '保存采购入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  createPurchaseInbound(@Body() body: PurchaseInboundDraftDto, @Req() req: ApiRequest) {
    return this.inventory.createPurchaseInboundDraft(
      body,
      commandContext(req, 'inbound', 'purchase', 'create'),
    );
  }

  @Patch('purchase-inbounds/:id')
  @RequirePermission(purchaseInbound.update)
  @ApiOperation({ operationId: 'updatePurchaseInbound', summary: '编辑采购入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  updatePurchaseInbound(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: PurchaseInboundUpdateDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updatePurchaseInboundDraft(
      id,
      body,
      commandContext(req, 'inbound', 'purchase', 'update'),
    );
  }

  @Post('orders/:direction')
  @RequirePermission([
    inbound.create,
    outbound.create,
    purchaseInbound.create,
    issue.create,
    materialReturn.create,
  ])
  @ApiOperation({ operationId: 'createInventoryOrder', summary: '保存出入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  create(
    @Param() { direction }: InventoryDirectionDto,
    @Query() { sourceType = 'other' }: InventoryOrderSourceQueryDto,
    @Body() body: CreateInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.createDraft(
      direction,
      body,
      commandContext(req, direction, sourceType, 'create'),
      sourceType,
    );
  }

  @Patch('orders/:direction/:id')
  @RequirePermission([inbound.update, outbound.update, purchaseInbound.update])
  @ApiOperation({ operationId: 'updateInventoryOrder', summary: '编辑出入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  update(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Query() { sourceType = 'other' }: InventoryOrderSourceQueryDto,
    @Body() body: UpdateInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateDraft(
      direction,
      id,
      body,
      commandContext(req, direction, sourceType, 'update'),
      sourceType,
    );
  }

  @Post('orders/:direction/:id/actions/confirm')
  @RequirePermission([
    inbound.confirm,
    outbound.confirm,
    purchaseInbound.confirm,
    issue.confirm,
    materialReturn.confirm,
    shipmentOutbound.confirm,
  ])
  @ApiOperation({ operationId: 'confirmInventoryOrder', summary: '确认整单并记账' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  confirm(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Query() { sourceType = 'other' }: InventoryOrderSourceQueryDto,
    @Body() body: InventoryVersionDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.confirmOrder(
      direction,
      id,
      body,
      commandContext(req, direction, sourceType, 'confirm'),
      sourceType,
    );
  }

  @Post('orders/:direction/:id/actions/cancel')
  @RequirePermission([
    inbound.cancel,
    outbound.cancel,
    purchaseInbound.cancel,
    issue.cancel,
    materialReturn.cancel,
    shipmentOutbound.cancel,
  ])
  @ApiOperation({ operationId: 'cancelInventoryOrder', summary: '取消待确认草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  cancel(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Query() { sourceType = 'other' }: InventoryOrderSourceQueryDto,
    @Body() body: CancelInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.cancelOrder(
      direction,
      id,
      body,
      commandContext(req, direction, sourceType, 'cancel'),
      sourceType,
    );
  }
}
