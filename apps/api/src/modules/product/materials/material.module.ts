import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { MaterialRepository } from './application/material.repository.js';
import { MaterialService } from './application/material.service.js';
import { MysqlMaterialRepository } from './infrastructure/mysql-material.repository.js';
import { MaterialController } from './presentation/http/material.controller.js';

@Module({
  imports: [AttachmentModule],
  controllers: [MaterialController],
  providers: [MaterialService, { provide: MaterialRepository, useClass: MysqlMaterialRepository }],
})
export class MaterialModule {}
