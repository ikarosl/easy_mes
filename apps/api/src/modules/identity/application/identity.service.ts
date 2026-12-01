import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import {
  identityErrorCodes,
  identityPasswordLength,
  identityPermissions,
  type IdentityPrincipal,
  type IdentitySession,
  isValidIdentityPassword,
  isValidIdentityPasswordInput,
  normalizeIdentityUsername,
} from '../domain/identity.js';
import { IdentityCredentials, type RefreshSecret } from './ports/identity-credentials.js';
import { IdentityRepository, type UserManagementCommand } from './ports/identity.repository.js';

export interface IdentityGrant {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  principal: IdentityPrincipal;
}

const refreshTokenPattern = /^([1-9][0-9]{0,19})\.([A-Za-z0-9_-]{43})$/;

@Injectable()
export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly credentials: IdentityCredentials,
  ) {}

  async login(username: string, password: string): Promise<IdentityGrant> {
    const normalizedUsername = normalizeIdentityUsername(username);
    if (!normalizedUsername || !isValidIdentityPasswordInput(password)) {
      throw invalidCredentials();
    }
    const credential = await this.repository.findLoginCredential(normalizedUsername);
    const matches = await this.credentials.verifyPassword(password, credential?.passwordHash);
    if (!credential || !matches) throw invalidCredentials();

    const issueAccessToken = this.credentials.prepareAccessTokenIssuer();
    const refresh = this.credentials.createRefreshSecret();
    const session = await this.repository.createSession(
      credential,
      refresh.digest,
      this.credentials.sessionExpiresAt(),
    );
    if (!session) throw invalidCredentials();
    return grant(session, refresh, issueAccessToken);
  }

  async refresh(refreshToken: string): Promise<IdentityGrant> {
    const { sessionId, digest } = this.readRefreshToken(refreshToken);
    const issueAccessToken = this.credentials.prepareAccessTokenIssuer();
    const refresh = this.credentials.createRefreshSecret();
    const session = await this.repository.rotateSession(sessionId, digest, refresh.digest);
    if (!session) throw invalidRefreshToken();
    return grant(session, refresh, issueAccessToken);
  }

  async logout(refreshToken: string, accessToken?: string): Promise<void> {
    const { sessionId, digest } = this.readRefreshToken(refreshToken);
    const access = accessToken ? this.credentials.verifyAccessToken(accessToken) : undefined;
    const authorizedSession =
      access?.kind === 'verified' && !access.expired && access.session.sessionId === sessionId
        ? access.session
        : undefined;
    const result = await this.repository.revokeSession(sessionId, digest, authorizedSession);
    if (result === 'invalid-refresh-token') throw invalidRefreshToken();
  }

  async authenticate(accessToken: string): Promise<IdentityPrincipal> {
    const access = this.credentials.verifyAccessToken(accessToken);
    if (access.kind === 'invalid') {
      throw new BusinessRuleError(
        'unauthorized',
        identityErrorCodes.unauthorized,
        '访问凭据缺失或已失效',
      );
    }

    const principal = await this.repository.findPrincipal(access.session);
    if (!principal) throw sessionRevoked();
    if (access.expired) {
      throw new BusinessRuleError(
        'unauthorized',
        identityErrorCodes.accessTokenExpired,
        '访问令牌已过期',
      );
    }
    return principal;
  }

  async changePassword(
    actor: IdentityPrincipal,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    assertPassword(newPassword);
    const credential = await this.repository.findSessionCredential(actor);
    if (!credential) throw sessionRevoked();
    if (
      !isValidIdentityPasswordInput(currentPassword) ||
      !(await this.credentials.verifyPassword(currentPassword, credential.passwordHash))
    ) {
      throw new BusinessRuleError(
        'invalid-input',
        identityErrorCodes.currentPasswordMismatch,
        '当前密码不正确',
      );
    }
    const nextHash = await this.credentials.hashPassword(newPassword);
    if (!(await this.repository.changePassword(actor, credential.passwordHash, nextHash))) {
      throw sessionRevoked();
    }
  }

  async resetPassword(
    actor: IdentityPrincipal,
    userId: string,
    newPassword: string,
  ): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.resetPassword);
    assertPassword(newPassword);
    const passwordHash = await this.credentials.hashPassword(newPassword);
    await this.manageUser(actor, userId, { kind: 'resetPassword', passwordHash });
  }

  async disableUser(actor: IdentityPrincipal, userId: string): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.disableUser);
    if (actor.userId === userId) {
      throw new BusinessRuleError(
        'conflict',
        identityErrorCodes.selfDisableNotAllowed,
        '不能停用当前登录账号',
      );
    }
    await this.manageUser(actor, userId, { kind: 'disableUser' });
  }

  private readRefreshToken(refreshToken: string): { sessionId: string; digest: Uint8Array } {
    const match = refreshTokenPattern.exec(refreshToken);
    if (!match || !isDatabaseId(match[1])) throw invalidRefreshToken();
    return { sessionId: match[1], digest: this.credentials.digestRefreshSecret(match[2]) };
  }

  private async manageUser(
    actor: IdentityPrincipal,
    userId: string,
    command: UserManagementCommand,
  ): Promise<void> {
    const result = await this.repository.manageUser(actor, userId, command);
    if (result === 'session-revoked') throw sessionRevoked();
    if (result === 'forbidden') throw forbidden();
    if (result === 'not-found') {
      throw new BusinessRuleError('not-found', identityErrorCodes.userNotFound, '登录账号不存在');
    }
  }
}

function grant(
  session: IdentitySession,
  refresh: RefreshSecret,
  issueAccessToken: (session: IdentitySession) => string,
): IdentityGrant {
  return {
    accessToken: issueAccessToken(session),
    refreshToken: session.principal.sessionId + '.' + refresh.value,
    expiresAt: session.expiresAt,
    principal: session.principal,
  };
}

function assertUserManagementInput(
  actor: IdentityPrincipal,
  userId: string,
  permission: string,
): void {
  if (!actor.permissions.includes(permission)) throw forbidden();
  if (!isDatabaseId(userId)) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '账号 ID 无效');
  }
}

function assertPassword(password: string): void {
  if (!isValidIdentityPassword(password)) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '新密码须为 ' + identityPasswordLength.min + ' 至 ' + identityPasswordLength.max + ' 个字符',
    );
  }
}

function invalidCredentials(): BusinessRuleError {
  return new BusinessRuleError(
    'unauthorized',
    identityErrorCodes.invalidCredentials,
    '登录名或密码不正确',
  );
}

function invalidRefreshToken(): BusinessRuleError {
  return new BusinessRuleError(
    'unauthorized',
    identityErrorCodes.invalidRefreshToken,
    '刷新凭据缺失或已失效，请重新登录',
  );
}

function sessionRevoked(): BusinessRuleError {
  return new BusinessRuleError(
    'unauthorized',
    identityErrorCodes.sessionRevoked,
    '登录会话已失效，请重新登录',
  );
}

function forbidden(): BusinessRuleError {
  return new BusinessRuleError('forbidden', identityErrorCodes.forbidden, '无权执行此操作');
}
