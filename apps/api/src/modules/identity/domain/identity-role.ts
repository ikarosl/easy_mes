export const identityRolePermissions = {
  view: 'identity:roles:view',
  create: 'identity:roles:create',
  update: 'identity:roles:update',
  delete: 'identity:roles:delete',
  assignPermissions: 'identity:roles:assign-permissions',
} as const;

export const identityRoleStatuses = {
  enabled: 'enabled',
  disabled: 'disabled',
} as const;

export type IdentityRoleStatus = (typeof identityRoleStatuses)[keyof typeof identityRoleStatuses];

export {
  identityRoleDescriptionMaxLength,
  identityRoleNameMaxLength,
} from '@mes/contracts/identity';
export const identityRoleVersionMax = 4294967295;

export const identityRoleErrorCodes = {
  nameExists: 'IDENTITY_ROLE_NAME_EXISTS',
  codeExists: 'IDENTITY_ROLE_CODE_EXISTS',
  inUse: 'IDENTITY_ROLE_IN_USE',
  selfLockout: 'IDENTITY_SELF_ROLE_LOCKOUT',
} as const;

export interface IdentityRole {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: IdentityRoleStatus;
  updatedAt: string | null;
  version: number;
}

export interface IdentityRoleListItem extends IdentityRole {
  userCount: number;
}

export interface IdentityRolePermissionCatalogEntry {
  parentGroup?: string;
  group: string;
  name: string;
  code: string;
}
