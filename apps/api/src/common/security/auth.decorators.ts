import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { IdentityPrincipal } from '../../modules/identity/public.js';
import type { ApiRequest } from '../http/request-context.middleware.js';

export const IS_PUBLIC = 'isPublic';
export const REQUIRES_AUTHENTICATION = 'requiresAuthentication';
export const REQUIRED_PERMISSION = 'requiredPermission';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequireAuthentication = () => SetMetadata(REQUIRES_AUTHENTICATION, true);
export const RequirePermission = (permission: string | readonly string[]) =>
  SetMetadata(REQUIRED_PERMISSION, permission);

export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): IdentityPrincipal => currentActor(context),
);

export const CurrentActorId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => currentActor(context).userId,
);

function currentActor(context: ExecutionContext): IdentityPrincipal {
  const { principal } = context.switchToHttp().getRequest<ApiRequest>();
  if (!principal) throw new UnauthorizedException();
  return principal;
}
