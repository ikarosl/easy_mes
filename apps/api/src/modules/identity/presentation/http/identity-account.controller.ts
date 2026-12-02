import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { IdentityService } from '../../application/identity.service.js';
import {
  identityErrorCodes,
  identityPermissions,
  type IdentityPrincipal,
} from '../../domain/identity.js';
import { identityRoleErrorCodes } from '../../domain/identity-role.js';
import { IdentityUserIdParamDto, NewPasswordDto } from './auth.dto.js';
import {
  IdentityRoleOptionDto,
  IdentityUserPageDto,
  ListIdentityUsersQueryDto,
} from './identity-user-list.dto.js';
import {
  AssignIdentityUserRolesDto,
  BatchResetIdentityUserPasswordsDto,
  CreateIdentityUserDto,
  IdentityUserCreatedDto,
  UpdateIdentityUserDto,
} from './identity-user-management.dto.js';

@ApiTags('identityUsers')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('identity/users')
export class IdentityAccountController {
  constructor(private readonly identityService: IdentityService) {}

  @Get()
  @RequirePermission(identityPermissions.viewUsers)
  @ApiOperation({ operationId: 'listIdentityUsers', summary: '查询用户列表' })
  @ApiOkResponse({ type: IdentityUserPageDto })
  list(@Query() query: ListIdentityUsersQueryDto): Promise<IdentityUserPageDto> {
    return this.identityService.listUsers(query);
  }

  @Get('roles/options')
  @RequirePermission(identityPermissions.viewUsers)
  @ApiOperation({
    operationId: 'listIdentityUserRoles',
    summary: '查询角色筛选项',
    description: '返回全部未删除的角色，供用户列表筛选。',
  })
  @ApiOkResponse({ type: [IdentityRoleOptionDto] })
  roleOptions(): Promise<IdentityRoleOptionDto[]> {
    return this.identityService.listRoles();
  }

  @Get('roles/assignable')
  @RequirePermission(identityPermissions.assignRoles)
  @ApiOperation({
    operationId: 'listAssignableIdentityUserRoles',
    summary: '查询可分配角色',
    description: '返回已启用且权限全部由当前登录账号持有的角色。',
  })
  @ApiOkResponse({ type: [IdentityRoleOptionDto] })
  assignableRoles(@CurrentActor() actor: IdentityPrincipal): Promise<IdentityRoleOptionDto[]> {
    return this.identityService.listAssignableRoles(actor);
  }

  @Post()
  @RequirePermission(identityPermissions.createUser)
  @ApiOperation({ operationId: 'createIdentityUser', summary: '新增用户' })
  @ApiCreatedResponse({ type: IdentityUserCreatedDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: identityErrorCodes.usernameExists })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateIdentityUserDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<IdentityUserCreatedDto> {
    return this.identityService.createUser(actor, body);
  }

  @Patch(':id')
  @RequirePermission(identityPermissions.updateUser)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'updateIdentityUser', summary: '编辑用户' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: [
      identityErrorCodes.usernameExists,
      identityErrorCodes.concurrentModification,
    ].join(', '),
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: UpdateIdentityUserDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.updateUser(actor, id, body);
  }

  @Put(':id/roles')
  @RequirePermission(identityPermissions.assignRoles)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'assignIdentityUserRoles', summary: '分配用户角色' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: [
      identityErrorCodes.concurrentModification,
      identityRoleErrorCodes.selfLockout,
    ].join(', '),
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  assignRoles(
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: AssignIdentityUserRolesDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.assignRoles(actor, id, body);
  }

  @Post('batch-reset-password')
  @RequirePermission(identityPermissions.resetPassword)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'batchResetIdentityUserPasswords',
    summary: '批量重置用户密码',
    description: '在同一事务中重置所选用户的密码，撤销这些用户的全部会话。',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  batchResetPassword(
    @Body() body: BatchResetIdentityUserPasswordsDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.resetUserPasswords(actor, body.userIds, body.newPassword);
  }

  @Post(':id/reset-password')
  @RequirePermission(identityPermissions.resetPassword)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'resetIdentityUserPassword',
    summary: '重置用户密码',
    description: '重置成功后撤销目标用户的全部会话。',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  resetPassword(
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: NewPasswordDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.resetPassword(actor, id, body.newPassword);
  }

  @Post(':id/enable')
  @RequirePermission(identityPermissions.enableUser)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'enableIdentityUser', summary: '启用用户' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  enable(
    @Param() { id }: IdentityUserIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.enableUser(actor, id);
  }

  @Post(':id/disable')
  @RequirePermission(identityPermissions.disableUser)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'disableIdentityUser',
    summary: '停用用户',
    description: '停用成功后撤销目标用户的全部会话。',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
  @ApiConflictResponse({ type: ApiErrorDto, description: identityErrorCodes.selfDisableNotAllowed })
  disable(
    @Param() { id }: IdentityUserIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.disableUser(actor, id);
  }
}
