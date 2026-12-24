import type { IdentityRoleListItem, IdentityRoleStatus } from '../../domain/identity-role.js';
import type { IdentitySessionKey } from '../../domain/identity.js';

export const IDENTITY_ROLE_REPOSITORY = Symbol('IdentityRoleRepository');

export interface IdentityRoleListFilter {
  description?: string;
  name?: string;
  code?: string;
  status?: IdentityRoleStatus;
  page: number;
  pageSize: number;
}

export interface IdentityRolePage {
  items: IdentityRoleListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface IdentityRoleFields {
  name: string;
  code: string;
  description?: string | null;
  status: IdentityRoleStatus;
}

export interface IdentityRolePermissionInput {
  version: number;
  permissionCodes: readonly string[];
}

export type IdentityRoleChange = { version: number } & (
  | { kind: 'update'; fields: IdentityRoleFields }
  | { kind: 'delete' }
  | { kind: 'assignPermissions'; permissionCodes: readonly string[] }
);

export interface IdentityRolePermissionState {
  permissionCodes: string[];
  actorPermissions: ReadonlySet<string>;
  version: number;
}

export type IdentityRoleFailure =
  | 'session-revoked'
  | 'forbidden'
  | 'not-found'
  | 'name-exists'
  | 'code-exists'
  | 'concurrent-modification'
  | 'role-in-use'
  | 'self-lockout'
  | 'unknown-permission';

export interface IdentityRoleRepository {
  list(filter: IdentityRoleListFilter): Promise<IdentityRolePage>;
  create(
    session: IdentitySessionKey,
    fields: IdentityRoleFields,
  ): Promise<{ id: string } | IdentityRoleFailure>;
  change(
    session: IdentitySessionKey,
    roleId: string,
    command: IdentityRoleChange,
  ): Promise<'updated' | IdentityRoleFailure>;
  getPermissions(
    session: IdentitySessionKey,
    roleId: string,
  ): Promise<IdentityRolePermissionState | IdentityRoleFailure>;
}
