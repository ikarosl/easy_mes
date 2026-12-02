import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/public.js';
import { TrackingRepository } from './core/application/tracking.repository.js';
import { TrackingService } from './core/application/tracking.service.js';
import { MysqlTrackingRepository } from './core/infrastructure/mysql-tracking.repository.js';
import { TrackingController } from './core/presentation/http/tracking.controller.js';
import { TrackingEventsModule } from './events/tracking-events.module.js';

@Module({
  imports: [IdentityModule, TrackingEventsModule],
  controllers: [TrackingController],
  providers: [TrackingService, { provide: TrackingRepository, useClass: MysqlTrackingRepository }],
})
export class TrackingModule {}
