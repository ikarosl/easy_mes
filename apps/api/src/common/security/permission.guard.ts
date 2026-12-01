import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt, { type JwtPayload, type VerifyOptions } from 'jsonwebtoken';
import type { ApiRequest } from '../http/request-context.middleware.js';
import { isDatabaseId } from '../persistence/database-id.js';
import { IS_PUBLIC, REQUIRED_PERMISSION } from './auth.decorators.js';

interface AccessTokenClaims {
  actorId: string;
  permissions: string[];
}

const bearerPattern = /^Bearer +([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;

@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly secret = process.env.JWT_SECRET;
  private readonly verifyOptions: VerifyOptions = {
    algorithms: ['HS256'],
    issuer: process.env.JWT_ISSUER || undefined,
    audience: process.env.JWT_AUDIENCE || undefined,
  };

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<ApiRequest>();
    const claims = this.verify(request.headers.authorization);
    const permission = this.reflector.getAllAndOverride<string>(REQUIRED_PERMISSION, targets);
    if (!permission || !claims.permissions.includes(permission)) throw new ForbiddenException();

    request.actorId = claims.actorId;
    return true;
  }

  private verify(authorization: string | undefined): AccessTokenClaims {
    const token = bearerPattern.exec(authorization ?? '')?.[1];
    if (!token || !this.secret) throw new UnauthorizedException();

    let payload: string | JwtPayload;
    try {
      payload = jwt.verify(token, this.secret, this.verifyOptions);
    } catch {
      throw new UnauthorizedException();
    }

    if (typeof payload !== 'object'
      || !isDatabaseId(payload.sub)
      || !Number.isFinite(payload.exp)
      || !isPermissionList(payload.permissions)) {
      throw new UnauthorizedException();
    }

    return { actorId: payload.sub, permissions: payload.permissions };
  }
}

function isPermissionList(value: unknown): value is string[] {
  return Array.isArray(value)
    && value.every((permission: unknown) => typeof permission === 'string' && permission.length > 0);
}
