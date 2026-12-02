import {
  Body,
  Controller,
  Delete,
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
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { IdentityRoleService } from '../../application/identity-role.service.js';
import type { IdentityPrincipal } from '../../domain/identity.js';
import { identityRolePermissions } from '../../domain/identity-role.js';
import { IdentityUserIdParamDto } from './auth.dto.js';
import {
  CreateIdentityRoleDto,
  DeleteIdentityRoleQueryDto,
  IdentityRoleCreatedDto,
  IdentityRolePageDto,
  IdentityRolePermissionSetDto,
  ListIdentityRolesQueryDto,
  SetIdentityRolePermissionsDto,
  UpdateIdentityRoleDto,
} from './identity-role.dto.js';

@ApiTags('identityRoles')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('identity/roles')
export class IdentityRoleController {
  constructor(private readonly roles: IdentityRoleService) {}

  @Get()
  @RequirePermission(identityRolePermissions.view)
  @ApiOperation({ operationId: 'listIdentityRoles', summary: '查询角色' })
  @ApiOkResponse({ type: IdentityRolePageDto })
  list(@Query() query: ListIdentityRolesQueryDto) {
    return this.roles.list({ ...query, page: query.page ?? 1, pageSize: query.pageSize ?? 10 });
  }

  @Post()
  @RequirePermission(identityRolePermissions.create)
  @ApiOperation({ operationId: 'createIdentityRole', summary: '新增角色' })
  @ApiCreatedResponse({ type: IdentityRoleCreatedDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  create(@CurrentActor() actor: IdentityPrincipal, @Body() body: CreateIdentityRoleDto) {
    return this.roles.create(actor, body);
  }

  @Patch(':id')
  @RequirePermission(identityRolePermissions.update)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'updateIdentityRole', summary: '编辑角色' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  update(
    @CurrentActor() actor: IdentityPrincipal,
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: UpdateIdentityRoleDto,
  ) {
    return this.roles.update(actor, id, body);
  }

  @Delete(':id')
  @RequirePermission(identityRolePermissions.delete)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteIdentityRole', summary: '删除角色' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  remove(
    @CurrentActor() actor: IdentityPrincipal,
    @Param() { id }: IdentityUserIdParamDto,
    @Query() { version }: DeleteIdentityRoleQueryDto,
  ) {
    return this.roles.remove(actor, id, version);
  }

  @Get(':id/permissions')
  @RequirePermission(identityRolePermissions.assignPermissions)
  @ApiOperation({ operationId: 'getIdentityRolePermissions', summary: '查询角色授权和可分配权限' })
  @ApiOkResponse({ type: IdentityRolePermissionSetDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  permissions(@CurrentActor() actor: IdentityPrincipal, @Param() { id }: IdentityUserIdParamDto) {
    return this.roles.getPermissions(actor, id);
  }

  @Put(':id/permissions')
  @RequirePermission(identityRolePermissions.assignPermissions)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'setIdentityRolePermissions', summary: '分配角色权限' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  assign(
    @CurrentActor() actor: IdentityPrincipal,
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: SetIdentityRolePermissionsDto,
  ) {
    return this.roles.setPermissions(actor, id, body);
  }
}
