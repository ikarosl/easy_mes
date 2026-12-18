import { closePool } from '@mes/database';
import { Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { IdempotencyCleanupService } from './common/idempotency/idempotency-cleanup.service.js';
import { PermissionGuard } from './common/security/permission.guard.js';
import { ApiLogger } from './infrastructure/api-logger.js';
import { HealthCheckService } from './infrastructure/health/health-check.service.js';
import { AttachmentModule } from './modules/attachment/public.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { ProcurementModule } from './modules/procurement/procurement.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { InventoryPricingModule } from './modules/inventory/pricing/inventory-pricing.module.js';
import { ReceiptModule } from './modules/procurement/receipts/receipt.module.js';
import { PurchaseInspectionModule } from './modules/procurement/inspection/purchase-inspection.module.js';
import { ProductModule } from './modules/product/product.module.js';
import { ProductionModule } from './modules/production/production.module.js';
import { HealthController } from './presentation/http/health.controller.js';

@Module({
  imports: [
    IdentityModule,
    AttachmentModule,
    ProcurementModule,
    ReceiptModule,
    InventoryModule,
    InventoryPricingModule,
    PurchaseInspectionModule,
    ProductModule,
    ProductionModule,
  ],
  controllers: [HealthController],
  providers: [
    ApiLogger,
    HealthCheckService,
    IdempotencyCleanupService,
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AppModule implements OnApplicationShutdown {
  onApplicationShutdown(): Promise<void> {
    return closePool();
  }
}
