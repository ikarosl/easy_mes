import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { IdentityModule } from '../../identity/public.js';
import { ProductModule } from '../../product/public.js';
import { ProductionHistoryModule } from '../production-history.module.js';
import { OutputReadRepository } from '../output/application/output-read.repository.js';
import { MysqlOutputReadRepository } from '../output/infrastructure/queries/mysql-output-read.repository.js';
import { ProductionTaskRepository } from './application/production-task.repository.js';
import { ProductionTaskService } from './application/production-task.service.js';
import { MysqlProductionTaskRepository } from './infrastructure/mysql-production-task.repository.js';
import { ProductionTaskController } from './presentation/http/production-task.controller.js';

@Module({
  imports: [AttachmentModule, IdentityModule, ProductModule, ProductionHistoryModule],
  controllers: [ProductionTaskController],
  providers: [
    ProductionTaskService,
    { provide: OutputReadRepository, useClass: MysqlOutputReadRepository },
    { provide: ProductionTaskRepository, useClass: MysqlProductionTaskRepository },
  ],
})
export class ProductionTaskModule {}
