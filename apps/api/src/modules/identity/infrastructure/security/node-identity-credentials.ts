import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  IdentityCredentials,
  type AccessTokenVerification,
  type RefreshSecret,
} from '../../application/ports/identity-credentials.js';
import type { IdentitySession } from '../../domain/identity.js';
import { hashIdentityPassword, verifyIdentityPassword } from './password.js';

const defaultAccessTtl = 15 * 60;
const defaultSessionTtl = 7 * 24 * 60 * 60;
const maxSessionTimestamp = Date.parse('9999-12-31T23:59:59.999+08:00');

type IdentityAccessClaims = JwtPayload & {
  token_use: 'access';
  sub: string;
  sid: string;
  exp: number;
  iat: number;
};

@Injectable()
export class NodeIdentityCredentials extends IdentityCredentials {
  hashPassword(password: string): Promise<string> {
    return hashIdentityPassword(password);
  }

  verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
    return verifyIdentityPassword(password, hash);
  }

  createRefreshSecret(): RefreshSecret {
    const value = randomBytes(32).toString('base64url');
    return { value, digest: this.digestRefreshSecret(value) };
  }

  digestRefreshSecret(secret: string): Uint8Array {
    return createHash('sha256').update(secret, 'ascii').digest();
  }

  sessionExpiresAt(): Date {
    const ttl = readLifetime('REFRESH_TOKEN_TTL_SECONDS', defaultSessionTtl);
    const timestamp = Date.now() + ttl * 1000;
    if (timestamp > maxSessionTimestamp) {
      throw new Error('REFRESH_TOKEN_TTL_SECONDS 超出会话有效期范围');
    }
    return new Date(timestamp);
  }

  prepareAccessTokenIssuer(): (session: IdentitySession) => string {
    const secret = readSigningSecret();
    if (!secret) throw new Error('JWT_SECRET 必须包含至少 32 字节的签名密钥');
    const tokenTtl = readLifetime('ACCESS_TOKEN_TTL_SECONDS', defaultAccessTtl);
    const { issuer, audience } = tokenScope();
    return ({ principal, expiresAt }) => {
      const issuedAt = unixTime();
      const expires = Math.min(issuedAt + tokenTtl, Math.ceil(expiresAt.getTime() / 1000));
      return jwt.sign(
        { token_use: 'access', sid: principal.sessionId, iat: issuedAt, exp: expires },
        secret,
        { algorithm: 'HS256', subject: principal.userId, issuer, audience },
      );
    };
  }

  verifyAccessToken(accessToken: string): AccessTokenVerification {
    const secret = readSigningSecret();
    if (!secret) return { kind: 'invalid' };

    const now = unixTime();
    let payload: string | JwtPayload;
    try {
      // A signed, expired token must still point to a live session to qualify for refresh.
      payload = jwt.verify(accessToken, secret, {
        algorithms: ['HS256'],
        ...tokenScope(),
        clockTimestamp: now,
        ignoreExpiration: true,
      });
    } catch {
      return { kind: 'invalid' };
    }
    if (!isIdentityAccessClaims(payload)) return { kind: 'invalid' };

    return {
      kind: 'verified',
      session: { userId: payload.sub, sessionId: payload.sid },
      expired: payload.exp <= now,
    };
  }
}

function readSigningSecret(): string | undefined {
  const secret = process.env.JWT_SECRET;
  return secret?.trim() && Buffer.byteLength(secret, 'utf8') >= 32 ? secret : undefined;
}

function tokenScope(): { issuer: string; audience: string } {
  return {
    issuer: process.env.JWT_ISSUER || 'easy-mes-next',
    audience: process.env.JWT_AUDIENCE || 'easy-mes-admin',
  };
}

function readLifetime(name: string, fallback: number): number {
  const seconds = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new Error(name + ' 必须为正整数秒');
  }
  return seconds;
}

function isIdentityAccessClaims(payload: string | JwtPayload): payload is IdentityAccessClaims {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    payload.token_use === 'access' &&
    isDatabaseId(payload.sub) &&
    isDatabaseId(payload.sid) &&
    Number.isSafeInteger(payload.exp) &&
    Number.isSafeInteger(payload.iat)
  );
}

function unixTime(): number {
  return Math.floor(Date.now() / 1000);
}
