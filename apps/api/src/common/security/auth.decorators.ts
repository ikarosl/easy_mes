import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { ApiRequest } from '../http/request-context.middleware.js';

export const IS_PUBLIC = 'isPublic';
export const REQUIRED_PERMISSION = 'requiredPermission';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequirePermission = (permission: string) => SetMetadata(REQUIRED_PERMISSION, permission);

export const CurrentActorId = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { actorId } = context.switchToHttp().getRequest<ApiRequest>();
  if (!actorId) throw new UnauthorizedException();
  return actorId;
});
