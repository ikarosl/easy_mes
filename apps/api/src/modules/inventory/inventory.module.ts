import { Module } from '@nestjs/common';
import { InventoryRepository } from './application/inventory.repository.js';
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
  createStockDraft,
  updateStockDraft,
} from './infrastructure/stock-write.js';
import { InventoryController } from './presentation/http/inventory.controller.js';

const inventoryRepository = {
  listBalances,
  listBatches,
  listItemOptions,
  listOrders,
  listTransactions,
  readOrder,
  createDraft: createStockDraft,
  updateDraft: updateStockDraft,
  confirmOrder: confirmStockOrder,
  cancelOrder: cancelStockOrder,
} satisfies InventoryRepository;

@Module({
  controllers: [InventoryController],
  providers: [{ provide: InventoryRepository, useValue: inventoryRepository }],
})
export class InventoryModule {}
