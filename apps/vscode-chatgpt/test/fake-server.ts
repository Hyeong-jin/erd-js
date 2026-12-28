// 시험용 가짜 ChatGPT 로그인·API 서버. 공식 문서가 적은 요청 조건을 지키지 않으면 거절한다.
// 단위 시험과 진짜 VS Code 창 시험이 함께 쓴다. 진짜 OpenAI에는 아무것도 보내지 않는다
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

type Fields = Record<string, unknown>;
const SCOPES = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke';
const RESOURCE = 'https://api.openai.com/v1';
/** 요금제 요청이 받지 않는 필드(문서의 "Unsupported fields") */
const REFUSED =
  'background conversation max_output_tokens max_tool_calls metadata moderation multi_agent prompt prompt_cache_retention safety_identifier temperature top_logprobs top_p truncation user previous_response_id'.split(
    ' ',
  );

export interface FakeOptions {
  /** 다음 동작을 바꾼다 */
  scopes?: string;
  expiresIn?: number;
  deny?: boolean;
  /** ID 토큰의 내용을 바꾼다 */
  claims?: Fields;
  subject?: string;
  /** 갱신을 이 상태로 실패시킨다 */
  refreshStatus?: number;
  revokeStatus?: number;
  /** /v1/responses의 오류 코드 */
  refuse?: { status: number; code: string };
  modelsStatus?: number;
  /** 돌려줄 출력 항목들. 요청마다 하나씩 쓴다 */
  answers?: object[][];
}

