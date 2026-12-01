import type { IdentitySession, IdentitySessionKey } from '../../domain/identity.js';

export interface RefreshSecret {
  value: string;
  digest: Uint8Array;
}

export type AccessTokenVerification =
  | { kind: 'verified'; session: IdentitySessionKey; expired: boolean }
  | { kind: 'invalid' };

export abstract class IdentityCredentials {
  abstract hashPassword(password: string): Promise<string>;
  abstract verifyPassword(password: string, hash: string | undefined): Promise<boolean>;
  abstract createRefreshSecret(): RefreshSecret;
  abstract digestRefreshSecret(secret: string): Uint8Array;
  abstract sessionExpiresAt(): Date;
  abstract prepareAccessTokenIssuer(): (session: IdentitySession) => string;
  abstract verifyAccessToken(accessToken: string): AccessTokenVerification;
}
