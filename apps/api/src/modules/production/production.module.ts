import { Module } from '@nestjs/common';
import { TrackingModule } from './tracking/tracking.module.js';
import { IdentityModule } from '../identity/public.js';
import { ProductModule } from '../product/public.js';
import { WorkOrderRepository } from './application/ports/work-order.repository.js';
import { WorkOrderService } from './application/work-order.service.js';
import { MysqlWorkOrderRepository } from './infrastructure/mysql-work-order.repository.js';
import { WorkOrderController } from './presentation/http/work-order.controller.js';
import { ProductionHistoryModule } from './production-history.module.js';
import { ProductionTaskModule } from './tasks/production-task.module.js';

@Module({
  imports: [
    IdentityModule,
    ProductModule,
    ProductionHistoryModule,
    ProductionTaskModule,
    TrackingModule,
  ],
  controllers: [WorkOrderController],
  providers: [
    WorkOrderService,
    { provide: WorkOrderRepository, useClass: MysqlWorkOrderRepository },
  ],
})
export class ProductionModule {}
