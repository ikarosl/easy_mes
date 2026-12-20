import { Module } from '@nestjs/common';
import { listOutstandingMaterialDemands } from '../production/public.js';
import { IdentityModule } from '../identity/public.js';
import { correctStockLine } from './infrastructure/stock-line-correction.js';
import { updateBatchDetails } from './infrastructure/update-batch-details.js';
import { updateBatchStatus } from './infrastructure/update-batch-status.js';
import { updateBatchSupplier } from './infrastructure/update-batch-supplier.js';
import { listPurchaseDraftSources } from './infrastructure/queries/purchase-source-options.js';
import { InventoryRepository } from './application/inventory.repository.js';
import {
  listPurchaseInboundRecords,
  listPurchaseInboundSources,
} from './infrastructure/queries/purchase-inbound-sources.js';
import {
  listBalances,
  listBatches,
  listItemOptions,
  listLineCorrections,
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
import { confirmOutputInbound } from './output-inbound/infrastructure/confirm-output-inbound.js';
import { listOutputInboundCandidates } from './output-inbound/infrastructure/queries/output-candidates.js';
import { ProductionStockModule } from './production-stock/production-stock.module.js';
import { InventoryMaterialAllocationModule } from './allocation/inventory-material-allocation.module.js';

const inventoryRepository = {
  listOutputInboundCandidates,
  confirmOutputInbound,
  updateBatchSupplier,
  updateBatchDetails,
  updateBatchStatus,
  listPurchaseDraftSources,
  listLineCorrections,
  correctLine: correctStockLine,
  listBalances,
  listMaterialDemands: listOutstandingMaterialDemands,
  listBatches,
  listItemOptions,
  listOrders,
  listPurchaseInboundRecords,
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
  imports: [IdentityModule, InventoryMaterialAllocationModule, ProductionStockModule],
  controllers: [InventoryController],
  providers: [{ provide: InventoryRepository, useValue: inventoryRepository }],
})
export class InventoryModule {}
