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
  resetPassword: 'identity:users:reset-password',
  disableUser: 'identity:users:disable',
} as const;

export const identityErrorCodes = {
  unauthorized: 'UNAUTHORIZED',
  accessTokenExpired: 'ACCESS_TOKEN_EXPIRED',
  invalidCredentials: 'INVALID_CREDENTIALS',
  invalidRefreshToken: 'INVALID_REFRESH_TOKEN',
  sessionRevoked: 'SESSION_REVOKED',
  currentPasswordMismatch: 'CURRENT_PASSWORD_MISMATCH',
  forbidden: 'FORBIDDEN',
  userNotFound: 'IDENTITY_USER_NOT_FOUND',
  selfDisableNotAllowed: 'SELF_DISABLE_NOT_ALLOWED',
} as const;

export const identityNameMaxLength = 64;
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
