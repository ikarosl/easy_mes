import { closePool } from '@mes/database';
import { Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PermissionGuard } from './common/security/permission.guard.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { ProcurementModule } from './modules/procurement/procurement.module.js';
import { HealthController } from './presentation/http/health.controller.js';

@Module({
  imports: [IdentityModule, ProcurementModule],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: PermissionGuard }],
})
export class AppModule implements OnApplicationShutdown {
  onApplicationShutdown(): Promise<void> {
    return closePool();
  }
}
