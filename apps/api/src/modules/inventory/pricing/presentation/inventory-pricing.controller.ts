import { batchPricingPermissions } from '@mes/contracts/inventory';
import { Body, Controller, Get, Param, Patch, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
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
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { InventoryPageQueryDto } from '../../presentation/http/inventory.dto.js';
import { InventoryPricingRepository } from '../application/inventory-pricing.repository.js';
import {
  BatchPricingUpdateResultDto,
  InventoryBatchPricingDto,
  PurchaseLineInventoryReconciliationDto,
  PurchaseStockPricePageDto,
  ReconciliationBatchPageDto,
} from './inventory-pricing-result.dto.js';
import {
  InventoryBatchPricingSearchDto,
  InventoryPurchaseLineParamDto,
  PricingBatchParamDto,
  PurchasePricingOptionsQueryDto,
  UpdateInventoryBatchPricingDto,
} from './inventory-pricing.dto.js';

@ApiTags('inventory-pricing')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller()
export class InventoryPricingController {
  constructor(private readonly pricing: InventoryPricingRepository) {}

  @Get('inventory/batches/:batchId/pricing')
  @RequirePermission(batchPricingPermissions.view)
  @ApiOperation({ operationId: 'getInventoryBatchPricing', summary: '查看物料批次的两个候选单价' })
  @ApiOkResponse({ type: InventoryBatchPricingDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getBatchPricing(@Param() { batchId }: PricingBatchParamDto) {
    return this.pricing.getBatchPricing(batchId);
  }

  @Get('inventory/batch-pricing/purchase-lines')
  @RequirePermission(batchPricingPermissions.view)
  @ApiOperation({
    operationId: 'listInventoryBatchPurchaseLineOptions',
    summary: '按物料版本查找取价采购行',
  })
  @ApiOkResponse({ type: PurchaseStockPricePageDto })
  listPurchaseLineOptions(@Query() query: PurchasePricingOptionsQueryDto) {
    return this.pricing.listPurchaseLineOptions(query);
  }

  @Patch('inventory/batches/:batchId/pricing')
  @RequirePermission(batchPricingPermissions.update)
  @ApiOperation({
    operationId: 'updateInventoryBatchPricing',
    summary: '维护物料批次的单价和取价来源',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: '同一账号可在至少 12 小时内用相同标识、批次和请求内容重试。',
    schema: { type: 'string', maxLength: 150 },
  })
  @ApiOkResponse({ type: BatchPricingUpdateResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  updateBatchPricing(
    @Param() { batchId }: PricingBatchParamDto,
    @Body() body: UpdateInventoryBatchPricingDto,
    @CurrentActorId() actorId: string,
    @Req() req: ApiRequest,
  ) {
    const keys = req.headersDistinct['idempotency-key'];
    return this.pricing.updateBatchPricing(batchId, body, {
      actorId,
      requestId: req.requestId!,
      key: readIdempotencyKey(keys?.length === 1 ? keys[0] : keys),
    });
  }

  @Get('procurement/purchase-order-lines/:purchaseOrderLineId/inventory-reconciliation')
  @RequirePermission(batchPricingPermissions.view)
  @ApiOperation({
    operationId: 'getPurchaseLineInventoryReconciliation',
    summary: '核对采购行的累计入库及关联批次',
  })
  @ApiOkResponse({ type: PurchaseLineInventoryReconciliationDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  getPurchaseLineReconciliation(
    @Param() { purchaseOrderLineId }: InventoryPurchaseLineParamDto,
    @Query() query: InventoryPageQueryDto,
  ) {
    return this.pricing.getPurchaseLineReconciliation(purchaseOrderLineId, query);
  }

  @Get('procurement/purchase-order-lines/:purchaseOrderLineId/inventory-batch-options')
  @RequirePermission(batchPricingPermissions.view)
  @ApiOperation({
    operationId: 'listPurchaseLineInventoryBatchOptions',
    summary: '查找采购行可补关联的历史批次',
  })
  @ApiOkResponse({ type: ReconciliationBatchPageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listCandidateBatches(
    @Param() { purchaseOrderLineId }: InventoryPurchaseLineParamDto,
    @Query() query: InventoryBatchPricingSearchDto,
  ) {
    return this.pricing.listCandidateBatches(purchaseOrderLineId, query);
  }
}
