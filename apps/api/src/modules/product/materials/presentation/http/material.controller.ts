import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import type { ProductEditor } from '../../../application/ports/product.repository.js';
import { productErrorCodes, productPermissions } from '../../../domain/product.js';
import {
  CatalogIdParamDto,
  CatalogStatusResultDto,
  ProductStatusUpdateDto,
} from '../../../presentation/http/catalog.dto.js';
import { MaterialService } from '../../application/material.service.js';
import { materialErrorCodes, materialPermissions } from '../../domain/material.js';
import {
  CreateMaterialDto,
  MaterialDto,
  SavedMaterialDto,
  MaterialListQueryDto,
  MaterialPageDto,
  UpdateMaterialDto,
} from './material.dto.js';

const materialReadPermissions = [materialPermissions.view, productPermissions.view] as const;

@ApiTags('materials')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('product/materials')
export class MaterialController {
  constructor(private readonly materials: MaterialService) {}

  @Get()
  @RequirePermission(materialReadPermissions)
  @ApiOperation({ operationId: 'listMaterials', summary: '查询物料列表' })
  @ApiOkResponse({ type: MaterialPageDto })
  list(@Query() query: MaterialListQueryDto): Promise<MaterialPageDto> {
    return this.materials.list(query);
  }

  @Get(':id')
  @RequirePermission(materialReadPermissions)
  @ApiOperation({ operationId: 'getMaterial', summary: '查询物料详情' })
  @ApiOkResponse({ type: MaterialDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: materialErrorCodes.notFound })
  get(@Param() { id }: CatalogIdParamDto): Promise<MaterialDto> {
    return this.materials.get(id);
  }

  @Post()
  @RequirePermission(materialPermissions.create)
  @ApiOperation({
    operationId: 'createMaterial',
    summary: '新增物料',
    description: '关联规格书需要关联文件权限。',
  })
  @ApiCreatedResponse({ type: SavedMaterialDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateMaterialDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<SavedMaterialDto> {
    return this.materials.create(body, actor);
  }

  @Patch(':id')
  @RequirePermission(materialPermissions.update)
  @ApiOperation({ operationId: 'updateMaterial', summary: '编辑物料' })
  @ApiOkResponse({ type: SavedMaterialDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateMaterialDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<SavedMaterialDto> {
    return this.materials.update(id, body, actor);
  }

  @Patch(':id/status')
  @RequirePermission(materialPermissions.changeStatus)
  @ApiOperation({ operationId: 'setMaterialStatus', summary: '启用或停用物料' })
  @ApiOkResponse({ type: CatalogStatusResultDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: productErrorCodes.concurrentModification })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: materialErrorCodes.notFound })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<CatalogStatusResultDto> {
    return this.materials.setStatus(id, body, actorId);
  }
}
