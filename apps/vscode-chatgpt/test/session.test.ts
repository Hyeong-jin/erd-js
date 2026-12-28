// 로그인부터 요청, 갱신, 로그아웃까지. 가짜 서버(fake-server.ts)로 진짜 HTTP를 주고받는다
import { mkdtemp, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  chatGptEndpoints,
  chatGptModels,
  chatGptProvider,
  signedFetch,
  type ChatGptRegistration,
} from '@erd-js/ai/chatgpt';
import { TOOLS, type AiPart } from '@erd-js/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenForCallback } from '../src/logic/callback-server.ts';
import { createLoginSession, type SignInUi } from '../src/logic/session.ts';
import { createVault, NO_LOGIN, type SavedLogin } from '../src/logic/vault.ts';
import { startFakeChatGpt, type FakeOptions } from './fake-server.ts';

const HOST = 'urn:uuid:3f1c1d1e-0000-4000-8000-000000000001';
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

/** 창 하나. secret을 함께 쓰면 같은 컴퓨터의 다른 창이다 */
async function setup(options: FakeOptions = {}) {
  const server = await startFakeChatGpt(options);
  closing.push(server.close);
  const folder = await mkdtemp(join(tmpdir(), 'erd-chatgpt-'));
  const secret: { value: string | undefined } = { value: undefined };
  const endpoints = chatGptEndpoints(server.base);
  const window = () => {
    const vault = createVault(
      {
        get: () => Promise.resolve(secret.value),
        set: (value) => {
          secret.value = value;
          return Promise.resolve();
        },
      },
      folder,
    );
    const session = createLoginSession({ endpoints, fetch }, vault, 'erd-js ERD Editor');
    return { vault, session, signed: signedFetch(fetch, session.token) };
  };
  return { server, folder, secret, endpoints, window, ...window() };
}
/** 브라우저 흉내: 로그인 주소를 열고 돌아온 주소까지 따라간다 */
const browser = (): SignInUi => ({
  open: async (url) => {
    expect((await fetch(url)).status).toBe(200);
    return true;
  },
  onCancel: () => undefined,
});
const savedOf = (secret: { value: string | undefined }): SavedLogin =>
  JSON.parse(secret.value ?? 'null') as SavedLogin;

describe('sign in', () => {
  it('registers, keeps the issued client and reuses it after signing out', async () => {
    const { server, session, secret, folder } = await setup();
    expect(await session.connected()).toBe(false);
    const account = await session.signIn(browser(), HOST);
    expect(account).toMatchObject({ subject: 'user-1', email: 'fake@example.com' });
    expect(account?.clientId).toMatch(/^oaiapp_/);
    expect(await session.connected()).toBe(true);
    expect(server.seen.authorize[0]).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'erd-js ERD Editor',
      ext_agent_host_id: HOST,
    });
    const { tokens } = savedOf(secret);
    expect(await session.signOut()).toBe(true);
    expect(server.seen.revoked).toEqual([tokens?.refresh]);
    expect(await session.connected()).toBe(false);
    expect(savedOf(secret).tokens).toBeNull();
    expect(await session.signOut()).toBe(true);

    const [kept] = await session.accounts();
    expect(await session.signIn(browser(), HOST, kept)).toEqual(account);
    expect(server.seen.authorize[1]).toMatchObject({
      client_id: account?.clientId,
      login_hint: 'fake@example.com',
    });
    // 비밀 값은 폴더에 남지 않는다
    expect(await readdir(folder)).toEqual(['login.version']);
    expect(await readFile(join(folder, 'login.version'), 'utf8')).toBe('3');
  });

  it('keeps both accounts, the last used first', async () => {
    const { server, session } = await setup();
    const first = await session.signIn(browser(), HOST);
    await session.signOut();
    server.options.subject = 'user-2';
    const second = await session.signIn(browser(), HOST);
    expect(await session.accounts()).toEqual([second, first]);
  });

  it('refuses another account than the one chosen and drops its login', async () => {
    const { server, session } = await setup();
    const first = (await session.signIn(browser(), HOST)) as ChatGptRegistration;
    await session.signOut();
    server.options.subject = 'user-2';
    await expect(session.signIn(browser(), HOST, first)).rejects.toThrow('다른 계정으로 로그인');
    expect(await session.connected()).toBe(false);
    expect(server.seen.revoked).toHaveLength(2);
  });

  it('explains a refusal, and asks for consent again next time', async () => {
    const { server, session } = await setup({ deny: true });
    await expect(session.signIn(browser(), HOST)).rejects.toThrow('허락하지 않았어요');
    server.options.deny = false;
    server.options.scopes = 'openid profile email offline_access';
    await expect(session.signIn(browser(), HOST)).rejects.toThrow('요금제 사용을 허락하지');
    expect(await session.connected()).toBe(false);
    expect(server.seen.revoked).toHaveLength(1);
    const [account] = await session.accounts();
    delete server.options.scopes;
    await session.signIn(browser(), HOST, account);
    expect(server.seen.authorize.at(-1)?.prompt).toBe('consent');
  });

  it.each([
    ['issuer', { iss: 'https://evil.example' }],
    ['audience', { aud: 'other' }],
    ['expired', { exp: 1 }],
    ['nonce', { nonce: 'x' }],
    ['subject', { sub: '' }],
  ])('refuses an ID token with a wrong %s', async (why, claims) => {
    const { server, session } = await setup({ claims });
    await expect(session.signIn(browser(), HOST)).rejects.toThrow(`(${why})`);
    expect(await session.connected()).toBe(false);
    expect(server.seen.revoked).toHaveLength(1);
  });

  it('ends without an error when the user cancels or does not open the browser', async () => {
    const { session } = await setup();
    let stop = (): void => undefined;
    const waiting = session.signIn(
      { open: () => Promise.resolve(true), onCancel: (cancel) => (stop = cancel) },
      HOST,
    );
    await vi.waitFor(() => stop());
    setTimeout(() => stop(), 50);
    expect(await waiting).toBeNull();
    const refused = { open: () => Promise.resolve(false), onCancel: () => undefined };
    expect(await session.signIn(refused, HOST)).toBeNull();
    const broken = { open: () => Promise.reject(new Error('x')), onCancel: () => undefined };
    expect(await session.signIn(broken, HOST)).toBeNull();
  });
});

