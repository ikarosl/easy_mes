import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/public.js';
import { PurchaseOrderRepository } from './application/ports/purchase-order.repository.js';
import { SupplierRepository } from './application/ports/supplier.repository.js';
import { PurchaseOrderService } from './application/purchase-order.service.js';
import { SupplierService } from './application/supplier.service.js';
import { MysqlPurchaseOrderRepository } from './infrastructure/mysql-purchase-order.repository.js';
import { MysqlSupplierRepository } from './infrastructure/mysql-supplier.repository.js';
import { PurchaseOrderController } from './presentation/http/purchase-order.controller.js';
import { SupplierController } from './presentation/http/supplier.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [SupplierController, PurchaseOrderController],
  providers: [
    PurchaseOrderService,
    SupplierService,
    { provide: PurchaseOrderRepository, useClass: MysqlPurchaseOrderRepository },
    { provide: SupplierRepository, useClass: MysqlSupplierRepository },
  ],
})
export class ProcurementModule {}
