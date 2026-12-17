import type {
  IdentityPrincipal,
  IdentitySession,
  IdentitySessionKey,
  IdentityUserStatus,
} from '../../domain/identity.js';

export interface IdentityUserListFilter {
  keyword?: string;
  username?: string;
  displayName?: string;
  roleId?: string;
  status?: IdentityUserStatus;
  page: number;
  pageSize: number;
}

export interface IdentityRoleOption {
  id: string;
  name: string;
}

export interface IdentityUserNames {
  username: string;
  displayName: string;
}

export interface IdentityUserListItem extends IdentityUserNames {
  id: string;
  enabled: boolean;
  roles: IdentityRoleOption[];
  lastLoginAt: string | null;
}

export interface IdentityUserPage {
  items: IdentityUserListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface IdentityUserOption {
  id: string;
  displayName: string;
  enabled: boolean;
}

export type IdentityUserOptionFilter = Pick<
  IdentityUserListFilter,
  'keyword' | 'page' | 'pageSize'
> & { requiredPermissions?: readonly string[] };

export type IdentityUserOptionPage = Omit<IdentityUserPage, 'items'> & {
  items: IdentityUserOption[];
};

export interface UserCredential {
  userId: string;
  passwordHash: string;
}

export interface IdentityUserRegistration extends IdentityUserNames {
  enabled: boolean;
  roleIds: string[];
  passwordHash: string;
}

export interface IdentityUserUpdate extends IdentityUserNames {
  expectedUsername: string;
  expectedDisplayName: string;
}

export interface IdentityRoleAssignment {
  roleIds: string[];
  expectedRoleIds: string[];
}

export interface IdentityUserPasswordReset {
  userId: string;
  passwordHash: string;
}

export type UserManagementCommand =
  | ({ kind: 'updateUser' } & IdentityUserUpdate)
  | ({ kind: 'assignRoles' } & IdentityRoleAssignment)
  | { kind: 'enableUser' | 'disableUser' };

export type UserManagementFailure =
  | 'session-revoked'
  | 'forbidden'
  | 'not-found'
  | 'username-exists'
  | 'role-not-found'
  | 'concurrent-modification'
  | 'self-disable-not-allowed'
  | 'self-lockout';

export type UserManagementResult = 'updated' | UserManagementFailure;

export abstract class IdentityRepository {
  abstract listUsers(filter: IdentityUserListFilter): Promise<IdentityUserPage>;

  abstract listUserOptions(filter: IdentityUserOptionFilter): Promise<IdentityUserOptionPage>;

  abstract findUserOptions(ids: readonly string[]): Promise<Map<string, IdentityUserOption>>;

  abstract lockEnabledUser(id: string, requiredPermissions?: readonly string[]): Promise<boolean>;

  abstract listRoles(assignmentPermissions?: readonly string[]): Promise<IdentityRoleOption[]>;

  abstract createUser(
    session: IdentitySessionKey,
    registration: IdentityUserRegistration,
  ): Promise<{ id: string } | UserManagementFailure>;

  abstract resetUserPasswords(
    session: IdentitySessionKey,
    resets: readonly IdentityUserPasswordReset[],
  ): Promise<UserManagementResult>;

  abstract findLoginCredential(username: string): Promise<UserCredential | undefined>;

  abstract findSessionCredential(session: IdentitySessionKey): Promise<UserCredential | undefined>;

  abstract createSession(
    credential: UserCredential,
    refreshDigest: Uint8Array,
    expiresAt: Date,
  ): Promise<IdentitySession | undefined>;

  abstract findPrincipal(session: IdentitySessionKey): Promise<IdentityPrincipal | undefined>;

  abstract rotateSession(
    sessionId: string,
    currentDigest: Uint8Array,
    nextDigest: Uint8Array,
  ): Promise<IdentitySession | undefined>;

  abstract revokeSession(
    sessionId: string,
    refreshDigest: Uint8Array,
    authorizedSession: IdentitySessionKey | undefined,
  ): Promise<'revoked-or-inactive' | 'invalid-refresh-token'>;

  abstract changePassword(
    session: IdentitySessionKey,
    currentHash: string,
    nextHash: string,
  ): Promise<boolean>;

  abstract manageUser(
    session: IdentitySessionKey,
    targetId: string,
    command: UserManagementCommand,
  ): Promise<UserManagementResult>;
}
