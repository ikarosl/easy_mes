import { Module } from '@nestjs/common';
import { SupplierRepository } from './application/ports/supplier.repository.js';
import { SupplierService } from './application/supplier.service.js';
import { MysqlSupplierRepository } from './infrastructure/mysql-supplier.repository.js';
import { SupplierController } from './presentation/http/supplier.controller.js';

@Module({
  controllers: [SupplierController],
  providers: [
    SupplierService,
    { provide: SupplierRepository, useClass: MysqlSupplierRepository },
  ],
})
export class ProcurementModule {}
