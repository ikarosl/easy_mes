import { AuthClient, type AuthSession, type SessionLossReason } from '@mes/auth-client';
import { permissionMatches } from '@mes/utils';
import { defineStore } from 'pinia';
import { onScopeDispose, ref, shallowRef } from 'vue';
import { getRequestError, http } from '../api/http';
import {
  getCurrentUser,
  login,
  logout as logoutSession,
  refreshSession,
} from '../api/generated/auth';
import type { IdentityUserDto } from '../api/generated/api.schemas';

type AuthStatus = 'uninitialized' | 'restoring' | 'authenticated' | 'anonymous' | 'unavailable';
interface SessionNotice {
  kind: 'signed-in' | 'closed';
  sessionId: string;
}
const sessionIdPattern = /^[1-9][0-9]{0,19}$/;

export const useAuthStore = defineStore('auth', () => {
  const user = shallowRef<IdentityUserDto | null>(null);
  const rejectedPagePermissions = shallowRef<ReadonlySet<string>>(new Set());
  const status = ref<AuthStatus>('uninitialized');
  const sessionGeneration = ref(0);
  const restoredSession = ref(false);
  const sessionLossReason = ref<SessionLossReason | null>(null);
  let session: AuthSession<IdentityUserDto> | null = null;
  const channel =
    typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('easy-mes-auth')
      : undefined;

  const client = new AuthClient<IdentityUserDto>({
    request: http,
    api: {
      login: async (input) => (await login(input, { skipErrorHandling: true })).data,
      refresh: async () => (await refreshSession({ skipErrorHandling: true })).data,
      me: async (onAuthenticatedSend) =>
        (await getCurrentUser({ onAuthenticatedSend, skipErrorHandling: true })).data,
      logout: async (token) => {
        await logoutSession({
          headers: { Authorization: 'Bearer ' + token },
          skipErrorHandling: true,
        });
      },
    },
    isUser: isIdentityUser,
    getSession: () => session,
    setSession(next, reason) {
      // 令牌续期可能沿用当前资料，只有新资料或不同会话才能恢复页面权限。
      const profileChanged =
        next?.generation !== session?.generation || next?.user !== session?.user;
      if (next) sessionGeneration.value = next.generation;
      else if (session) sessionGeneration.value++;
      if (!next || !session) restoredSession.value = !!next && status.value === 'restoring';
      session = next;
      user.value = next?.user ?? null;
      if (profileChanged && rejectedPagePermissions.value.size) {
        rejectedPagePermissions.value = new Set();
      }
      sessionLossReason.value = reason ?? null;
      status.value = next ? 'authenticated' : 'anonymous';
    },
    notify: (kind, sessionId) => channel?.postMessage({ kind, sessionId }),
  });

  channel?.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (!session || !isSessionNotice(data)) return;
    if (data.kind === 'closed' && data.sessionId === session.sessionId)
      client.clearSession('SESSION_REVOKED');
    if (data.kind === 'signed-in' && BigInt(data.sessionId) > BigInt(session.sessionId))
      client.clearSession('SESSION_CHANGED');
  });

  onScopeDispose(() => {
    channel?.close();
    client.dispose();
  });

  async function restore(): Promise<void> {
    if (status.value === 'authenticated' || status.value === 'anonymous') return;
    status.value = 'restoring';
    try {
      await client.restoreSession();
    } catch (cause: unknown) {
      if (status.value !== 'restoring') return;
      const error = getRequestError(cause);
      if (
        error.status === 401 &&
        (error.code === 'INVALID_REFRESH_TOKEN' || error.code === 'SESSION_REVOKED')
      )
        client.clearSession();
      else status.value = 'unavailable';
    }
  }
  async function signIn(username: string, password: string): Promise<void> {
    await client.login({ username, password });
  }
  function hasPermission(permission: string) {
    return (
      !rejectedPagePermissions.value.has(permission) &&
      permissionMatches(user.value?.permissions ?? [], permission)
    );
  }
  async function refreshCurrentUser(generation: number) {
    if (session?.generation === generation) await client.me();
  }
  function rejectPagePermission(permission: string) {
    if (!session || !hasPermission(permission)) return;
    rejectedPagePermissions.value = new Set([...rejectedPagePermissions.value, permission]);
    void refreshCurrentUser(session.generation).catch(() => undefined);
  }

  return {
    user,
    status,
    sessionGeneration,
    restoredSession,
    sessionLossReason,
    restore,
    signIn,
    logout: () => client.logout(),
    hasPermission,
    invalidateSession: (generation: number) => client.invalidateSession(generation),
    refreshCurrentUser,
    rejectPagePermission,
  };
});

function isIdentityUser(value: unknown): value is IdentityUserDto {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'username' in value &&
    typeof value.username === 'string' &&
    'displayName' in value &&
    typeof value.displayName === 'string' &&
    'permissions' in value &&
    Array.isArray(value.permissions) &&
    value.permissions.every((permission: unknown) => typeof permission === 'string')
  );
}

function isSessionNotice(value: unknown): value is SessionNotice {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    (value.kind === 'signed-in' || value.kind === 'closed') &&
    'sessionId' in value &&
    typeof value.sessionId === 'string' &&
    sessionIdPattern.test(value.sessionId)
  );
}