describe('callback server', () => {
  it('answers only its own path and keeps waiting after a foreign login', async () => {
    const server = await listenForCallback((p) => (p.get('state') === 'mine' ? 'ok' : null));
    expect((await fetch(server.redirectUri.replace('/auth/callback', '/'))).status).toBe(404);
    expect((await fetch(server.redirectUri, { method: 'POST' })).status).toBe(404);
    expect((await fetch(`${server.redirectUri}?state=other`)).status).toBe(400);
    const good = await fetch(`${server.redirectUri}?state=mine`);
    expect(good.status).toBe(200);
    expect(good.headers.get('cache-control')).toBe('no-store');
    expect(await server.result).toBe('ok');
    server.close();
  });

  it('gives up after a while', async () => {
    const server = await listenForCallback(() => null, 20);
    expect(await server.result).toBeNull();
    server.close();
  });
});

describe('tokens', () => {
  it('refreshes once for many requests and windows', async () => {
    const { server, session, window } = await setup({ expiresIn: 60 });
    await session.signIn(browser(), HOST);
    server.options.expiresIn = 3600;
    const other = window();
    const tokens = await Promise.all([
      session.token(),
      session.token(),
      other.session.token(),
      other.session.token(),
    ]);
    expect(new Set(tokens).size).toBe(1);
    expect(server.seen.refreshes).toBe(1);
  });

  it('sends again with a new token when the old one is refused, once', async () => {
    const { server, session, signed, endpoints } = await setup();
    await session.signIn(browser(), HOST);
    server.expireAccess();
    const models = await chatGptModels(endpoints, signed);
    expect(models.map((m) => [m.id, m.name, m.efforts.length > 0])).toEqual([
      ['gpt-6.2-sol', 'GPT-6.2 Sol', true],
      ['plan-only', 'Plan Only', false],
    ]);
    expect(server.seen.refreshes).toBe(1);
  });

  it('signs out only when the login has really ended', async () => {
    const { server, session, secret } = await setup({ expiresIn: 60 });
    await session.signIn(browser(), HOST);
    const { tokens } = savedOf(secret);
    // 잠깐의 장애: 남은 시간 동안 지금 토큰을 쓴다
    server.options.refreshStatus = 503;
    expect(await session.token()).toBe(tokens?.access);
    await expect(session.token(tokens?.access)).rejects.toThrow('503');
    expect(await session.connected()).toBe(true);
    // 다른 곳에서 끊었다
    delete server.options.refreshStatus;
    await fetch(`${server.base}/api/accounts/oauth/revoke`, {
      method: 'POST',
      body: new URLSearchParams({ token: tokens?.refresh ?? '' }),
    });
    await expect(session.token()).rejects.toThrow('로그인이 끝났어요');
    expect(await session.connected()).toBe(false);
    expect(await session.accounts()).toHaveLength(1);
    await expect(session.token()).rejects.toThrow('로그인이 끝났어요');
  });

  it('signs out here even when OpenAI cannot be told', async () => {
    const { session } = await setup({ revokeStatus: 400 });
    await session.signIn(browser(), HOST);
    expect(await session.signOut()).toBe(false);
    expect(await session.connected()).toBe(false);
  });
});

