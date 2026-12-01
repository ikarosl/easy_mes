import type {
  IdentityPrincipal,
  IdentitySession,
  IdentitySessionKey,
} from '../../domain/identity.js';

export interface UserCredential {
  userId: string;
  passwordHash: string;
}

export type UserManagementCommand =
  | { kind: 'resetPassword'; passwordHash: string }
  | { kind: 'disableUser' };

export type UserManagementResult = 'updated' | 'session-revoked' | 'forbidden' | 'not-found';

export abstract class IdentityRepository {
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
