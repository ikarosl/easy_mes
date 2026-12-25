import {
  storageLocationOptionPermissions,
  storageLocationPermissions,
} from '@mes/contracts/inventory';
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { InventoryOrderIdDto } from '../../presentation/http/inventory.dto.js';
import { InventoryCommandResultDto } from '../../presentation/http/inventory-result.dto.js';
import { StorageLocationRepository } from '../application/storage-location.repository.js';
import {
  CreateStorageLocationDto,
  StorageLocationOptionPageDto,
  StorageLocationOptionQueryDto,
  StorageLocationPageDto,
  StorageLocationQueryDto,
  UpdateStorageLocationDto,
} from './storage-location.dto.js';

@ApiTags('storage-locations')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('inventory/storage-locations')
export class StorageLocationController {
  constructor(private readonly locations: StorageLocationRepository) {}

  @Get()
  @RequirePermission(storageLocationPermissions.manage)
  @ApiOperation({ operationId: 'listStorageLocations', summary: '按名称和启用状态查询库位' })
  @ApiOkResponse({ type: StorageLocationPageDto })
  list(@Query() query: StorageLocationQueryDto): Promise<StorageLocationPageDto> {
    return this.locations.list(query);
  }

  @Get('options')
  @RequirePermission(storageLocationOptionPermissions)
  @ApiOperation({ operationId: 'listStorageLocationOptions', summary: '分页查询已启用的库位名称' })
  @ApiOkResponse({ type: StorageLocationOptionPageDto })
  async options(
    @Query() query: StorageLocationOptionQueryDto,
  ): Promise<StorageLocationOptionPageDto> {
    const page = await this.locations.list({ ...query, enabled: true });
    return { ...page, items: page.items.map((location) => location.name) };
  }

  @Post()
  @RequirePermission(storageLocationPermissions.manage)
  @ApiOperation({ operationId: 'createStorageLocation', summary: '新增库位' })
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  create(
    @Body() input: CreateStorageLocationDto,
    @CurrentActorId() actorId: string,
  ): Promise<InventoryCommandResultDto> {
    return this.locations.create(input, actorId);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermission(storageLocationPermissions.manage)
  @ApiOperation({ operationId: 'updateStorageLocation', summary: '修改库位名称或启用状态' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: InventoryOrderIdDto,
    @Body() input: UpdateStorageLocationDto,
    @CurrentActorId() actorId: string,
  ): Promise<void> {
    return this.locations.update(id, input, actorId);
  }
}