describe('requests', () => {
  const ask = async (provider: ReturnType<typeof chatGptProvider>): Promise<AiPart[]> => {
    const parts: AiPart[] = [];
    for await (const part of provider.send({
      instructions: 'Draw.',
      messages: [{ role: 'user', text: '도서' }],
      tools: TOOLS,
      signal: new AbortController().signal,
    })) {
      parts.push(part);
    }
    return parts;
  };

  it('sends what the plan accepts and reads the tool call back', async () => {
    const call = {
      type: 'function_call',
      call_id: 'c1',
      name: 'edit_diagram',
      namespace: 'diagram',
      arguments: '{"put":"x"}',
    };
    const { server, session, signed, endpoints } = await setup({ answers: [[call]] });
    await session.signIn(browser(), HOST);
    const parts = await ask(chatGptProvider(endpoints, signed, 'gpt-6.2-sol', { effort: 'low' }));
    expect(parts).toEqual([
      { type: 'raw', data: call },
      { type: 'toolCall', id: 'c1', name: 'edit_diagram', input: { put: 'x' } },
      { type: 'usage', sent: 1200, received: 80 },
    ]);
    expect(server.seen.requests[0]).toMatchObject({
      model: 'gpt-6.2-sol',
      reasoning: { effort: 'low' },
      tools: [{ type: 'namespace', name: 'diagram' }],
    });
  });

  it.each([
    [429, 'subscription_sharing_usage_limit_exceeded', '사용 한도'],
    [403, 'subscription_sharing_user_not_eligible', '요금제를 앱에서 쓸 수 없어요'],
    [503, 'subscription_sharing_usage_unavailable', '잠시 뒤'],
    [401, 'subscription_sharing_invalid_user', '로그인을 확인하지'],
    [403, 'chatpass_v2_scope_not_authorized', 'chatpass_v2_scope_not_authorized'],
    [403, '', '계정이나 지역'],
    [401, '', '로그인이 맞지 않아요'],
    [500, '', '서버가 응답하지'],
  ])('explains %i %s', async (status, code, text) => {
    const { session, signed, endpoints } = await setup({ refuse: { status, code } });
    await session.signIn(browser(), HOST);
    await expect(ask(chatGptProvider(endpoints, signed, 'm', { effort: null }))).rejects.toThrow(
      text,
    );
  });

  it('says that the login ended instead of blaming the network', async () => {
    const { signed, endpoints } = await setup();
    await expect(ask(chatGptProvider(endpoints, signed, 'm', { effort: null }))).rejects.toThrow(
      '로그인이 끝났어요',
    );
  });

  it('explains why the model list is empty', async () => {
    const { session, signed, endpoints } = await setup({ modelsStatus: 403 });
    await session.signIn(browser(), HOST);
    await expect(chatGptModels(endpoints, signed)).rejects.toThrow('계정이나 지역');
  });
});

describe('vault', () => {
  const store = (value?: string) => {
    const box = { value };
    return {
      box,
      get: () => Promise.resolve(box.value),
      set: (next: string) => {
        box.value = next;
        return Promise.resolve();
      },
    };
  };
  const folder = () => mkdtemp(join(tmpdir(), 'erd-vault-'));

  it('reads nothing from an empty or broken secret', async () => {
    for (const text of [undefined, '{', '{}', 'null']) {
      expect(await createVault(store(text), await folder()).read()).toEqual(NO_LOGIN);
    }
  });

  it('waits until a change made by another window has arrived', async () => {
    const dir = await folder();
    const late = store();
    await writeFile(join(dir, 'login.version'), '4');
    setTimeout(
      () => void late.set(JSON.stringify({ version: 4, accounts: [], tokens: null })),
      120,
    );
    const version = await createVault(late, dir).change((saved) => Promise.resolve(saved.version));
    expect(version).toBe(4);
  });

  it('takes over the lock of a window that died, and frees its own after an error', async () => {
    const dir = await folder();
    const lock = join(dir, 'login.lock');
    await writeFile(lock, '');
    await utimes(lock, new Date(0), new Date(0));
    const vault = createVault(store(), dir);
    await expect(vault.change(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await vault.change(() => Promise.resolve('ok'))).toBe('ok');
  });
});
