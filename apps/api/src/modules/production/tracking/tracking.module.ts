import { ProcessStepModule } from '../../product/processes/public.js';
import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { IdentityModule } from '../../identity/public.js';
import { TrackingRepository } from './core/application/tracking.repository.js';
import { TrackingService } from './core/application/tracking.service.js';
import { MysqlTrackingRepository } from './core/infrastructure/mysql-tracking.repository.js';
import { TrackingController } from './core/presentation/http/tracking.controller.js';
import { TrackingEventsModule } from './events/tracking-events.module.js';

import { BakingTrays } from './trays/application/baking-trays.js';
import { MysqlBakingTrays } from './trays/infrastructure/mysql-baking-trays.js';
import { BakingTraysController } from './trays/presentation/baking-trays.controller.js';

@Module({
  imports: [IdentityModule, TrackingEventsModule, ProcessStepModule, AttachmentModule],
  controllers: [TrackingController, BakingTraysController],
  providers: [
    { provide: BakingTrays, useClass: MysqlBakingTrays },
    TrackingService,
    { provide: TrackingRepository, useClass: MysqlTrackingRepository },
  ],
})
export class TrackingModule {}
