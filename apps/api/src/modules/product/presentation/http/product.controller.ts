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
} from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { ProductEditor } from '../../application/ports/product.repository.js';
import { ProductService } from '../../application/product.service.js';
import { productErrorCodes, productPermissions } from '../../domain/product.js';
import { CatalogIdParamDto, ProductStatusUpdateDto } from './catalog.dto.js';
import {
  CreateProductDto,
  ProductDto,
  ProductListQueryDto,
  ProductPageDto,
  UpdateProductDto,
} from './product.dto.js';

@ApiTags('products')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('product/products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'listProducts', summary: '查询成品列表' })
  @ApiOkResponse({ type: ProductPageDto })
  list(@Query() query: ProductListQueryDto): Promise<ProductPageDto> {
    return this.productService.listProducts(query);
  }

  @Get(':id')
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'getProduct', summary: '查询成品详情' })
  @ApiOkResponse({ type: ProductDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  get(@Param() { id }: CatalogIdParamDto): Promise<ProductDto> {
    return this.productService.getProduct(id);
  }

  @Post()
  @RequirePermission(productPermissions.create)
  @ApiOperation({ operationId: 'createProduct', summary: '新增成品' })
  @ApiCreatedResponse({ type: ProductDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateProductDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<ProductDto> {
    return this.productService.createProduct(body, actor);
  }

  @Patch(':id')
  @RequirePermission(productPermissions.update)
  @ApiOperation({ operationId: 'updateProduct', summary: '编辑成品' })
  @ApiOkResponse({ type: ProductDto })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: `${productErrorCodes.notFound} 或 ${productErrorCodes.categoryNotFound}`,
  })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateProductDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<ProductDto> {
    return this.productService.updateProduct(id, body, actor);
  }

  @Patch(':id/status')
  @RequirePermission(productPermissions.changeStatus)
  @ApiOperation({ operationId: 'setProductStatus', summary: '启用或停用成品' })
  @ApiOkResponse({ type: ProductDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: productErrorCodes.concurrentModification })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<ProductDto> {
    return this.productService.setProductStatus(id, body, actorId);
  }
}