/** host는 주소에 적을 이름이다. 서버는 늘 이 컴퓨터 안에서만 받는다 */
export async function startFakeChatGpt(options: FakeOptions = {}, host = '127.0.0.1') {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, Record<string, string>>();
  const access = new Set<string>();
  const used = new Set<string>();
  let refresh: string | null = null;
  const seen = {
    authorize: [] as Record<string, string>[],
    refreshes: 0,
    revoked: [] as string[],
    requests: [] as Fields[],
  };
  const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  let base = '';

  const idToken = (clientId: string, nonce: string): string => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
    const body = b64({
      iss: base,
      aud: clientId,
      sub: options.subject ?? 'user-1',
      email: 'fake@example.com',
      nonce,
      iat: now,
      exp: now + 3600,
      ...options.claims,
    });
    const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), keys.privateKey);
    return `${head}.${body}.${signature.toString('base64url')}`;
  };
  const issue = (clientId: string, nonce: string): Fields => {
    const token = `at-${randomUUID()}`;
    access.add(token);
    refresh = `rt-${randomUUID()}`;
    return {
      access_token: token,
      refresh_token: refresh,
      id_token: idToken(clientId, nonce),
      token_type: 'Bearer',
      expires_in: options.expiresIn ?? 3600,
      scope: options.scopes ?? SCOPES,
    };
  };

  function authorize(query: Record<string, string>): { location: string } | string {
    const need = ['ext_agent_host_id', 'state', 'nonce', 'code_challenge'];
    const missing = need.filter((name) => !query[name]);
    if (missing.length > 0) return `missing ${missing.join()}`;
    if (query.response_type !== 'code' || query.code_challenge_method !== 'S256') return 'type';
    if (query.resource !== RESOURCE) return 'resource';
    if (!/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(query.redirect_uri ?? ''))
      return 'redirect_uri';
    if (!/^urn:uuid:[0-9a-f-]{36}$/.test(query.ext_agent_host_id ?? '')) return 'host id';
    if ((query.scope ?? '').split(' ').sort().join(' ') !== SCOPES) return 'scope';
    const first = query.client_id === 'dynamic_agent_client';
    if (first !== (query.agent_name_hint !== undefined)) return 'agent_name_hint';
    seen.authorize.push(query);
    const back = new URL(query.redirect_uri ?? '');
    back.searchParams.set('state', query.state ?? '');
    if (options.deny) {
      back.searchParams.set('error', 'access_denied');
      return { location: back.href };
    }
    const clientId = first ? `oaiapp_${randomUUID().slice(0, 8)}` : (query.client_id ?? '');
    const code = randomUUID();
    codes.set(code, { ...query, client_id: clientId });
    back.searchParams.set('code', code);
    back.searchParams.set('iss', base);
    if (first) back.searchParams.set('client_id', clientId);
    return { location: back.href };
  }

  function token(form: Record<string, string>): [number, Fields] {
    if (form.resource !== RESOURCE) return [400, { error: 'invalid_target' }];
    if (form.grant_type === 'refresh_token') {
      seen.refreshes += 1;
      if (options.refreshStatus) return [options.refreshStatus, { error: 'server_error' }];
      const given = form.refresh_token ?? '';
      if (given !== refresh) {
        return [
          400,
          { error: { code: used.has(given) ? 'refresh_token_reused' : 'invalid_grant' } },
        ];
      }
      used.add(given);
      return [200, issue(form.client_id ?? '', '')];
    }
    const pending = codes.get(form.code ?? '');
    codes.delete(form.code ?? '');
    const challenge = createHash('sha256')
      .update(form.code_verifier ?? '')
      .digest('base64url');
    if (
      !pending ||
      pending.code_challenge !== challenge ||
      pending.redirect_uri !== form.redirect_uri ||
      pending.client_id !== form.client_id
    ) {
      return [400, { error: 'invalid_grant' }];
    }
    return [200, issue(pending.client_id ?? '', pending.nonce ?? '')];
  }

  /** 문서가 적은 조건에 어긋난 것. 맞으면 null */
  function problem(body: Fields): string | null {
    const wrong = REFUSED.find((name) => name in body);
    if (wrong) return wrong;
    if (body.store !== false) return 'store';
    if (body.stream !== true) return 'stream';
    if (!Array.isArray(body.input)) return 'input';
    const tools = Array.isArray(body.tools) ? (body.tools as Fields[]) : [];
    return tools.every((t) => t.type === 'namespace' && Array.isArray(t.tools)) ? null : 'tools';
  }

  const bodyOf = async (request: IncomingMessage): Promise<string> => {
    let text = '';
    for await (const chunk of request) text += String(chunk);
    return text;
  };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', base);
      const text = await bodyOf(request);
      const json = (status: number, value: unknown): void => {
        response.writeHead(status, {
          'content-type': 'application/json',
          'x-request-id': `req_${randomUUID().slice(0, 8)}`,
        });
        response.end(JSON.stringify(value));
      };
      const form = Object.fromEntries(new URLSearchParams(text));
      switch (url.pathname) {
        case '/api/accounts/authorize': {
          const to = authorize(Object.fromEntries(url.searchParams));
          if (typeof to === 'string') return json(400, { error: to });
          response.writeHead(302, to);
          return response.end();
        }
        case '/api/accounts/oauth/token':
          return json(...token(form));
        case '/api/accounts/oauth/revoke':
          if (options.revokeStatus) return json(options.revokeStatus, {});
          seen.revoked.push(form.token ?? '');
          if (form.token === refresh) refresh = null;
          response.writeHead(200);
          return response.end();
        case '/.well-known/jwks.json':
          return json(200, { keys: [jwk] });
      }
      if (!access.has((request.headers.authorization ?? '').replace('Bearer ', ''))) {
        return json(401, { detail: 'not signed in' });
      }
      if (url.pathname === '/v1/models') {
        if (options.modelsStatus) return json(options.modelsStatus, { detail: 'no' });
        return json(200, {
          models: [
            { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list' },
            { slug: 'plan-only', display_name: 'Plan Only', visibility: 'list' },
            { slug: 'hidden', display_name: 'Hidden', visibility: 'hide' },
          ],
        });
      }
      if (url.pathname !== '/v1/responses') return json(404, {});
      const body = JSON.parse(text) as Fields;
      seen.requests.push(body);
      const param = problem(body);
      if (param !== null) {
        return json(400, {
          error: { code: 'subscription_sharing_unsupported_capability', param },
        });
      }
      if (options.refuse) {
        return json(options.refuse.status, { error: { code: options.refuse.code } });
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const item of options.answers?.shift() ?? []) {
        response.write(`data: ${JSON.stringify({ type: 'response.output_item.done', item })}\n\n`);
      }
      const usage = { input_tokens: 1200, output_tokens: 80 };
      response.end(
        `data: ${JSON.stringify({ type: 'response.completed', response: { usage } })}\n\n`,
      );
      return undefined;
    })();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://${host}:${(server.address() as AddressInfo).port}`;
  return {
    base,
    seen,
    options,
    /** 접근 토큰을 모두 무효로 만든다 */
    expireAccess: () => access.clear(),
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
