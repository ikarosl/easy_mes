import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios from 'axios';
import { AuthClient, type AuthSession } from '@mes/auth-client';

test('keeps the access token in the injected memory session', async () => {
  let session: AuthSession<{ id: string }> | null = null;
  const user = { id: '1' };
  const claims = Buffer.from(
    JSON.stringify({ sid: '1', exp: Math.floor(Date.now() / 1000) + 60 }),
  ).toString('base64url');
  const accessToken = ['test', claims, 'fixture'].join('.');
  const client = new AuthClient({
    request: axios.create(),
    api: {
      login: async () => ({ user, accessToken }),
      refresh: async () => {
        throw new Error('unexpected refresh');
      },
      logout: async () => {},
      me: async () => user,
    },
    getSession: () => session,
    setSession: (value) => {
      session = value;
    },
    isUser: (value): value is typeof user => value === user,
  });
  try {
    await client.login({ username: 'a', password: 'secret' });
    assert.equal((session as AuthSession<typeof user> | null)?.accessToken, accessToken);
  } finally {
    client.dispose();
  }
});
