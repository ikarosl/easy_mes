import type { ServerResponse } from 'node:http';

export const refreshCookieSecurityScheme = 'refreshCookie';

const defaultPath = '/api/auth';
const cookieNamePattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const authCookiePaths = ['/', '/api', '/api/', defaultPath, `${defaultPath}/`];

export class RefreshCookie {
  readonly name: string;
  private readonly attributes: string;

  constructor() {
    this.name = process.env.REFRESH_TOKEN_COOKIE_NAME ?? 'easy_mes_refresh_token';
    const path = process.env.REFRESH_TOKEN_COOKIE_PATH ?? defaultPath;
    const secureSetting = process.env.REFRESH_TOKEN_COOKIE_SECURE;

    if (!cookieNamePattern.test(this.name)) {
      throw new Error('REFRESH_TOKEN_COOKIE_NAME 必须是有效的 Cookie 名称');
    }
    if (!authCookiePaths.includes(path)) {
      throw new Error('REFRESH_TOKEN_COOKIE_PATH 必须覆盖 /api/auth');
    }
    if (secureSetting !== undefined && secureSetting !== 'true' && secureSetting !== 'false') {
      throw new Error('REFRESH_TOKEN_COOKIE_SECURE 必须为 true 或 false');
    }

    const secure = process.env.NODE_ENV === 'production' || secureSetting === 'true';
    if (
      (this.name.startsWith('__Secure-') && !secure) ||
      (this.name.startsWith('__Host-') && (!secure || path !== '/'))
    ) {
      throw new Error('刷新 Cookie 设置不符合 Cookie 名称前缀要求');
    }

    this.attributes = `Path=${path}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
  }

  read(header: string | undefined): string | undefined {
    const prefix = `${this.name}=`;
    const matches = header
      ?.split(';')
      .map((entry) => entry.trim())
      .filter((entry) => entry.startsWith(prefix));
    if (matches?.length !== 1) return undefined;

    try {
      return decodeURIComponent(matches[0].slice(prefix.length)) || undefined;
    } catch {
      return undefined;
    }
  }

  set(response: ServerResponse, token: string, expiresAt: Date): void {
    const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
    this.append(response, encodeURIComponent(token), maxAge, expiresAt);
  }

  clear(response: ServerResponse): void {
    this.append(response, '', 0, new Date(0));
  }

  private append(response: ServerResponse, value: string, maxAge: number, expiresAt: Date): void {
    response.appendHeader(
      'Set-Cookie',
      `${this.name}=${value}; ${this.attributes}; Max-Age=${maxAge}; Expires=${expiresAt.toUTCString()}`,
    );
  }
}
