import {
  shipmentOutboundPermissions as outbound,
  shipmentPermissions as shipment,
} from '@mes/contracts/inventory';
import { taskPermissions } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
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
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { IdentityService } from '../../../identity/public.js';
import { InventoryOrderIdDto } from '../../presentation/http/inventory.dto.js';
import { InventoryCommandResultDto } from '../../presentation/http/inventory-result.dto.js';
import { ShipmentRepository } from '../application/shipment.repository.js';
import {
  CreateShipmentDto,
  UpdateShipmentDto,
  LinkShipmentDto,
  ShipmentPageDto,
  ShipmentSearchDto,
  ShipmentOptionSearchDto,
  ShipmentOptionPageDto,
  ShipmentTaskSearchDto,
  ShipmentTaskPageDto,
  ShipmentOutboundSearchDto,
  ShipmentOutboundOptionPageDto,
} from './shipment.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '相同账号、路径及内容可重试原请求至少 12 小时。',
  schema: { type: 'string' as const, maxLength: 150 },
};
function taskReader(request: ApiRequest) {
  const actor = request.principal;
  if (
    !actor ||
    !permissionMatches(actor.permissions, taskPermissions.view) ||
    !permissionMatches(actor.permissions, shipment.view)
  )
    throw new ForbiddenException();
  return actor;
}
function commandContext(request: ApiRequest) {
  const actor = request.principal;
  if (!actor) throw new ForbiddenException();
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
@ApiNotFoundResponse({ type: ApiErrorDto })
@Controller('inventory')
export class ShipmentController {
  constructor(
    private readonly shipments: ShipmentRepository,
    private readonly identity: IdentityService,
  ) {}

  @Get('shipment-task-options')
  @RequirePermission(outbound.create)
  @ApiOperation({ operationId: 'listShipmentTaskOptions', summary: '查询可办理发货出库的任务' })
  @ApiOkResponse({ type: ShipmentTaskPageDto })
  tasks(@Query() query: ShipmentTaskSearchDto) {
    return this.shipments.listTasks(query);
  }

  @Get('unlinked-shipments')
  @RequirePermission(shipment.link)
  @ApiOperation({ operationId: 'listUnlinkedShipments', summary: '仓库按任务选择待关联的发货单' })
  @ApiOkResponse({ type: ShipmentOptionPageDto })
  unlinked(@Query() query: ShipmentOptionSearchDto, @Req() request: ApiRequest) {
    if (
      !request.principal ||
      !permissionMatches(request.principal.permissions, [outbound.view, outbound.create])
    )
      throw new ForbiddenException();
    return this.shipments.listUnlinked(query);
  }

  @Get('unlinked-shipment-outbounds')
  @RequirePermission(shipment.link)
  @ApiOperation({
    operationId: 'listUnlinkedShipmentOutbounds',
    summary: '登记发货时选择已确认且待关联的发货出库单',
  })
  @ApiOkResponse({ type: ShipmentOutboundOptionPageDto })
  outbounds(@Query() query: ShipmentOutboundSearchDto, @Req() request: ApiRequest) {
    return this.shipments.listOutbounds(query, taskReader(request));
  }

  @Get('shipments')
  @RequirePermission(shipment.view)
  @ApiOperation({ operationId: 'listShipments', summary: '查询任务发货记录和累计数量' })
  @ApiOkResponse({ type: ShipmentPageDto })
  async list(@Query() query: ShipmentSearchDto, @Req() request: ApiRequest) {
    const page = await this.shipments.list(query, taskReader(request));
    const actors = await this.identity.findUserOptions(
      page.items.flatMap((row) => (row.linkedBy ? [row.createdBy, row.linkedBy] : [row.createdBy])),
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        createdByName: actors.get(row.createdBy)?.displayName ?? null,
        linkedByName: row.linkedBy ? (actors.get(row.linkedBy)?.displayName ?? null) : null,
      })),
    };
  }

  @Post('shipments')
  @RequirePermission(shipment.create)
  @ApiOperation({
    operationId: 'createShipment',
    summary: '登记发货，可同时关联已确认的发货出库单',
  })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  create(@Body() input: CreateShipmentDto, @Req() request: ApiRequest) {
    const actor = taskReader(request);
    if (input.outboundId !== undefined && !permissionMatches(actor.permissions, shipment.link))
      throw new ForbiddenException();
    return this.shipments.create(input, commandContext(request));
  }

  @Put('shipments/:id')
  @RequirePermission(shipment.update)
  @ApiOperation({
    operationId: 'updateShipment',
    summary: '编辑发货记录及快递信息，已关联时不能修改发货数量',
  })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: UpdateShipmentDto,
    @Req() request: ApiRequest,
  ) {
    taskReader(request);
    return this.shipments.update(id, input, commandContext(request));
  }

  @Post('shipments/:id/link')
  @HttpCode(200)
  @RequirePermission(shipment.link)
  @ApiOperation({ operationId: 'linkShipment', summary: '关联已确认的发货出库单' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  link(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: LinkShipmentDto,
    @Req() request: ApiRequest,
  ) {
    if (!request.principal || !permissionMatches(request.principal.permissions, outbound.view))
      taskReader(request);
    return this.shipments.link(id, input, commandContext(request));
  }
}
