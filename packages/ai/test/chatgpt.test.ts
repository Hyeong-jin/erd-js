// ChatGPT 로그인 규칙: 로그인 주소, 돌아온 값, ID 토큰 서명. 서버와 주고받는 흐름은 apps/vscode-chatgpt가 시험한다
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  authorizeUrl,
  chatGptEndpoints,
  newAttempt,
  readCallback,
  revoke,
  SignInError,
  signedFetch,
  verifyIdToken,
} from '../src/chatgpt.ts';

const endpoints = chatGptEndpoints();
const account = { clientId: 'oaiapp_1', subject: 'u', email: 'a+b@example.com' };

describe('authorizeUrl', () => {
  const options = {
    redirectUri: 'http://127.0.0.1:5000/auth/callback',
    hostId: 'urn:uuid:1',
    appName: 'erd-js ERD Editor',
  };
  it('registers the first time and reuses the issued client later', async () => {
    const attempt = newAttempt();
    const first = await authorizeUrl(endpoints, attempt, options);
    expect(first).toMatch(/^https:\/\/auth\.openai\.com\/api\/accounts\/authorize\?/);
    expect(first).not.toContain('+');
    expect(first).not.toContain(attempt.verifier);
    const query = new URL(first).searchParams;
    expect(query.get('client_id')).toBe('dynamic_agent_client');
    expect(query.get('agent_name_hint')).toBe('erd-js ERD Editor');
    expect(query.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    const again = new URL(
      await authorizeUrl(endpoints, newAttempt(), { ...options, account, consent: true }),
    ).searchParams;
    expect(again.get('client_id')).toBe('oaiapp_1');
    expect(again.has('agent_name_hint')).toBe(false);
    expect(again.get('login_hint')).toBe('a+b@example.com');
    expect(again.get('prompt')).toBe('consent');
    expect(again.get('state')).not.toBe(query.get('state'));
  });
});

describe('readCallback', () => {
  const attempt = newAttempt();
  const read = (values: Record<string, string>, known?: typeof account) =>
    readCallback(
      new URLSearchParams({ state: attempt.state, ...values }),
      attempt,
      endpoints,
      known,
    );
  it('takes only the answer to this attempt', () => {
    expect(read({ code: 'c', client_id: 'oaiapp_2' })).toEqual({ code: 'c', clientId: 'oaiapp_2' });
    expect(read({ code: 'c' }, account)).toEqual({ code: 'c', clientId: 'oaiapp_1' });
    expect(read({ state: 'x', code: 'c', client_id: 'a' })).toBeNull();
    expect(read({ iss: 'https://evil.example', code: 'c', client_id: 'a' })).toBeNull();
  });
  it('refuses an answer that cannot be used', () => {
    for (const answer of [
      read({ error: 'access_denied' }),
      read({ error: 'server_error' }),
      read({ code: 'c', client_id: 'oaiapp_2' }, account),
      read({ code: 'c' }),
      read({ client_id: 'a' }),
      read({ code: 'c', client_id: 'dynamic_agent_client' }),
    ]) {
      expect(answer).toBeInstanceOf(SignInError);
    }
  });
});

describe('verifyIdToken', () => {
  const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
  const real = pair();
  const jwk = (key: KeyObject, more: object = {}) => ({
    ...key.export({ format: 'jwk' }),
    kid: 'k1',
    ...more,
  });
  const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = (key: KeyObject, header: object = {}, claims: object = {}): string => {
    const now = Date.now() / 1000;
    const text = `${b64({ alg: 'RS256', kid: 'k1', ...header })}.${b64({
      iss: endpoints.issuer,
      aud: ['oaiapp_1'],
      exp: now + 60,
      nonce: 'n',
      sub: 'u',
      ...claims,
    })}`;
    return `${text}.${sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
  };
  const check = (text: string, keys: object[] | null = [jwk(real.publicKey)]) => {
    const fetchKeys = vi.fn(() =>
      Promise.resolve(keys ? Response.json({ keys }) : new Response('', { status: 500 })),
    );
    return verifyIdToken({ endpoints, fetch: fetchKeys }, text, {
      clientId: 'oaiapp_1',
      nonce: 'n',
    });
  };

  it('accepts a token signed by the published key', async () => {
    expect(await check(token(real.privateKey))).toEqual({ subject: 'u', email: null });
  });
  it('refuses a token somebody else made or changed', async () => {
    await expect(check(token(pair().privateKey))).rejects.toThrow('(signature)');
    const [head, , signature] = token(real.privateKey).split('.');
    const [, other] = token(real.privateKey, {}, { sub: 'admin' }).split('.');
    await expect(check(`${head}.${other}.${signature}`)).rejects.toThrow('(signature)');
    await expect(check(token(real.privateKey, { alg: 'none' }))).rejects.toThrow('(header)');
    await expect(check(token(real.privateKey, { alg: 'HS256' }))).rejects.toThrow('(header)');
    await expect(check(token(real.privateKey, { kid: 'k2' }))).rejects.toThrow('(key)');
    await expect(check('a.b')).rejects.toThrow('(format)');
  });
  it('refuses when the key is missing, doubled or not for signing', async () => {
    const good = token(real.privateKey);
    const key = jwk(real.publicKey);
    for (const keys of [null, [], [key, key], [{ ...key, use: 'enc' }], [{ ...key, kty: 'EC' }]]) {
      await expect(check(good, keys)).rejects.toThrow('(key)');
    }
  });
  it('refuses a token that is not valid yet or is for several apps', async () => {
    const later = { nbf: Date.now() / 1000 + 600 };
    await expect(check(token(real.privateKey, {}, later))).rejects.toThrow('(time)');
    const many = { aud: ['oaiapp_1', 'other'] };
    await expect(check(token(real.privateKey, {}, many))).rejects.toThrow('(audience)');
  });
});

describe('requests', () => {
  it('retries a failed sign-out only when the server may recover', async () => {
    const wait = vi.fn(() => Promise.resolve());
    const attempt = async (...statuses: number[]) => {
      const answer = vi.fn(() =>
        Promise.resolve(new Response(null, { status: statuses.shift() ?? 500 })),
      );
      const done = await revoke({ endpoints, fetch: answer }, 'c', 'r', wait);
      return [done, answer.mock.calls.length];
    };
    expect(await attempt(503, 200)).toEqual([true, 2]);
    expect(await attempt(500, 500, 500)).toEqual([false, 3]);
    expect(await attempt(400)).toEqual([false, 1]);
  });

  it('sends the token only in the header and never follows a redirect', async () => {
    const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 401 })));
    const token = vi.fn((rejected?: string) => Promise.resolve(rejected ? 'new' : 'old'));
    const answer = await signedFetch(send, token)('https://x/y', { headers: { a: 'b' } });
    expect(answer.status).toBe(401);
    expect(
      send.mock.calls.map(([url, init]) => [
        url,
        new Headers(init?.headers).get('authorization'),
        init?.redirect,
      ]),
    ).toEqual([
      ['https://x/y', 'Bearer old', 'error'],
      ['https://x/y', 'Bearer new', 'error'],
    ]);
  });
});
