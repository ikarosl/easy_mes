import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/public.js';
import { ProductModule } from '../../../product/public.js';
import { ProductionHistoryModule } from '../../production-history.module.js';
import { TrackingEventsRepository } from './application/tracking-events.repository.js';
import { TrackingEventsService } from './application/tracking-events.service.js';
import { MysqlTrackingEventsRepository } from './infrastructure/mysql-tracking-events.repository.js';
import { TrackingEventsController } from './presentation/http/tracking-events.controller.js';

@Module({
  imports: [IdentityModule, ProductModule, ProductionHistoryModule],
  controllers: [TrackingEventsController],
  providers: [
    TrackingEventsService,
    { provide: TrackingEventsRepository, useClass: MysqlTrackingEventsRepository },
  ],
})
export class TrackingEventsModule {}
