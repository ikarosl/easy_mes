import { Module } from '@nestjs/common';
import { InventoryPricingRepository } from './application/inventory-pricing.repository.js';
import {
  getBatchPricing,
  getPurchaseLineReconciliation,
  listCandidateBatches,
  listPurchaseLineOptions,
} from './infrastructure/queries/read-inventory-pricing.js';
import { updateBatchPricing } from './infrastructure/update-inventory-pricing.js';
import { InventoryPricingController } from './presentation/inventory-pricing.controller.js';

const pricingRepository = {
  getBatchPricing,
  listPurchaseLineOptions,
  getPurchaseLineReconciliation,
  listCandidateBatches,
  updateBatchPricing,
} satisfies InventoryPricingRepository;

@Module({
  controllers: [InventoryPricingController],
  providers: [{ provide: InventoryPricingRepository, useValue: pricingRepository }],
})
export class InventoryPricingModule {}
