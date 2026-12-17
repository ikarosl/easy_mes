import { permissionMatches } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import {
  identityErrorCodes,
  identityNameMaxLength,
  identityPasswordLength,
  identityPermissions,
  identityUserBatchLimit,
  identityUserRoleLimit,
  type IdentityPrincipal,
  type IdentitySession,
  isValidIdentityPassword,
  isValidIdentityPasswordInput,
  normalizeIdentityDisplayName,
  normalizeIdentityUsername,
} from '../domain/identity.js';
import { identityRoleErrorCodes } from '../domain/identity-role.js';
import { IdentityCredentials, type RefreshSecret } from './ports/identity-credentials.js';
import {
  type IdentityRoleAssignment,
  type IdentityRoleOption,
  IdentityRepository,
  type IdentityUserListFilter,
  type IdentityUserNames,
  type IdentityUserOption,
  type IdentityUserOptionFilter,
  type IdentityUserOptionPage,
  type IdentityUserPage,
  type IdentityUserPasswordReset,
  type IdentityUserRegistration,
  type IdentityUserUpdate,
  type UserManagementCommand,
  type UserManagementFailure,
} from './ports/identity.repository.js';

export interface IdentityGrant {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  principal: IdentityPrincipal;
}

export const identityUserPageDefaults = { page: 1, pageSize: 10 };
export const identityUserPageSizeMax = 100;

const refreshTokenPattern = /^([1-9][0-9]{0,19})\.([A-Za-z0-9_-]{43})$/;

@Injectable()
export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly credentials: IdentityCredentials,
  ) {}

  listUsers(query: Partial<IdentityUserListFilter>): Promise<IdentityUserPage> {
    return this.repository.listUsers({
      keyword: query.keyword?.trim() || undefined,
      username: query.username?.trim() || undefined,
      displayName: query.displayName?.trim() || undefined,
      roleId: query.roleId,
      status: query.status,
      page: query.page ?? identityUserPageDefaults.page,
      pageSize: query.pageSize ?? identityUserPageDefaults.pageSize,
    });
  }

  listUserOptions(query: Partial<IdentityUserOptionFilter>): Promise<IdentityUserOptionPage> {
    return this.repository.listUserOptions({
      requiredPermissions: query.requiredPermissions,
      keyword: query.keyword?.trim() || undefined,
      page: query.page ?? identityUserPageDefaults.page,
      pageSize: query.pageSize ?? identityUserPageDefaults.pageSize,
    });
  }

  findUserOptions(ids: readonly string[]): Promise<Map<string, IdentityUserOption>> {
    return this.repository.findUserOptions(ids);
  }

  /** 调用方在业务事务内复核，账号行的共享锁保持到业务提交。 */
  lockEnabledUser(id: string, requiredPermissions?: readonly string[]): Promise<boolean> {
    return this.repository.lockEnabledUser(id, requiredPermissions);
  }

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

  async logout(refreshToken: string, accessToken?: string | null): Promise<void> {
    const { sessionId, digest } = this.readRefreshToken(refreshToken);
    const access = accessToken ? this.credentials.verifyAccessToken(accessToken) : undefined;
    if (
      accessToken !== undefined &&
      (access?.kind !== 'verified' || access.session.sessionId !== sessionId)
    ) {
      throw invalidRefreshToken();
    }
    const authorizedSession =
      access?.kind === 'verified' && !access.expired ? access.session : undefined;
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

  listRoles(): Promise<IdentityRoleOption[]> {
    return this.repository.listRoles();
  }

  listAssignableRoles(actor: IdentityPrincipal): Promise<IdentityRoleOption[]> {
    if (!permissionMatches(actor.permissions, identityPermissions.assignRoles)) {
      throw forbidden();
    }
    return this.repository.listRoles(actor.permissions);
  }

  async createUser(
    actor: IdentityPrincipal,
    input: Omit<IdentityUserRegistration, 'passwordHash'> & { password: string },
  ): Promise<{ id: string }> {
    if (!permissionMatches(actor.permissions, identityPermissions.createUser)) throw forbidden();
    assertIdSet(input.roleIds, '角色 ID 无效或重复', identityUserRoleLimit);
    if (
      input.roleIds.length &&
      !permissionMatches(actor.permissions, identityPermissions.assignRoles)
    ) {
      throw forbidden();
    }
    const names = normalizeUserNames(input);
    assertPassword(input.password);
    const result = await this.repository.createUser(actor, {
      ...names,
      enabled: input.enabled,
      roleIds: input.roleIds,
      passwordHash: await this.credentials.hashPassword(input.password),
    });
    if (typeof result === 'string') throwUserManagementError(result);
    return result;
  }

  async updateUser(
    actor: IdentityPrincipal,
    userId: string,
    input: IdentityUserUpdate,
  ): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.updateUser);
    await this.manageUser(actor, userId, {
      kind: 'updateUser',
      ...normalizeUserNames(input),
      expectedUsername: input.expectedUsername,
      expectedDisplayName: input.expectedDisplayName,
    });
  }

  async assignRoles(
    actor: IdentityPrincipal,
    userId: string,
    input: IdentityRoleAssignment,
  ): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.assignRoles);
    assertIdSet(input.roleIds, '角色 ID 无效或重复', identityUserRoleLimit);
    assertIdSet(input.expectedRoleIds, '原角色 ID 无效或重复');
    await this.manageUser(actor, userId, { kind: 'assignRoles', ...input });
  }

  async resetPassword(
    actor: IdentityPrincipal,
    userId: string,
    newPassword: string,
  ): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.resetPassword);
    await this.resetUserPasswords(actor, [userId], newPassword);
  }

  async resetUserPasswords(
    actor: IdentityPrincipal,
    userIds: string[],
    newPassword: string,
  ): Promise<void> {
    if (!permissionMatches(actor.permissions, identityPermissions.resetPassword)) throw forbidden();
    assertIdSet(userIds, '账号 ID 无效或重复', identityUserBatchLimit, 1);
    assertPassword(newPassword);

    const resets: IdentityUserPasswordReset[] = [];
    const parallelHashes = 4;
    for (let offset = 0; offset < userIds.length; offset += parallelHashes) {
      const group = userIds.slice(offset, offset + parallelHashes);
      resets.push(
        ...(await Promise.all(
          group.map(async (userId) => ({
            userId,
            passwordHash: await this.credentials.hashPassword(newPassword),
          })),
        )),
      );
    }
    const result = await this.repository.resetUserPasswords(actor, resets);
    if (result !== 'updated') throwUserManagementError(result);
  }

  async enableUser(actor: IdentityPrincipal, userId: string): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.enableUser);
    await this.manageUser(actor, userId, { kind: 'enableUser' });
  }

  async disableUser(actor: IdentityPrincipal, userId: string): Promise<void> {
    assertUserManagementInput(actor, userId, identityPermissions.disableUser);
    if (actor.userId === userId) throwUserManagementError('self-disable-not-allowed');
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
    if (result !== 'updated') throwUserManagementError(result);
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
  if (!permissionMatches(actor.permissions, permission)) throw forbidden();
  if (!isDatabaseId(userId)) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '账号 ID 无效');
  }
}

