import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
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
import { IdentityUserIdParamDto, NewPasswordDto } from './auth.dto.js';

@ApiTags('identityUsers')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiNotFoundResponse({ type: ApiErrorDto, description: identityErrorCodes.userNotFound })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('identity/users')
export class IdentityAccountController {
  constructor(private readonly identityService: IdentityService) {}

  @Post(':id/reset-password')
  @RequirePermission(identityPermissions.resetPassword)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'resetIdentityUserPassword',
    summary: '重置用户密码',
    description: '重置成功后撤销目标用户的全部会话。',
  })
  @ApiNoContentResponse()
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  resetPassword(
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: NewPasswordDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.resetPassword(actor, id, body.newPassword);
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
  @ApiConflictResponse({ type: ApiErrorDto, description: identityErrorCodes.selfDisableNotAllowed })
  disable(
    @Param() { id }: IdentityUserIdParamDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.disableUser(actor, id);
  }
}
