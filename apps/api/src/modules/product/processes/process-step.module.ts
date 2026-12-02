import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { ProcessStepRepository } from './application/process-step.repository.js';
import { ProcessStepService } from './application/process-step.service.js';
import { MysqlProcessStepRepository } from './infrastructure/mysql-process-step.repository.js';
import { ProcessStepController } from './presentation/http/process-step.controller.js';

@Module({
  imports: [AttachmentModule],
  controllers: [ProcessStepController],
  providers: [
    ProcessStepService,
    { provide: ProcessStepRepository, useClass: MysqlProcessStepRepository },
  ],
  exports: [ProcessStepService],
})
export class ProcessStepModule {}