function normalizeUserNames(input: IdentityUserNames): IdentityUserNames {
  const username = normalizeIdentityUsername(input.username);
  const displayName = normalizeIdentityDisplayName(input.displayName);
  if (!username || !displayName) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '登录名和姓名须为 1 至 ' + identityNameMaxLength + ' 个字符',
    );
  }
  return { username, displayName };
}

function assertIdSet(ids: string[], message: string, max = Number.MAX_SAFE_INTEGER, min = 0): void {
  if (
    ids.length < min ||
    ids.length > max ||
    !ids.every(isDatabaseId) ||
    new Set(ids).size !== ids.length
  ) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);
  }
}

function throwUserManagementError(result: UserManagementFailure): never {
  switch (result) {
    case 'session-revoked':
      throw sessionRevoked();
    case 'forbidden':
      throw forbidden();
    case 'not-found':
      throw new BusinessRuleError('not-found', identityErrorCodes.userNotFound, '登录账号不存在');
    case 'username-exists':
      throw new BusinessRuleError(
        'conflict',
        identityErrorCodes.usernameExists,
        '登录名已存在，请使用其他登录名',
      );
    case 'role-not-found':
      throw new BusinessRuleError(
        'invalid-input',
        identityErrorCodes.roleNotFound,
        '所选角色不存在或已停用',
      );
    case 'concurrent-modification':
      throw new BusinessRuleError(
        'conflict',
        identityErrorCodes.concurrentModification,
        '用户信息或角色已变更，请刷新后核对',
      );
    case 'self-lockout':
      throw new BusinessRuleError(
        'conflict',
        identityRoleErrorCodes.selfLockout,
        '不能移除当前登录账号最后一个已启用的全权限角色',
      );
    case 'self-disable-not-allowed':
      throw new BusinessRuleError(
        'conflict',
        identityErrorCodes.selfDisableNotAllowed,
        '不能停用当前登录账号',
      );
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
