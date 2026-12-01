import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ServerResponse } from 'node:http';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import {
  CurrentActor,
  Public,
  RequireAuthentication,
} from '../../../../common/security/auth.decorators.js';
import { readBearerToken } from '../../../../common/security/read-bearer-token.js';
import {
  RefreshCookie,
  refreshCookieSecurityScheme,
} from '../../../../common/security/refresh-cookie.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { type IdentityGrant, IdentityService } from '../../application/identity.service.js';
import { identityErrorCodes, type IdentityPrincipal } from '../../domain/identity.js';
import { AuthSessionDto, ChangePasswordDto, IdentityUserDto, LoginDto } from './auth.dto.js';

const refreshCookieHeader = {
  'Set-Cookie': { description: '写入 HttpOnly 刷新 Cookie', schema: { type: 'string' } },
};

@ApiTags('auth')
@ApiUnauthorizedResponse({
  type: ApiErrorDto,
  description: `${identityErrorCodes.unauthorized}、${identityErrorCodes.accessTokenExpired} 或 ${identityErrorCodes.sessionRevoked}`,
})
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('auth')
export class AuthController {
  private readonly refreshCookie = new RefreshCookie();

  constructor(private readonly identityService: IdentityService) {}

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'login', summary: '登录' })
  @ApiUnauthorizedResponse({
    type: ApiErrorDto,
    description: identityErrorCodes.invalidCredentials,
  })
  @ApiOkResponse({ type: AuthSessionDto, headers: refreshCookieHeader })
  @ApiBadRequestResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  async login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<AuthSessionDto> {
    const grant = await this.identityService.login(body.username, body.password);
    return this.writeGrant(response, grant);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth(refreshCookieSecurityScheme)
  @ApiOperation({
    operationId: 'refreshSession',
    summary: '刷新当前会话',
    description: '使用 HttpOnly Cookie 换发访问令牌和刷新凭据。刷新失败时保留浏览器中的 Cookie。',
  })
  @ApiUnauthorizedResponse({
    type: ApiErrorDto,
    description: identityErrorCodes.invalidRefreshToken,
  })
  @ApiOkResponse({ type: AuthSessionDto, headers: refreshCookieHeader })
  async refresh(
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<AuthSessionDto> {
    const refreshToken = this.refreshCookie.read(request.headers.cookie);
    const grant = await this.identityService.refresh(refreshToken ?? '');
    return this.writeGrant(response, grant);
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth(refreshCookieSecurityScheme)
  @ApiOperation({
    operationId: 'logout',
    summary: '退出当前会话',
    description:
      '刷新凭据已轮换时，可以同时提供同一会话有效的访问令牌。当前会话已结束时返回 204。访问令牌与 Cookie 属于不同会话时返回 401 并保留 Cookie。',
  })
  @ApiUnauthorizedResponse({
    type: ApiErrorDto,
    description: identityErrorCodes.invalidRefreshToken,
  })
  @ApiNoContentResponse({
    headers: {
      'Set-Cookie': { description: '清除刷新 Cookie', schema: { type: 'string' } },
    },
  })
  async logout(
    @Req() request: ApiRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<void> {
    const refreshToken = this.refreshCookie.read(request.headers.cookie);
    if (refreshToken) {
      await this.identityService.logout(
        refreshToken,
        request.headers.authorization === undefined
          ? undefined
          : (readBearerToken(request.headers.authorization) ?? null),
      );
    }
    this.refreshCookie.clear(response);
  }

  @Get('me')
  @RequireAuthentication()
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOperation({ operationId: 'getCurrentUser', summary: '查询当前用户和权限' })
  @ApiOkResponse({ type: IdentityUserDto })
  me(@CurrentActor() actor: IdentityPrincipal): IdentityUserDto {
    return toIdentityUser(actor);
  }

  @Post('change-password')
  @RequireAuthentication()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({
    operationId: 'changeCurrentPassword',
    summary: '修改本人密码',
    description: '修改成功后撤销该用户的全部会话。',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: `VALIDATION_ERROR 或 ${identityErrorCodes.currentPasswordMismatch}`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  changePassword(
    @Body() body: ChangePasswordDto,
    @CurrentActor() actor: IdentityPrincipal,
  ): Promise<void> {
    return this.identityService.changePassword(actor, body.currentPassword, body.newPassword);
  }

  private writeGrant(response: ServerResponse, grant: IdentityGrant): AuthSessionDto {
    this.refreshCookie.set(response, grant.refreshToken, grant.expiresAt);
    return { accessToken: grant.accessToken, user: toIdentityUser(grant.principal) };
  }
}

function toIdentityUser(principal: IdentityPrincipal): IdentityUserDto {
  const { userId, username, displayName, permissions } = principal;
  return { id: userId, username, displayName, permissions };
}
