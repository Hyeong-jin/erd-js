// 사용자의 ChatGPT 요금제로 잇는 규칙(@erd-js/ai/chatgpt).
// 로그인 주소, 돌아온 결과, 토큰 교환·갱신·해지, ID 토큰 검사, 모델 목록과 요청의 모양만 안다.
// 브라우저를 열고 토큰을 두는 일은 앱이 한다. 토큰은 이 컴퓨터에만 두고 기록이나 오류 문구에 남기지 않는다.
// 공식 문서(2026-12-26 확인): https://developers.openai.com/siwc/token-sharing-open-source
import { OwnerError } from './errors.ts';
import { OPENAI_MODELS, openAiProvider, OPENAI_URL } from './openai.ts';
import type { AiModel, AiModelSettings, AiProvider } from './types.ts';

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';
/** 처음 등록할 때만 쓰는 ID. 돌아온 결과에 실제 ID가 온다 */
const REGISTER = 'dynamic_agent_client';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const RESOURCE = 'https://api.openai.com/v1';
export const CALLBACK_PATH = '/auth/callback';
/** 요청 하나를 기다리는 시간 */
const TIMEOUT = 20_000;
/** 시계 차이를 봐주는 시간(초) */
const LEEWAY = 5;

export interface ChatGptEndpoints {
  readonly issuer: string;
  readonly authorize: string;
  readonly token: string;
  readonly revoke: string;
  readonly keys: string;
  readonly api: string;
}

/** 주소들. base는 시험용 가짜 서버다 */
export function chatGptEndpoints(base?: string): ChatGptEndpoints {
  const issuer = base ?? 'https://auth.openai.com';
  return {
    issuer,
    authorize: `${issuer}/api/accounts/authorize`,
    token: `${issuer}/api/accounts/oauth/token`,
    revoke: `${issuer}/api/accounts/oauth/revoke`,
    keys: `${issuer}/.well-known/jwks.json`,
    api: base === undefined ? OPENAI_URL : `${base}/v1`,
  };
}

/** 로그인 문제. ended면 저장한 로그인을 더 쓸 수 없어 다시 로그인해야 한다 */
export class SignInError extends OwnerError {
  constructor(
    message: string,
    readonly ended = false,
  ) {
    super(message);
  }
}

/** 사용자가 허락한 등록 하나(계정과 작업 공간에 묶인다). 로그아웃해도 남겨 다시 쓴다 */
export interface ChatGptRegistration {
  readonly clientId: string;
  readonly subject: string;
  readonly email: string | null;
}

export interface ChatGptTokens {
  readonly access: string;
  readonly refresh: string;
  readonly id: string;
  /** 접근 토큰이 끝나는 때(밀리초) */
  readonly expires: number;
}

/** 로그인 한 번에만 쓰는 값 */
export interface SignInAttempt {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

export const newAttempt = (): SignInAttempt => ({
  state: random(),
  nonce: random(),
  verifier: random(),
});

/** 브라우저에서 열 로그인 주소. account가 없으면 새로 등록한다 */
export async function authorizeUrl(
  endpoints: ChatGptEndpoints,
  attempt: SignInAttempt,
  options: {
    readonly redirectUri: string;
    /** 이 컴퓨터를 가리키는 값. 처음 한 번 만들어 계속 쓴다 */
    readonly hostId: string;
    readonly appName: string;
    readonly account?: ChatGptRegistration;
    /** 전에 요금제 사용을 허락하지 않았으면 다시 묻는다 */
    readonly consent?: boolean;
  },
): Promise<string> {
  const { account, consent } = options;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier));
  const url = new URL(endpoints.authorize);
  const query: Record<string, string> = {
    client_id: account?.clientId ?? REGISTER,
    ...(!account && { agent_name_hint: options.appName }),
    ...(account?.email && { login_hint: account.email }),
    ...(consent && { prompt: 'consent' }),
    ext_agent_host_id: options.hostId,
    response_type: 'code',
    redirect_uri: options.redirectUri,
    scope: SCOPES,
    resource: RESOURCE,
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(digest)),
  };
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  // 폼 방식의 '+'를 빈칸으로 읽지 않는 곳이 있어 %20으로 보낸다
  return url.href.replaceAll('+', '%20');
}

