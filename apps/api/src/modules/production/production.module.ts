import { Module } from '@nestjs/common';
import { TaskCostService } from './costs/application/task-cost.service.js';
import { TaskCostRepository } from './costs/application/task-cost.repository.js';
import { MysqlTaskCostRepository } from './costs/infrastructure/mysql-task-cost.repository.js';
import { TaskCostController } from './costs/presentation/task-cost.controller.js';
import { DashboardQueries } from './dashboard/application/dashboard-queries.js';
import { MysqlDashboardQueries } from './dashboard/infrastructure/queries/mysql-dashboard-queries.js';
import { DashboardController } from './dashboard/presentation/dashboard.controller.js';
import { TrackingModule } from './tracking/tracking.module.js';
import { IdentityModule } from '../identity/public.js';
import { ProductModule } from '../product/public.js';
import { WorkOrderRepository } from './application/ports/work-order.repository.js';
import { WorkOrderService } from './application/work-order.service.js';
import { MysqlWorkOrderRepository } from './infrastructure/mysql-work-order.repository.js';
import { TaskMaterialDemandRepository } from './material-demand/application/task-material-demand.repository.js';
import { TaskMaterialDemandService } from './material-demand/application/task-material-demand.service.js';
import { MysqlTaskMaterialDemandRepository } from './material-demand/infrastructure/mysql-task-material-demand.repository.js';
import {
  RetainedWorkOrderMaterialController,
  TaskMaterialDemandController,
  TaskMaterialDemandGroupController,
} from './material-demand/presentation/task-material-demand.controller.js';
import { WorkOrderController } from './presentation/http/work-order.controller.js';
import { ProductionHistoryModule } from './production-history.module.js';
import { ProductionTaskModule } from './tasks/production-task.module.js';
import { OutputReadRepository } from './output/application/output-read.repository.js';
import { ProductionOutputs } from './output/application/production-outputs.js';
import { MysqlProductionOutputs } from './output/infrastructure/mysql-production-outputs.js';
import { ProductionOutputController } from './output/presentation/production-output.controller.js';
import { MysqlOutputReadRepository } from './output/infrastructure/queries/mysql-output-read.repository.js';
import { WorkOrderBomService } from './work-order-bom/application/work-order-bom.service.js';
import { WorkOrderBomController } from './work-order-bom/presentation/work-order-bom.controller.js';

@Module({
  imports: [
    IdentityModule,
    ProductModule,
    ProductionHistoryModule,
    ProductionTaskModule,
    TrackingModule,
  ],
  controllers: [
    DashboardController,
    ProductionOutputController,
    WorkOrderController,
    WorkOrderBomController,
    TaskMaterialDemandController,
    TaskCostController,
    TaskMaterialDemandGroupController,
    RetainedWorkOrderMaterialController,
  ],
  providers: [
    { provide: DashboardQueries, useClass: MysqlDashboardQueries },
    WorkOrderService,
    WorkOrderBomService,
    TaskMaterialDemandService,
    TaskCostService,
    { provide: TaskCostRepository, useClass: MysqlTaskCostRepository },
    { provide: WorkOrderRepository, useClass: MysqlWorkOrderRepository },
    { provide: OutputReadRepository, useClass: MysqlOutputReadRepository },
    { provide: ProductionOutputs, useClass: MysqlProductionOutputs },
    { provide: TaskMaterialDemandRepository, useClass: MysqlTaskMaterialDemandRepository },
  ],
})
export class ProductionModule {}
