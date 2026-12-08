import { materialAllocationPermissions } from '@mes/contracts/inventory';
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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { InventoryCommandResultDto } from '../../presentation/http/inventory-result.dto.js';
import { MaterialAllocationRepository } from '../application/material-allocation.repository.js';
import {
  AllocateMaterialDto,
  AllocateMaterialResultDto,
  MaterialAllocationDemandPageDto,
  MaterialAllocationDemandQueryDto,
  MaterialAllocationIdDto,
  MaterialAllocationQueryDto,
  MaterialAllocationRowsPageDto,
  MaterialAllocationTaskPageDto,
  MaterialAllocationTaskQueryDto,
  ReleaseMaterialAllocationDto,
} from './material-allocation.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '同一账号可在至少 12 小时内以相同标识及请求内容重试。',
  schema: { type: 'string', maxLength: 150 },
};

function commandContext(actorId: string, request: ApiRequest) {
  const keys = request.headersDistinct['idempotency-key'];
  return {
    actorId,
    requestId: request.requestId!,
    key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
  };
}

@ApiTags('material-allocations')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@Controller('inventory/material-allocations')
export class MaterialAllocationController {
  constructor(private readonly allocations: MaterialAllocationRepository) {}

  @Get('tasks')
  @RequirePermission(materialAllocationPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryMaterialAllocationTasks',
    summary: '按任务查询库存分配和待分配需求',
  })
  @ApiOkResponse({ type: MaterialAllocationTaskPageDto })
  listTasks(@Query() query: MaterialAllocationTaskQueryDto) {
    return this.allocations.listTasks(query);
  }

  @Get('demands')
  @RequirePermission(materialAllocationPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryMaterialAllocationDemands',
    summary: '查询所选任务的待领和已分配物料需求',
  })
  @ApiOkResponse({ type: MaterialAllocationDemandPageDto })
  listDemands(@Query() query: MaterialAllocationDemandQueryDto) {
    return this.allocations.listDemands(query);
  }

  @Get()
  @RequirePermission(materialAllocationPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryMaterialAllocations',
    summary: '查询所选任务的物料分配及关联领料单',
  })
  @ApiOkResponse({ type: MaterialAllocationRowsPageDto })
  listAllocations(@Query() query: MaterialAllocationQueryDto) {
    return this.allocations.listAllocations(query);
  }

  @Post()
  @RequirePermission(materialAllocationPermissions.allocate)
  @ApiOperation({
    operationId: 'allocateInventoryMaterial',
    summary: '为任务需求按库存批次分配物料',
  })
  @ApiCreatedResponse({ type: AllocateMaterialResultDto })
  @ApiHeader(idempotencyHeader)
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  allocate(
    @Body() input: AllocateMaterialDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.allocations.allocate(input, commandContext(actorId, request));
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(materialAllocationPermissions.release)
  @ApiOperation({
    operationId: 'releaseInventoryMaterialAllocation',
    summary: '整笔释放尚未制领料单的分配',
  })
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiHeader(idempotencyHeader)
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  release(
    @Param() { id }: MaterialAllocationIdDto,
    @Body() input: ReleaseMaterialAllocationDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.allocations.release(id, input, commandContext(actorId, request));
  }
}
