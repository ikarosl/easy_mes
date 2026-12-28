import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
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
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { ProductEditor } from '../../application/ports/product.repository.js';
import { ProductBomService } from '../../application/product-bom.service.js';
import { ProductService } from '../../application/product.service.js';
import { productErrorCodes, productPermissions } from '../../domain/product.js';
import {
  CatalogIdParamDto,
  CatalogStatusResultDto,
  ProductStatusUpdateDto,
} from './catalog.dto.js';
import {
  ProductBomDto,
  SavedProductBomDto,
  ProductBomMaterialOptionPageDto,
  ProductBomMaterialOptionsQueryDto,
  UpdateProductBomDto,
} from './product-bom.dto.js';
import {
  CreateProductDto,
  ProductDto,
  SavedProductDto,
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
  constructor(
    private readonly productService: ProductService,
    private readonly bomService: ProductBomService,
  ) {}

  @Get()
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'listProducts', summary: '查询产品列表' })
  @ApiOkResponse({ type: ProductPageDto })
  list(@Query() query: ProductListQueryDto): Promise<ProductPageDto> {
    return this.productService.listProducts(query);
  }

  @Get('bom-material-options')
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'listBomMaterialOptions', summary: '查询 BOM 物料候选' })
  @ApiOkResponse({ type: ProductBomMaterialOptionPageDto })
  listBomMaterialOptions(
    @Query() query: ProductBomMaterialOptionsQueryDto,
  ): Promise<ProductBomMaterialOptionPageDto> {
    return this.bomService.listBomMaterialOptions({ ...query, includeSpecs: true });
  }

  @Get(':id')
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'getProduct', summary: '查询产品详情' })
  @ApiOkResponse({ type: ProductDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  get(@Param() { id }: CatalogIdParamDto): Promise<ProductDto> {
    return this.productService.getProduct(id);
  }

  @Get(':id/bom')
  @RequirePermission(productPermissions.view)
  @ApiOperation({ operationId: 'getProductBom', summary: '查看产品 BOM' })
  @ApiOkResponse({ type: ProductBomDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  getBom(@Param() { id }: CatalogIdParamDto): Promise<ProductBomDto> {
    return this.bomService.getProductBom(id, { includeSpecs: true });
  }

  @Put(':id/bom')
  @RequirePermission(productPermissions.update)
  @ApiOperation({ operationId: 'updateProductBom', summary: '保存整份产品 BOM' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: '同一账号使用原标识、产品 ID 和完整请求体重试时，12 小时内可重获首次保存结果。',
    schema: { type: 'string', minLength: 1, maxLength: 150 },
  })
  @ApiOkResponse({ type: SavedProductBomDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: `${productErrorCodes.concurrentModification} 或 IDEMPOTENCY_CONFLICT`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({
    type: ApiErrorDto,
    description: 'IDEMPOTENCY_STORAGE_RETRYABLE',
  })
  updateBom(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateProductBomDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ): Promise<SavedProductBomDto> {
    const keys = request.headersDistinct['idempotency-key'];
    const key =
      keys === undefined ? undefined : readIdempotencyKey(keys.length === 1 ? keys[0] : keys);
    return this.bomService.updateProductBom(id, body, {
      actorId,
      key,
      requestId: request.requestId ?? randomUUID(),
    });
  }

  @Post()
  @RequirePermission(productPermissions.create)
  @ApiOperation({ operationId: 'createProduct', summary: '新增产品' })
  @ApiCreatedResponse({ type: SavedProductDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.categoryNotFound })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateProductDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<SavedProductDto> {
    return this.productService.createProduct(body, actor);
  }

  @Patch(':id')
  @RequirePermission(productPermissions.update)
  @ApiOperation({ operationId: 'updateProduct', summary: '编辑产品' })
  @ApiOkResponse({ type: SavedProductDto })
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
  ): Promise<SavedProductDto> {
    return this.productService.updateProduct(id, body, actor);
  }

  @Patch(':id/status')
  @RequirePermission(productPermissions.changeStatus)
  @ApiOperation({ operationId: 'setProductStatus', summary: '启用或停用产品' })
  @ApiOkResponse({ type: CatalogStatusResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: productErrorCodes.notFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: productErrorCodes.concurrentModification })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<CatalogStatusResultDto> {
    return this.productService.setProductStatus(id, body, actorId);
  }
}
