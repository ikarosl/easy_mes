import { Module } from '@nestjs/common';
import { QualityModule } from '../../quality/public.js';
import { PurchaseInspection } from './infrastructure/purchase-inspection.js';
import { PurchaseInspectionController } from './presentation/purchase-inspection.controller.js';

@Module({
  imports: [QualityModule],
  controllers: [PurchaseInspectionController],
  providers: [PurchaseInspection],
})
export class PurchaseInspectionModule {}
