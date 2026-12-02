import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { ProcessStepModule } from '../processes/public.js';
import { ProcessRouteRepository } from './application/process-route.repository.js';
import { ProcessRouteService } from './application/process-route.service.js';
import { MysqlProcessRouteRepository } from './infrastructure/mysql-process-route.repository.js';
import { ProcessRouteController } from './presentation/http/process-route.controller.js';

@Module({
  imports: [AttachmentModule, ProcessStepModule],
  exports: [ProcessRouteService],
  controllers: [ProcessRouteController],
  providers: [
    ProcessRouteService,
    { provide: ProcessRouteRepository, useClass: MysqlProcessRouteRepository },
  ],
})
export class ProcessRouteModule {}
