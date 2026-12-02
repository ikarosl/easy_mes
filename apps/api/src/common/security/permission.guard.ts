import { permissionMatches } from '@mes/utils';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IdentityService } from '../../modules/identity/public.js';
import type { ApiRequest } from '../http/request-context.middleware.js';
import { IS_PUBLIC, REQUIRED_PERMISSION, REQUIRES_AUTHENTICATION } from './auth.decorators.js';
import { readBearerToken } from './read-bearer-token.js';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identityService: IdentityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<ApiRequest>();
    const token = readBearerToken(request.headers.authorization);
    if (!token) throw new UnauthorizedException();

    const permission = this.reflector.getAllAndOverride<string | readonly string[]>(
      REQUIRED_PERMISSION,
      targets,
    );
    const requiresAuthentication = this.reflector.getAllAndOverride<boolean>(
      REQUIRES_AUTHENTICATION,
      targets,
    );
    if (!permission && !requiresAuthentication) throw new ForbiddenException();

    const principal = await this.identityService.authenticate(token);
    if (!permissionMatches(principal.permissions, permission)) throw new ForbiddenException();

    request.principal = principal;
    return true;
  }
}
