import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/public.js';
import { WorkOrderRepository } from './application/ports/work-order.repository.js';
import { WorkOrderService } from './application/work-order.service.js';
import { MysqlWorkOrderRepository } from './infrastructure/mysql-work-order.repository.js';
import { WorkOrderController } from './presentation/http/work-order.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [WorkOrderController],
  providers: [
    WorkOrderService,
    { provide: WorkOrderRepository, useClass: MysqlWorkOrderRepository },
  ],
})
export class ProductionModule {}
