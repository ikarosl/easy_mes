import { Body, Controller, Param, Patch, Post } from '@nestjs/common';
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
import { productErrorCodes } from '../../../domain/product.js';
import {
  CatalogIdParamDto,
  ProductStatusUpdateDto,
} from '../../../presentation/http/catalog.dto.js';
import { MaterialService } from '../../application/material.service.js';
import {
  materialErrorCodes,
  materialPermissions,
  materialVariantPermissions,
} from '../../domain/material.js';
import {
  CreateMaterialVariantDto,
  MaterialVariantDto,
  UpdateMaterialVariantSpecificationDto,
} from './material.dto.js';

@ApiTags('material-variants')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@ApiPayloadTooLargeResponse({ type: ApiErrorDto })
@Controller('product/material-variants')
export class MaterialVariantController {
  constructor(private readonly materials: MaterialService) {}

  @Post()
  @RequirePermission(materialVariantPermissions.create)
  @ApiOperation({ operationId: 'createMaterialVariant', summary: '新增指定物料的一个版本' })
  @ApiCreatedResponse({ type: MaterialVariantDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: materialErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateMaterialVariantDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<MaterialVariantDto> {
    return this.materials.createVariant(body, actor);
  }

  @Patch(':id/specification')
  @RequirePermission(materialPermissions.update)
  @ApiOperation({
    operationId: 'setMaterialVariantSpecification',
    summary: '保存物料版本的规格书关联',
  })
  @ApiOkResponse({ type: MaterialVariantDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: materialErrorCodes.variantNotFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  setSpecification(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateMaterialVariantSpecificationDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<MaterialVariantDto> {
    return this.materials.setVariantSpecification(id, body, actor);
  }

  @Patch(':id/status')
  @RequirePermission(materialVariantPermissions.changeStatus)
  @ApiOperation({ operationId: 'setMaterialVariantStatus', summary: '启用或停用物料版本' })
  @ApiOkResponse({ type: MaterialVariantDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: materialErrorCodes.variantNotFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: productErrorCodes.concurrentModification })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<MaterialVariantDto> {
    return this.materials.setVariantStatus(id, body, actorId);
  }
}
