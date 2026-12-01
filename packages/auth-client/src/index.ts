import {
  AxiosHeaders,
  isAxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';

export interface AuthSession<User> {
  user: User;
  accessToken: string;
  sessionId: string;
  generation: number;
  expiresAt: number;
}

export interface AuthGrant<User> {
  user: User;
  accessToken: string;
}

export interface AuthApi<User> {
  login(input: { username: string; password: string }): Promise<AuthGrant<User>>;
  refresh(): Promise<AuthGrant<User>>;
  me(onSend: () => void): Promise<User>;
  logout(accessToken: string): Promise<void>;
}

export type SessionLossReason = 'SESSION_REVOKED' | 'SESSION_CHANGED';
export interface AuthClientOptions<User> {
  request: AxiosInstance;
  api: AuthApi<User>;
  getSession(): AuthSession<User> | null;
  setSession(session: AuthSession<User> | null, reason?: SessionLossReason): void;
  isUser(value: unknown): value is User;
  notify?(kind: 'signed-in' | 'closed', sessionId: string): void;
}

export interface AuthRequestConfig extends AxiosRequestConfig {
  skipAuth?: boolean;
  onAuthenticatedSend?: () => void;
}
interface TrackedRequest extends InternalAxiosRequestConfig {
  skipAuth?: boolean;
  onAuthenticatedSend?: () => void;
  authGeneration?: number;
  sentToken?: string;
  authRetried?: boolean;
}

export class AuthClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 401,
  ) {
    super(message);
  }
}

function changed() {
  return new AuthClientError('登录会话已变化，请重新操作。', 'SESSION_CHANGED');
}

function authFailure(error: unknown) {
  if (isAxiosError(error))
    return { status: error.response?.status, code: error.response?.data?.code };
  if (error && typeof error === 'object' && 'status' in error && 'code' in error) return error;
  return undefined;
}

async function withRefreshCookie<T>(request: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('easy-mes-refresh-cookie', request);
  }
  return request();
}

function readToken(token: string) {
  // The server authenticates this token. These claims only coordinate expiry and session changes.
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return;
    const claims = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')));
    if (
      typeof claims?.sid === 'string' &&
      /^[1-9][0-9]{0,19}$/.test(claims.sid) &&
      Number.isFinite(claims.exp)
    ) {
      return { sessionId: claims.sid as string, expiresAt: claims.exp * 1000 };
    }
  } catch {
    return;
  }
}

const REFRESH_LEEWAY_MS = 30_000;

export class AuthClient<User extends { id: string }> {
  private refreshPromise?: Promise<AuthSession<User>>;
  private sessionVersion = 0;
  private profileRequest = 0;
  private profileRead = 0;
  private action?: 'login' | 'logout';
  private readonly requestHook: number;
  private readonly responseHook: number;

  constructor(private readonly options: AuthClientOptions<User>) {
    const { request } = options;
    this.requestHook = request.interceptors.request.use(async (config: TrackedRequest) => {
      if (config.skipAuth) return config;
      const session = this.current(config.authGeneration);
      const fresh =
        !config.authRetried && session.expiresAt - Date.now() <= REFRESH_LEEWAY_MS
          ? await this.refresh(session)
          : session;
      this.current(fresh.generation);
      config.headers = AxiosHeaders.from(config.headers);
      config.headers.set('Authorization', 'Bearer ' + fresh.accessToken);
      config.authGeneration = fresh.generation;
      config.sentToken = fresh.accessToken;
      config.onAuthenticatedSend?.();
      return config;
    });
    this.responseHook = request.interceptors.response.use(
      (response) => {
        const config = response.config as TrackedRequest;
        if (!config.skipAuth) this.current(config.authGeneration, false);
        return response;
      },
      async (error: unknown) => {
        const config = isAxiosError(error)
          ? (error.config as TrackedRequest | undefined)
          : undefined;
        if (!config || config.skipAuth) throw error;
        const current = this.current(config.authGeneration, false);
        const reason = authFailure(error);
        if (reason?.status !== 401) throw error;
        if (reason.code === 'SESSION_REVOKED') this.invalidateSession(current.generation);
        if (reason.code !== 'ACCESS_TOKEN_EXPIRED' || config.authRetried || config.signal?.aborted)
          throw error;
        if (current.accessToken === config.sentToken) await this.refresh(current);
        this.current(current.generation);
        config.authRetried = true;
        return request.request(config);
      },
    );
  }

  private current(expectedGeneration?: number, requireIdle = true): AuthSession<User> {
    const session = this.options.getSession();
    if (expectedGeneration !== undefined && session?.generation !== expectedGeneration)
      throw changed();
    if (!session) throw new AuthClientError('请先登录。', 'UNAUTHORIZED');
    if (requireIdle && this.action)
      throw new AuthClientError('登录状态正在更新，请稍后重试。', 'AUTH_OPERATION_PENDING', 0);
    return session;
  }

