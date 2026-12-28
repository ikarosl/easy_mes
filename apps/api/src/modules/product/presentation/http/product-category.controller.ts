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
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { ProductService } from '../../application/product.service.js';
import {
  productCategoryPermissions,
  productErrorCodes,
  productPermissions,
} from '../../domain/product.js';
import { materialPermissions } from '../../materials/domain/material.js';
import {
  CatalogIdParamDto,
  CatalogStatusResultDto,
  ProductStatusUpdateDto,
} from './catalog.dto.js';
import {
  CreateProductCategoryDto,
  ProductCategoryDetailDto,
  SavedProductCategoryDto,
  ProductCategoryOptionPageDto,
  ProductCategoryOptionsQueryDto,
  ProductCategoryPageDto,
  ProductCategoryQueryDto,
  UpdateProductCategoryDto,
} from './product-category.dto.js';

@ApiTags('product-categories')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('product/categories')
export class ProductCategoryController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @RequirePermission(productCategoryPermissions.view)
  @ApiOperation({ operationId: 'listProductCategories', summary: '查询分类列表' })
  @ApiOkResponse({ type: ProductCategoryPageDto })
  list(@Query() query: ProductCategoryQueryDto): Promise<ProductCategoryPageDto> {
    return this.productService.listCategories(query);
  }

  @Get('options')
  @RequirePermission([
    productCategoryPermissions.view,
    productPermissions.view,
    materialPermissions.view,
  ])
  @ApiOperation({
    operationId: 'listProductCategoryOptions',
    summary: '分页查询分类选项',
    description:
      '需要产品、物料或分类查看权限。未指定对象类型时返回产品分类。未指定状态时包含已启用和已停用的分类。',
  })
  @ApiOkResponse({ type: ProductCategoryOptionPageDto })
  listOptions(
    @Query() query: ProductCategoryOptionsQueryDto,
  ): Promise<ProductCategoryOptionPageDto> {
    return this.productService.listCategoryOptions(query);
  }

  @Get(':id')
  @RequirePermission(productCategoryPermissions.view)
  @ApiOperation({ operationId: 'getProductCategory', summary: '查询分类详情' })
  @ApiOkResponse({ type: ProductCategoryDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  get(@Param() { id }: CatalogIdParamDto): Promise<ProductCategoryDetailDto> {
    return this.productService.getCategory(id);
  }

  @Post()
  @RequirePermission(productCategoryPermissions.create)
  @ApiOperation({ operationId: 'createProductCategory', summary: '新增分类' })
  @ApiCreatedResponse({ type: SavedProductCategoryDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateProductCategoryDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedProductCategoryDto> {
    return this.productService.createCategory(body, actorId);
  }

  @Patch(':id')
  @RequirePermission(productCategoryPermissions.update)
  @ApiOperation({
    operationId: 'updateProductCategory',
    summary: '编辑分类',
    description: '修改对象类型时，分类不能关联产品、物料、上级或下级分类。停用的关联也计入。',
  })
  @ApiOkResponse({ type: SavedProductCategoryDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateProductCategoryDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedProductCategoryDto> {
    return this.productService.updateCategory(id, body, actorId);
  }

  @Patch(':id/status')
  @RequirePermission(productCategoryPermissions.changeStatus)
  @ApiOperation({ operationId: 'setProductCategoryStatus', summary: '启用或停用分类' })
  @ApiOkResponse({ type: CatalogStatusResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: productErrorCodes.concurrentModification })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<CatalogStatusResultDto> {
    return this.productService.setCategoryStatus(id, body, actorId);
  }
}
