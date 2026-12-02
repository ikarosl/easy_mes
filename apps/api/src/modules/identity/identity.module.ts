import { Module } from '@nestjs/common';
import { TrackingPersonnelDirectory } from './application/tracking-personnel-directory.js';
import { MysqlTrackingPersonnelDirectory } from './infrastructure/mysql-tracking-personnel-directory.js';
import { PersonnelController } from './presentation/http/personnel.controller.js';
import { IdentityRoleService } from './application/identity-role.service.js';
import { IDENTITY_ROLE_REPOSITORY } from './application/ports/identity-role.repository.js';
import { MysqlIdentityRoleRepository } from './infrastructure/mysql-identity-role.repository.js';
import { IdentityRoleController } from './presentation/http/identity-role.controller.js';
import { IdentityService } from './application/identity.service.js';
import { IdentityCredentials } from './application/ports/identity-credentials.js';
import { IdentityRepository } from './application/ports/identity.repository.js';
import { MysqlIdentityRepository } from './infrastructure/mysql-identity.repository.js';
import { NodeIdentityCredentials } from './infrastructure/security/node-identity-credentials.js';
import { AuthController } from './presentation/http/auth.controller.js';
import { IdentityAccountController } from './presentation/http/identity-account.controller.js';

@Module({
  controllers: [
    AuthController,
    IdentityAccountController,
    IdentityRoleController,
    PersonnelController,
  ],
  providers: [
    IdentityService,
    IdentityRoleService,
    { provide: TrackingPersonnelDirectory, useClass: MysqlTrackingPersonnelDirectory },
    { provide: IDENTITY_ROLE_REPOSITORY, useClass: MysqlIdentityRoleRepository },
    { provide: IdentityRepository, useClass: MysqlIdentityRepository },
    { provide: IdentityCredentials, useClass: NodeIdentityCredentials },
  ],
  exports: [IdentityService, TrackingPersonnelDirectory],
})
export class IdentityModule {}