/** 브라우저가 돌아오며 준 값을 검사한다. state가 다르면 우리가 시작한 로그인이 아니므로 null */
export function readCallback(
  params: URLSearchParams,
  attempt: SignInAttempt,
  endpoints: ChatGptEndpoints,
  account?: ChatGptRegistration,
): { readonly code: string; readonly clientId: string } | SignInError | null {
  if (params.get('state') !== attempt.state) return null;
  const issuer = params.get('iss');
  if (issuer !== null && issuer !== endpoints.issuer) return null;
  const error = params.get('error');
  if (error === 'access_denied') return new SignInError('ChatGPT에서 연결을 허락하지 않았어요.');
  if (error !== null) return new SignInError(`ChatGPT가 로그인을 끝내지 못했어요. (${error})`);
  const code = params.get('code');
  const issued = params.get('client_id');
  if (account && issued !== null && issued !== account.clientId) {
    return new SignInError('고른 계정과 다른 연결이 돌아왔어요. 다시 로그인해 주세요.');
  }
  const clientId = account?.clientId ?? issued;
  if (!code || !clientId || clientId === REGISTER) {
    return new SignInError('ChatGPT의 답에 필요한 값이 없어요. 다시 로그인해 주세요.');
  }
  return { code, clientId };
}

export interface ChatGptAuth {
  readonly endpoints: ChatGptEndpoints;
  readonly fetch: typeof fetch;
}

const post = (auth: ChatGptAuth, url: string, body: Record<string, string>): Promise<Response> =>
  auth.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(TIMEOUT),
    // 토큰을 실은 요청이 다른 주소로 넘어가지 않게 한다
    redirect: 'error',
  });

/** 갱신 토큰을 더 쓸 수 없다는 오류 코드 */
const ENDED =
  /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/;

const errorCode = (body: unknown): string => {
  const { error, code } = fieldsOf(body);
  return textOf(fieldsOf(error).code) || textOf(error) || textOf(code);
};

interface TokenAnswer {
  readonly access: string;
  readonly refresh: string;
  readonly id: string;
  readonly expires: number;
  /** 답에 없으면 null: 갱신에서는 전과 같다는 뜻이다 */
  readonly scopes: readonly string[] | null;
}