  private apply(
    data: AuthGrant<User>,
    version: number,
    expected?: AuthSession<User>,
    profileRequest = this.profileRequest,
  ) {
    if (this.sessionVersion !== version) throw changed();
    const claims = typeof data?.accessToken === 'string' ? readToken(data.accessToken) : undefined;
    if (!claims || !this.options.isUser(data.user)) {
      throw new AuthClientError(
        '登录服务返回了无效响应，请稍后重试。',
        'INVALID_SESSION_RESPONSE',
        0,
      );
    }
    if (
      expected &&
      (expected.sessionId !== claims.sessionId || expected.user.id !== data.user.id)
    ) {
      this.clearSession('SESSION_CHANGED');
      throw changed();
    }
    const session = {
      ...claims,
      user:
        expected && profileRequest !== this.profileRequest
          ? this.current(expected.generation, false).user
          : data.user,
      accessToken: data.accessToken,
      generation: expected?.generation ?? ++this.sessionVersion,
    };
    this.options.setSession(session);
    return session;
  }

  async login(input: { username: string; password: string }) {
    this.startAction('login');
    try {
      await this.refreshPromise?.catch(() => undefined);
      return await withRefreshCookie(async () => {
        const version = this.sessionVersion;
        const session = this.apply(await this.options.api.login(input), version);
        this.options.notify?.('signed-in', session.sessionId);
        return session;
      });
    } finally {
      this.action = undefined;
    }
  }

  restoreSession() {
    if (this.action) throw changed();
    return this.refresh(this.options.getSession() ?? undefined);
  }

  private refresh(expected?: AuthSession<User>): Promise<AuthSession<User>> {
    if (this.refreshPromise) return this.refreshPromise;
    const version = this.sessionVersion;
    this.refreshPromise = withRefreshCookie(async () => {
      if (version !== this.sessionVersion) throw changed();
      const profileRequest = ++this.profileRequest;
      const grant = await this.options.api.refresh();
      if (!expected && this.action) throw changed();
      return this.apply(grant, version, expected, profileRequest);
    })
      .catch((error: unknown) => {
        if (!expected) throw error;
        if (this.sessionVersion !== version) throw changed();
        const failure = authFailure(error);
        if (
          failure?.status === 401 &&
          (failure.code === 'INVALID_REFRESH_TOKEN' || failure.code === 'SESSION_REVOKED')
        ) {
          if (failure.code === 'SESSION_REVOKED') this.invalidateSession(expected.generation);
          else this.clearSession('SESSION_REVOKED');
          throw new AuthClientError('登录会话已失效，请重新登录。', 'SESSION_REVOKED');
        }
        throw new AuthClientError(
          '登录续期暂时不可用，请稍后重试。',
          'SESSION_REFRESH_UNAVAILABLE',
        );
      })
      .finally(() => {
        this.refreshPromise = undefined;
      });
    return this.refreshPromise;
  }

  async me() {
    const current = this.current();
    const read = ++this.profileRead;
    let request = ++this.profileRequest;
    const user = await this.options.api.me(() => {
      // A refresh can run before Axios sends or retries this profile request.
      if (read === this.profileRead) request = ++this.profileRequest;
    });
    const latest = this.current(current.generation);
    if (read !== this.profileRead || request !== this.profileRequest) return;
    if (!this.options.isUser(user) || latest.user.id !== user.id) throw changed();
    this.options.setSession({ ...latest, user });
  }

  async logout() {
    const previous = this.options.getSession();
    if (!previous) return;
    this.startAction('logout');
    try {
      await this.refreshPromise?.catch(() => undefined);
      await withRefreshCookie(async () => {
        const current = this.options.getSession();
        if (current?.generation !== previous.generation) throw changed();
        await this.options.api.logout(current.accessToken);
        this.clearSession();
        this.options.notify?.('closed', previous.sessionId);
      });
    } catch (error) {
      const failure = authFailure(error);
      if (
        failure?.status !== 401 ||
        (failure.code !== 'SESSION_REVOKED' && failure.code !== 'INVALID_REFRESH_TOKEN')
      )
        throw error;
      this.clearSession();
    } finally {
      this.action = undefined;
    }
  }

  private startAction(action: 'login' | 'logout') {
    if (this.action)
      throw new AuthClientError('登录状态正在更新，请稍后重试。', 'AUTH_OPERATION_PENDING', 0);
    this.action = action;
  }

  clearSession(reason?: SessionLossReason) {
    this.sessionVersion++;
    this.options.setSession(null, this.action === 'logout' ? undefined : reason);
  }

  invalidateSession(generation: number) {
    const session = this.options.getSession();
    if (!session || session.generation !== generation) return;
    this.clearSession('SESSION_REVOKED');
    this.options.notify?.('closed', session.sessionId);
  }

  dispose() {
    this.options.request.interceptors.request.eject(this.requestHook);
    this.options.request.interceptors.response.eject(this.responseHook);
    this.sessionVersion++;
  }
}
