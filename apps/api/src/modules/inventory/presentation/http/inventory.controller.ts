import {
  inventoryPermissions,
  otherInboundPermissions as inbound,
  otherOutboundPermissions as outbound,
} from '@mes/contracts/inventory';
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
import { RequirePermission } from '../../../../common/security/auth.decorators.js';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { InventoryRepository } from '../../application/inventory.repository.js';
import type { InventoryDirection } from '../../application/stock-queries.js';
import {
  CancelInventoryOrderDto,
  CreateInventoryOrderDto,
  InventoryBalanceQueryDto,
  InventoryBatchQueryDto,
  InventoryDirectionDto,
  InventoryLedgerQueryDto,
  InventoryOptionQueryDto,
  InventoryOrderParamDto,
  InventoryOrderQueryDto,
  InventoryVersionDto,
  UpdateInventoryOrderDto,
} from './inventory.dto.js';
import {
  InventoryBalancePageDto,
  InventoryBatchPageDto,
  InventoryCommandResultDto,
  InventoryItemOptionPageDto,
  InventoryOrderDetailDto,
  InventoryOrderPageDto,
  InventoryTransactionPageDto,
} from './inventory-result.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '相同账号、路径及内容可重试原请求至少 12 小时。',
  schema: { type: 'string' as const, maxLength: 150 },
};
type Action = keyof typeof inbound;
function requireOrderAction(request: ApiRequest, direction: InventoryDirection, action: Action) {
  const permissions = direction === 'inbound' ? inbound : outbound;
  if (
    !request.principal ||
    !permissionMatches(request.principal.permissions, permissions[action])
  ) {
    throw new ForbiddenException();
  }
  return request.principal;
}
function commandContext(request: ApiRequest, direction: InventoryDirection, action: Action) {
  const actor = requireOrderAction(request, direction, action);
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
  constructor(private readonly inventory: InventoryRepository) {}

  @Get('balances')
  @RequirePermission(inventoryPermissions.view)
  @ApiOperation({ operationId: 'listInventoryBalances', summary: '按物料版本查询库存余额' })
  @ApiOkResponse({ type: InventoryBalancePageDto })
  balances(@Query() query: InventoryBalanceQueryDto) {
    return this.inventory.listBalances(query);
  }

  @Get('batches')
  @RequirePermission(inventoryPermissions.view)
  @ApiOperation({ operationId: 'listInventoryBatches', summary: '查询物料或成品的库存批次' })
  @ApiOkResponse({ type: InventoryBatchPageDto })
  batches(@Query() query: InventoryBatchQueryDto) {
    return this.inventory.listBatches(query);
  }

  @Get('batch-options')
  @RequirePermission([inbound.create, inbound.update, outbound.create, outbound.update])
  @ApiOperation({ operationId: 'listInventoryBatchOptions', summary: '制单时按对象查可用批次' })
  @ApiOkResponse({ type: InventoryBatchPageDto })
  batchOptions(@Query() query: InventoryBatchQueryDto) {
    return this.inventory.listBatches({ ...query, batchStatus: 'available' });
  }

  @Get('transactions')
  @RequirePermission(inventoryPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryTransactions',
    summary: '按批次查询已入账流水及来源明细',
  })
  @ApiOkResponse({ type: InventoryTransactionPageDto })
  ledger(@Query() query: InventoryLedgerQueryDto) {
    return this.inventory.listTransactions(query);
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
    summary: '查找可以新建库存批次的物料版本和成品',
  })
  @ApiOkResponse({ type: InventoryItemOptionPageDto })
  options(@Query() query: InventoryOptionQueryDto) {
    return this.inventory.listItemOptions(query);
  }

  @Get('orders/:direction')
  @RequirePermission([inbound.view, outbound.view])
  @ApiOperation({ operationId: 'listInventoryOrders', summary: '按方向和对象查询出入库单' })
  @ApiOkResponse({ type: InventoryOrderPageDto })
  orders(
    @Param() { direction }: InventoryDirectionDto,
    @Query() query: InventoryOrderQueryDto,
    @Req() req: ApiRequest,
  ) {
    requireOrderAction(req, direction, 'view');
    return this.inventory.listOrders(direction, query);
  }

  @Get('orders/:direction/:id')
  @RequirePermission([inbound.view, outbound.view])
  @ApiOperation({ operationId: 'getInventoryOrder', summary: '查看整张出入库单及有效行' })
  @ApiOkResponse({ type: InventoryOrderDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  order(@Param() { direction, id }: InventoryOrderParamDto, @Req() req: ApiRequest) {
    requireOrderAction(req, direction, 'view');
    return this.inventory.readOrder(direction, id);
  }

  @Post('orders/:direction')
  @RequirePermission([inbound.create, outbound.create])
  @ApiOperation({ operationId: 'createInventoryOrder', summary: '保存出入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  create(
    @Param() { direction }: InventoryDirectionDto,
    @Body() body: CreateInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.createDraft(direction, body, commandContext(req, direction, 'create'));
  }

  @Patch('orders/:direction/:id')
  @RequirePermission([inbound.update, outbound.update])
  @ApiOperation({ operationId: 'updateInventoryOrder', summary: '编辑出入库草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  update(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Body() body: UpdateInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.updateDraft(
      direction,
      id,
      body,
      commandContext(req, direction, 'update'),
    );
  }

  @Post('orders/:direction/:id/actions/confirm')
  @RequirePermission([inbound.confirm, outbound.confirm])
  @ApiOperation({ operationId: 'confirmInventoryOrder', summary: '确认整单并记账' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  confirm(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Body() body: InventoryVersionDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.confirmOrder(
      direction,
      id,
      body,
      commandContext(req, direction, 'confirm'),
    );
  }

  @Post('orders/:direction/:id/actions/cancel')
  @RequirePermission([inbound.cancel, outbound.cancel])
  @ApiOperation({ operationId: 'cancelInventoryOrder', summary: '取消待确认草稿' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  @HttpCode(200)
  cancel(
    @Param() { direction, id }: InventoryOrderParamDto,
    @Body() body: CancelInventoryOrderDto,
    @Req() req: ApiRequest,
  ) {
    return this.inventory.cancelOrder(
      direction,
      id,
      body,
      commandContext(req, direction, 'cancel'),
    );
  }
}