async function requestTokens(
  auth: ChatGptAuth,
  body: Record<string, string>,
): Promise<TokenAnswer> {
  let response: Response;
  try {
    response = await post(auth, auth.endpoints.token, { ...body, resource: RESOURCE });
  } catch {
    throw new SignInError('ChatGPT 로그인 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = errorCode(answer);
    throw new SignInError(
      `ChatGPT 로그인을 잇지 못했어요. (${response.status}${code && ` ${code}`})`,
      ENDED.test(code),
    );
  }
  const { access_token, refresh_token, id_token, expires_in, scope } = fieldsOf(answer);
  if (!textOf(access_token)) throw new SignInError('ChatGPT 로그인 서버의 답을 읽지 못했어요.');
  return {
    access: textOf(access_token),
    refresh: textOf(refresh_token),
    id: textOf(id_token),
    expires: Date.now() + (typeof expires_in === 'number' ? expires_in : 3600) * 1000,
    scopes: typeof scope === 'string' ? scope.split(' ') : null,
  };
}

/** ID 토큰의 서명과 내용을 검사하고 누구인지 읽는다 */
export async function verifyIdToken(
  auth: ChatGptAuth,
  token: string,
  expected: { readonly clientId: string; readonly nonce: string },
): Promise<{ readonly subject: string; readonly email: string | null }> {
  const refuse = (why: string): SignInError =>
    new SignInError(`ChatGPT가 보낸 신원 정보를 확인하지 못했어요. (${why})`);
  const [head = '', body = '', signature = '', ...rest] = token.split('.');
  let header: Fields, claims: Fields;
  try {
    const read = (part: string): Fields =>
      fieldsOf(JSON.parse(new TextDecoder().decode(bytesOf(part))));
    header = read(head);
    claims = read(body);
  } catch {
    throw refuse('format');
  }
  if (rest.length > 0 || header.alg !== 'RS256' || !textOf(header.kid)) throw refuse('header');
  // 열쇠는 정해진 주소에서만 읽는다. 토큰이 가리키는 주소는 쓰지 않는다
  const answer = await auth
    .fetch(auth.endpoints.keys, { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const { keys } = fieldsOf(answer);
  const found = (Array.isArray(keys) ? keys.map(fieldsOf) : []).filter(
    (k) =>
      k.kid === header.kid &&
      k.kty === 'RSA' &&
      (k.use === undefined || k.use === 'sig') &&
      (k.alg === undefined || k.alg === 'RS256'),
  );
  const [jwk] = found;
  if (!jwk || found.length > 1) throw refuse('key');
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const valid = await crypto.subtle
    .importKey('jwk', { kty: 'RSA', n: textOf(jwk.n), e: textOf(jwk.e) }, algorithm, false, [
      'verify',
    ])
    .then((key) =>
      crypto.subtle.verify(
        algorithm,
        key,
        bytesOf(signature),
        new TextEncoder().encode(`${head}.${body}`),
      ),
    )
    .catch(() => false);
  if (!valid) throw refuse('signature');
  const { iss, aud, exp, nbf, nonce, sub, email } = claims;
  const now = Date.now() / 1000;
  if (iss !== auth.endpoints.issuer) throw refuse('issuer');
  if (
    aud !== expected.clientId &&
    !(Array.isArray(aud) && aud.length === 1 && aud[0] === expected.clientId)
  ) {
    throw refuse('audience');
  }
  if (typeof exp !== 'number' || exp + LEEWAY <= now) throw refuse('expired');
  if (typeof nbf === 'number' && nbf - LEEWAY > now) throw refuse('time');
  if (nonce !== expected.nonce) throw refuse('nonce');
  if (!textOf(sub)) throw refuse('subject');
  return { subject: textOf(sub), email: textOf(email) || null };
}

/** 돌아온 코드를 토큰으로 바꾸고 누구인지 확인한다. 요금제 사용을 허락하지 않았으면 tokens가 null이다 */
export async function finishSignIn(
  auth: ChatGptAuth,
  options: {
    readonly attempt: SignInAttempt;
    readonly code: string;
    readonly clientId: string;
    readonly redirectUri: string;
    readonly account?: ChatGptRegistration;
  },
): Promise<{ readonly account: ChatGptRegistration; readonly tokens: ChatGptTokens | null }> {
  const { attempt, clientId } = options;
  const answer = await requestTokens(auth, {
    grant_type: 'authorization_code',
    client_id: clientId,
    code: options.code,
    code_verifier: attempt.verifier,
    redirect_uri: options.redirectUri,
  });
  /** 쓰지 않을 로그인은 남기지 않는다 */
  const drop = async (): Promise<void> => {
    if (answer.refresh) await revoke(auth, clientId, answer.refresh);
  };
  let who: Awaited<ReturnType<typeof verifyIdToken>>;
  try {
    who = await verifyIdToken(auth, answer.id, { clientId, nonce: attempt.nonce });
    if (options.account && options.account.subject !== who.subject) {
      throw new SignInError(
        '고른 계정과 다른 계정으로 로그인했어요. 다른 계정을 쓰려면 "다른 계정으로 로그인"을 골라 주세요.',
      );
    }
  } catch (error) {
    await drop();
    throw error;
  }
  const account = { clientId, ...who };
  if (!answer.scopes?.includes(PLAN_SCOPE) || !answer.refresh) {
    await drop();
    return { account, tokens: null };
  }
  const { access, refresh, id, expires } = answer;
  return { account, tokens: { access, refresh, id, expires } };
}

/** 새 토큰으로 바꾼다. 갱신 토큰은 한 번 쓰면 끝나므로 답을 바로 저장해야 한다 */
export async function refreshTokens(
  auth: ChatGptAuth,
  clientId: string,
  tokens: ChatGptTokens,
): Promise<ChatGptTokens> {
  const answer = await requestTokens(auth, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: tokens.refresh,
  });
  return {
    access: answer.access,
    refresh: answer.refresh || tokens.refresh,
    id: answer.id || tokens.id,
    expires: answer.expires,
  };
}

/** 로그인을 해지한다. OpenAI가 받았다고 답했으면 true */
export async function revoke(
  auth: ChatGptAuth,
  clientId: string,
  refresh: string,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<boolean> {
  for (const delay of [0, 500, 1500]) {
    if (delay > 0) await wait(delay);
    const response = await post(auth, auth.endpoints.revoke, {
      token: refresh,
      token_type_hint: 'refresh_token',
      client_id: clientId,
    }).catch(() => null);
    if (response?.ok) return true;
    if (response && response.status < 500) return false;
  }
  return false;
}

/** 요청에 쓸 토큰을 주는 곳. rejected는 방금 거절된 토큰이다 */
export type AccessToken = (rejected?: string) => Promise<string>;

/** 접근 토큰을 실어 보낸다. 거절되면 한 번만 새 토큰으로 다시 보낸다 */
export const signedFetch =
  (request: typeof fetch, token: AccessToken): typeof fetch =>
  async (input, init) => {
    const send = (access: string): Promise<Response> => {
      const headers = new Headers(init?.headers);
      headers.set('authorization', `Bearer ${access}`);
      return request(input, { ...init, headers, redirect: 'error' });
    };
    const first = await token();
    const response = await send(first);
    return response.status === 401 ? send(await token(first)) : response;
  };

/** 요금제 요청이 거절된 까닭. 모르는 것이면 null */
export function chatGptErrorText(status: number, code: string): string | null {
  switch (code) {
    case 'subscription_sharing_usage_limit_exceeded':
      return 'ChatGPT 사용 한도에 닿았어요. 요금제 전체의 한도이거나 이 앱에 정한 한도예요. "사용량 관리"에서 확인해 주세요.';
    case 'subscription_sharing_user_not_eligible':
      return '이 ChatGPT 계정이나 작업 공간에서는 요금제를 앱에서 쓸 수 없어요. 다른 모델을 골라 주세요.';
    case 'subscription_sharing_usage_unavailable':
    case 'subscription_sharing_user_unavailable':
      return 'ChatGPT 사용량을 잠깐 확인하지 못했어요. 잠시 뒤 다시 요청해 주세요.';
    case 'subscription_sharing_invalid_user':
      return 'ChatGPT 로그인을 확인하지 못했어요. "AI 모델 설정"에서 로그아웃한 뒤 다시 로그인해 주세요.';
  }
  if (/^(subscription_sharing|chatpass)_/.test(code)) {
    return `ChatGPT 요금제로는 이 요청을 보낼 수 없어요. (${code})`;
  }
  if (status === 401) return 'ChatGPT 로그인이 맞지 않아요. 로그아웃한 뒤 다시 로그인해 주세요.';
  if (status === 403) return '이 계정이나 지역에서는 ChatGPT 요금제를 앱에서 쓸 수 없어요.';
  return null;
}

/** 이 계정으로 쓸 수 있는 모델 */
export async function chatGptModels(
  { api }: Pick<ChatGptEndpoints, 'api'>,
  request: typeof fetch,
): Promise<AiModel[]> {
  const response = await request(`${api}/models`, { signal: AbortSignal.timeout(TIMEOUT) });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const text = chatGptErrorText(response.status, errorCode(body));
    throw new OwnerError(text ?? `ChatGPT 모델 목록을 읽지 못했어요. (${response.status})`);
  }
  const { models } = fieldsOf(body);
  return (Array.isArray(models) ? models.map(fieldsOf) : []).flatMap((m): AiModel[] => {
    const id = textOf(m.slug);
    if (id === '' || m.visibility !== 'list') return [];
    // 목록이 생각 깊이를 알려 주지 않는다. 우리가 아는 모델만 고르게 한다
    const efforts = OPENAI_MODELS.find((known) => known.id === id)?.efforts ?? [];
    return [{ id, name: textOf(m.display_name) || id, efforts, effortsExact: true, contexts: [] }];
  });
}

/** 요금제로 답을 받는 연결 */
export const chatGptProvider = (
  { api }: Pick<ChatGptEndpoints, 'api'>,
  request: typeof fetch,
  model: string,
  settings: Pick<AiModelSettings, 'effort'>,
  explain: (status: number, code: string) => string | null = chatGptErrorText,
): AiProvider =>
  openAiProvider(
    {
      // 진짜 토큰은 signedFetch가 싣는다
      key: '',
      fetch: request,
      url: api,
      explain,
      // 요금제 요청은 묶이지 않은 함수 도구를 받지 않는다
      namespace: { name: 'diagram', description: 'Reads and edits the ER diagram the user sees.' },
    },
    model,
    settings,
  );
