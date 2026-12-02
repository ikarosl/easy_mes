import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/public.js';
import { ProductionHistoryRepository } from './application/ports/production-history.repository.js';
import { ProductionHistoryService } from './application/production-history.service.js';
import { MysqlProductionHistoryRepository } from './infrastructure/queries/mysql-production-history.repository.js';

@Module({
  imports: [IdentityModule],
  providers: [
    ProductionHistoryService,
    { provide: ProductionHistoryRepository, useClass: MysqlProductionHistoryRepository },
  ],
  exports: [ProductionHistoryService],
})
export class ProductionHistoryModule {}
