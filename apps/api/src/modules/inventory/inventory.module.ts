import { Module } from '@nestjs/common';
import { listOutstandingMaterialDemands } from '../production/public.js';
import { IdentityModule } from '../identity/public.js';
import { correctStockLine } from './infrastructure/stock-line-correction.js';
import { updateBatchDetails } from './infrastructure/update-batch-details.js';
import { updateBatchStatus } from './infrastructure/update-batch-status.js';
import { updateBatchSupplier } from './infrastructure/update-batch-supplier.js';
import { listBatchHistory } from './infrastructure/queries/batch-history.js';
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
import {
  createShipmentOutbound,
  updateShipmentOutbound,
} from './shipment-outbound/infrastructure/shipment-outbound-write.js';
import { ShipmentController } from './shipments/presentation/shipment.controller.js';
import { ShipmentRepository } from './shipments/application/shipment.repository.js';
import {
  listShipmentTasks,
  listShipments,
  listUnlinkedShipments,
  listShipmentOutbounds,
} from './shipments/infrastructure/queries/shipment-queries.js';
import {
  createShipment,
  updateShipment,
  linkShipment,
} from './shipments/infrastructure/shipment-write.js';
import { InventoryMaterialAllocationModule } from './allocation/inventory-material-allocation.module.js';
import { StorageLocationRepository } from './storage-locations/application/storage-location.repository.js';
import { MysqlStorageLocationRepository } from './storage-locations/infrastructure/mysql-storage-location.repository.js';
import { StorageLocationController } from './storage-locations/presentation/storage-location.controller.js';

const inventoryRepository = {
  createShipmentOutbound,
  updateShipmentOutbound,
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
  listBatchHistory,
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

const shipments = {
  listTasks: listShipmentTasks,
  list: listShipments,
  listUnlinked: listUnlinkedShipments,
  listOutbounds: listShipmentOutbounds,
  create: createShipment,
  update: updateShipment,
  link: linkShipment,
} satisfies ShipmentRepository;

@Module({
  imports: [IdentityModule, InventoryMaterialAllocationModule, ProductionStockModule],
  controllers: [InventoryController, ShipmentController, StorageLocationController],
  providers: [
    { provide: InventoryRepository, useValue: inventoryRepository },
    { provide: ShipmentRepository, useValue: shipments },
    { provide: StorageLocationRepository, useClass: MysqlStorageLocationRepository },
  ],
})
export class InventoryModule {}
