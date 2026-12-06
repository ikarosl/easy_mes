import { Module } from '@nestjs/common';
import { listOutstandingMaterialDemands } from '../production/public.js';
import { InventoryRepository } from './application/inventory.repository.js';
import { listPurchaseInboundSources } from './infrastructure/queries/purchase-inbound-sources.js';
import {
  listBalances,
  listBatches,
  listItemOptions,
  listOrders,
  listTransactions,
  readOrder,
} from './infrastructure/queries/stock-queries.js';
import {
  cancelStockOrder,
  confirmStockOrder,
  createPurchaseInboundDraft,
  createStockDraft,
  updatePurchaseInboundDraft,
  updateStockDraft,
} from './infrastructure/stock-write.js';
import { InventoryController } from './presentation/http/inventory.controller.js';

const inventoryRepository = {
  listBalances,
  listMaterialDemands: listOutstandingMaterialDemands,
  listBatches,
  listItemOptions,
  listOrders,
  listPurchaseInboundSources,
  listTransactions,
  readOrder,
  createDraft: createStockDraft,
  createPurchaseInboundDraft,
  updateDraft: updateStockDraft,
  updatePurchaseInboundDraft,
  confirmOrder: confirmStockOrder,
  cancelOrder: cancelStockOrder,
} satisfies InventoryRepository;

@Module({
  controllers: [InventoryController],
  providers: [{ provide: InventoryRepository, useValue: inventoryRepository }],
})
export class InventoryModule {}
