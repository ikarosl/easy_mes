import { identityNameMaxLength } from '@mes/contracts/identity';

export interface IdentitySessionKey {
  userId: string;
  sessionId: string;
}

export interface IdentityPrincipal extends IdentitySessionKey {
  username: string;
  displayName: string;
  permissions: readonly string[];
}

export interface IdentitySession {
  principal: IdentityPrincipal;
  expiresAt: Date;
}

export const identityPermissions = {
  viewUsers: 'identity:users:view',
  resetPassword: 'identity:users:reset-password',
  disableUser: 'identity:users:disable',
  createUser: 'identity:users:create',
  updateUser: 'identity:users:update',
  enableUser: 'identity:users:enable',
  assignRoles: 'identity:users:assign-roles',
} as const;

export const identityUserStatuses = {
  enabled: 'enabled',
  disabled: 'disabled',
} as const;

export type IdentityUserStatus = (typeof identityUserStatuses)[keyof typeof identityUserStatuses];

export const identityErrorCodes = {
  unauthorized: 'UNAUTHORIZED',
  accessTokenExpired: 'ACCESS_TOKEN_EXPIRED',
  invalidCredentials: 'INVALID_CREDENTIALS',
  invalidRefreshToken: 'INVALID_REFRESH_TOKEN',
  sessionRevoked: 'SESSION_REVOKED',
  currentPasswordMismatch: 'CURRENT_PASSWORD_MISMATCH',
  forbidden: 'FORBIDDEN',
  userNotFound: 'IDENTITY_USER_NOT_FOUND',
  usernameExists: 'IDENTITY_USERNAME_EXISTS',
  roleNotFound: 'IDENTITY_ROLE_NOT_FOUND',
  concurrentModification: 'CONCURRENT_MODIFICATION',
  selfDisableNotAllowed: 'SELF_DISABLE_NOT_ALLOWED',
} as const;

export { identityNameMaxLength };
export const identityUserRoleLimit = 50;
export const identityUserBatchLimit = 100;
export const identityPasswordLength = { min: 6, max: 128 } as const;

function fitsIdentityText(value: string, min: number, max: number): boolean {
  if (value.length < min || value.length > max * 2 || /[\uD800-\uDFFF]/u.test(value)) {
    return false;
  }
  const length = Array.from(value).length;
  return length >= min && length <= max;
}

function normalizeIdentityName(value: string): string | undefined {
  const normalized = value.trim();
  return fitsIdentityText(normalized, 1, identityNameMaxLength) ? normalized : undefined;
}

export const normalizeIdentityUsername = normalizeIdentityName;
export const normalizeIdentityDisplayName = normalizeIdentityName;

export function isValidIdentityPassword(password: string): boolean {
  return fitsIdentityText(password, identityPasswordLength.min, identityPasswordLength.max);
}

export function isValidIdentityPasswordInput(password: string): boolean {
  return fitsIdentityText(password, 1, identityPasswordLength.max);
}
