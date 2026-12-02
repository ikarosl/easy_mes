import { Module } from '@nestjs/common';
import { AttachmentModule } from '../../attachment/public.js';
import { MaterialRepository } from './application/material.repository.js';
import { MaterialService } from './application/material.service.js';
import { MysqlMaterialRepository } from './infrastructure/mysql-material.repository.js';
import { MaterialVariantController } from './presentation/http/material-variant.controller.js';
import { MaterialController } from './presentation/http/material.controller.js';

@Module({
  imports: [AttachmentModule],
  controllers: [MaterialController, MaterialVariantController],
  providers: [MaterialService, { provide: MaterialRepository, useClass: MysqlMaterialRepository }],
})
export class MaterialModule {}
