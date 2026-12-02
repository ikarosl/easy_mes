import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/public.js';
import { AttachmentReferenceService } from './application/attachment-reference.service.js';
import { AttachmentService } from './application/attachment.service.js';
import {
  AttachmentLifecycleRepository,
  AttachmentReferenceRepository,
  AttachmentRepository,
} from './application/ports/attachment.repository.js';
import {
  AttachmentBucketProbe,
  AttachmentStorage,
} from './application/ports/attachment.storage.js';
import { MysqlAttachmentLifecycleRepository } from './infrastructure/mysql-attachment-lifecycle.repository.js';
import { MysqlAttachmentReferenceRepository } from './infrastructure/mysql-attachment-reference.repository.js';
import { MysqlAttachmentRepository } from './infrastructure/mysql-attachment.repository.js';
import { S3AttachmentStorage } from './infrastructure/s3-attachment.storage.js';
import { AttachmentController } from './presentation/http/attachment.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [AttachmentController],
  providers: [
    AttachmentService,
    AttachmentReferenceService,
    { provide: AttachmentRepository, useClass: MysqlAttachmentRepository },
    { provide: AttachmentLifecycleRepository, useClass: MysqlAttachmentLifecycleRepository },
    { provide: AttachmentReferenceRepository, useClass: MysqlAttachmentReferenceRepository },
    S3AttachmentStorage,
    { provide: AttachmentStorage, useExisting: S3AttachmentStorage },
    { provide: AttachmentBucketProbe, useExisting: S3AttachmentStorage },
  ],
  exports: [AttachmentService, AttachmentReferenceService, AttachmentBucketProbe],
})
export class AttachmentModule {}
