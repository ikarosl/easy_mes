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
import { WorkOrderBomRepository } from './work-order-bom/application/work-order-bom.repository.js';
import { WorkOrderBomService } from './work-order-bom/application/work-order-bom.service.js';
import { MysqlWorkOrderBomRepository } from './work-order-bom/infrastructure/mysql-work-order-bom.repository.js';
import { WorkOrderBomController } from './work-order-bom/presentation/work-order-bom.controller.js';

@Module({
  imports: [
    IdentityModule,
    ProductModule,
    ProductionHistoryModule,
    ProductionTaskModule,
    TrackingModule,
  ],
  controllers: [WorkOrderController, WorkOrderBomController],
  providers: [
    WorkOrderService,
    WorkOrderBomService,
    { provide: WorkOrderRepository, useClass: MysqlWorkOrderRepository },
    { provide: WorkOrderBomRepository, useClass: MysqlWorkOrderBomRepository },
  ],
})
export class ProductionModule {}
