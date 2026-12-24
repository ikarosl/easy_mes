import { textLength } from '@mes/contracts/text';
import { permissionMatches } from '@mes/utils';
import { Inject, Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import {
  type IdentityRolePermissionCatalogEntry,
  identityRoleDescriptionMaxLength,
  identityRoleNameMaxLength,
  identityRoleErrorCodes,
  identityRolePermissions,
  identityRoleStatuses,
  identityRoleVersionMax,
} from '../domain/identity-role.js';
import {
  type IdentityPrincipal,
  identityErrorCodes,
  identityNameMaxLength,
  normalizeIdentityDisplayName,
} from '../domain/identity.js';
import { identityRolePermissionCatalog } from './identity-role-permission-catalog.js';
import { identityRoleTemplates, type IdentityRoleTemplate } from './identity-role-templates.js';
import {
  IDENTITY_ROLE_REPOSITORY,
  type IdentityRoleChange,
  type IdentityRoleFailure,
  type IdentityRoleFields,
  type IdentityRoleListFilter,
  type IdentityRolePage,
  type IdentityRolePermissionInput,
  type IdentityRoleRepository,
} from './ports/identity-role.repository.js';

type UpdateRoleInput = IdentityRoleFields & { version: number };

interface RolePermissions {
  permissionCodes: string[];
  version: number;
  catalog: IdentityRolePermissionCatalogEntry[];
  templates: IdentityRoleTemplate[];
}

@Injectable()
export class IdentityRoleService {
  constructor(
    @Inject(IDENTITY_ROLE_REPOSITORY) private readonly repository: IdentityRoleRepository,
  ) {}

  list(query: IdentityRoleListFilter): Promise<IdentityRolePage> {
    return this.repository.list({
      ...query,
      description: query.description?.trim() || undefined,
      name: query.name?.trim() || undefined,
      code: query.code?.trim() || undefined,
    });
  }

  async create(actor: IdentityPrincipal, body: IdentityRoleFields): Promise<{ id: string }> {
    assertPermission(actor, identityRolePermissions.create);
    const result = await this.repository.create(actor, normalizeFields(body));
    if (typeof result === 'string') throwRoleFailure(result);
    return result;
  }

  update(actor: IdentityPrincipal, roleId: string, body: UpdateRoleInput): Promise<void> {
    return this.change(actor, roleId, {
      kind: 'update',
      fields: normalizeFields(body),
      version: body.version,
    });
  }

  remove(actor: IdentityPrincipal, roleId: string, version: number): Promise<void> {
    return this.change(actor, roleId, { kind: 'delete', version });
  }

  async getPermissions(actor: IdentityPrincipal, roleId: string): Promise<RolePermissions> {
    assertPermission(actor, identityRolePermissions.assignPermissions);
    assertRoleId(roleId);
    const state = await this.repository.getPermissions(actor, roleId);
    if (typeof state === 'string') throwRoleFailure(state);
    return {
      permissionCodes: state.permissionCodes,
      version: state.version,
      templates: identityRoleTemplates.filter(({ permissionCodes }) =>
        permissionCodes.every((code) => permissionMatches(state.actorPermissions, code)),
      ),
      catalog: identityRolePermissionCatalog.filter(({ code }) =>
        permissionMatches(state.actorPermissions, code),
      ),
    };
  }

  setPermissions(
    actor: IdentityPrincipal,
    roleId: string,
    { version, permissionCodes }: IdentityRolePermissionInput,
  ): Promise<void> {
    if (
      new Set(permissionCodes).size !== permissionCodes.length ||
      permissionCodes.some(
        (code) => code.length === 0 || code.length > 128 || /[^\x00-\x7F]/.test(code),
      )
    ) {
      throw invalidInput('权限编码无效或重复');
    }
    return this.change(actor, roleId, { kind: 'assignPermissions', version, permissionCodes });
  }

  private async change(
    actor: IdentityPrincipal,
    roleId: string,
    command: IdentityRoleChange,
  ): Promise<void> {
    assertPermission(actor, identityRolePermissions[command.kind]);
    assertRoleId(roleId);
    if (
      !Number.isInteger(command.version) ||
      command.version < 1 ||
      command.version > identityRoleVersionMax
    ) {
      throw invalidInput('角色版本无效');
    }
    const result = await this.repository.change(actor, roleId, command);
    if (result !== 'updated') throwRoleFailure(result);
  }
}

function normalizeFields(fields: IdentityRoleFields): IdentityRoleFields {
  const name = normalizeIdentityDisplayName(fields.name);
  const code = normalizeIdentityDisplayName(fields.code);
  if (!name || textLength(name) > identityRoleNameMaxLength) {
    throw invalidInput(`角色名称须为 1 至 ${identityRoleNameMaxLength} 个字符`);
  }
  if (!code) {
    throw invalidInput(`角色编码须为 1 至 ${identityNameMaxLength} 个字符`);
  }
  const { status } = fields;
  if (status !== identityRoleStatuses.enabled && status !== identityRoleStatuses.disabled) {
    throw invalidInput('角色状态无效');
  }
  const description = fields.description?.trim() ?? fields.description;
  if (
    description &&
    (textLength(description) > identityRoleDescriptionMaxLength ||
      /[\uD800-\uDFFF]/u.test(description))
  ) {
    throw invalidInput('角色说明最多可输入 ' + identityRoleDescriptionMaxLength + ' 个字符');
  }
  return { name, code, status, description: description === '' ? null : description };
}

function invalidInput(message: string): BusinessRuleError {
  return new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);
}

function assertRoleId(roleId: string): void {
  if (!isDatabaseId(roleId)) throw invalidInput('角色 ID 无效');
}

function assertPermission(actor: IdentityPrincipal, permission: string): void {
  if (!permissionMatches(actor.permissions, permission)) throwRoleFailure('forbidden');
}

function throwRoleFailure(failure: IdentityRoleFailure): never {
  switch (failure) {
    case 'session-revoked':
      throw new BusinessRuleError(
        'unauthorized',
        identityErrorCodes.sessionRevoked,
        '登录会话已失效，请重新登录',
      );
    case 'forbidden':
      throw new BusinessRuleError('forbidden', identityErrorCodes.forbidden, '无权执行此操作');
    case 'not-found':
      throw new BusinessRuleError('not-found', identityErrorCodes.roleNotFound, '角色不存在');
    case 'name-exists':
      throw new BusinessRuleError(
        'conflict',
        identityRoleErrorCodes.nameExists,
        '角色名称已存在，请使用其他名称',
      );
    case 'code-exists':
      throw new BusinessRuleError(
        'conflict',
        identityRoleErrorCodes.codeExists,
        '角色编码已存在，请使用其他编码',
      );
    case 'concurrent-modification':
      throw new BusinessRuleError(
        'conflict',
        identityErrorCodes.concurrentModification,
        '角色已被修改，请刷新后核对最新版本',
      );
    case 'role-in-use':
      throw new BusinessRuleError(
        'conflict',
        identityRoleErrorCodes.inUse,
        '角色仍有关联账号，不能删除',
      );
    case 'self-lockout':
      throw new BusinessRuleError(
        'conflict',
        identityRoleErrorCodes.selfLockout,
        '此操作会使当前账号失去已有权限',
      );
    case 'unknown-permission':
      throw invalidInput('只能新增已登记的权限');
  }
}
