import { Module } from '@nestjs/common';
import { IdentityService } from './application/identity.service.js';
import { IdentityCredentials } from './application/ports/identity-credentials.js';
import { IdentityRepository } from './application/ports/identity.repository.js';
import { MysqlIdentityRepository } from './infrastructure/mysql-identity.repository.js';
import { NodeIdentityCredentials } from './infrastructure/security/node-identity-credentials.js';
import { AuthController } from './presentation/http/auth.controller.js';
import { IdentityAccountController } from './presentation/http/identity-account.controller.js';

@Module({
  controllers: [AuthController, IdentityAccountController],
  providers: [
    IdentityService,
    { provide: IdentityRepository, useClass: MysqlIdentityRepository },
    { provide: IdentityCredentials, useClass: NodeIdentityCredentials },
  ],
  exports: [IdentityService],
})
export class IdentityModule {}
