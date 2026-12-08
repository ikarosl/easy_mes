import { Module } from '@nestjs/common';
import { MaterialAllocationRepository } from './application/material-allocation.repository.js';
import {
  allocateMaterial,
  releaseMaterialAllocation,
} from './infrastructure/mysql-material-allocation-write.js';
import {
  listMaterialAllocationDemands,
  listMaterialAllocationRows,
  listMaterialAllocationTasks,
} from './infrastructure/queries/mysql-material-allocation-queries.js';
import { MaterialAllocationController } from './presentation/material-allocation.controller.js';

const allocations = {
  listTasks: listMaterialAllocationTasks,
  listDemands: listMaterialAllocationDemands,
  listAllocations: listMaterialAllocationRows,
  allocate: allocateMaterial,
  release: releaseMaterialAllocation,
} satisfies MaterialAllocationRepository;

@Module({
  controllers: [MaterialAllocationController],
  providers: [{ provide: MaterialAllocationRepository, useValue: allocations }],
})
export class InventoryMaterialAllocationModule {}
