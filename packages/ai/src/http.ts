// API 키로 잇는 연결들(OpenAI·Gemini·Anthropic)이 함께 쓰는 부분: 요청, 흘러오는 글 읽기, 거절된 까닭.
// 키는 요청 머리글에만 넣고, 오류 문구나 기록에 남기지 않는다.
import { OwnerError } from './errors.ts';

export type Fields = Record<string, unknown>;
export const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
export const countOf = (value: unknown): number => (typeof value === 'number' ? value : 0);

export interface KeyOptions {
  readonly key: string;
  readonly fetch: typeof fetch;
  readonly url?: string;
}

/** 연결 문제가 아니라 서비스가 알려 준 까닭 */
export class Refused extends Error {}

export type RefusalKind = 'key' | 'quota' | 'model' | 'denied' | 'size' | 'rate' | 'server';
const OWNER: readonly (RefusalKind | null)[] = ['key', 'quota', 'model', 'denied'];

/** 거절된 까닭을 사용자에게 보일 글로 */
export function refusalText(service: string, kind: RefusalKind | null, detail: string): string {
  switch (kind) {
    case 'key':
      // 원문에는 키의 일부가 들어 있을 수 있어 옮기지 않는다
      return `${service} API 키가 맞지 않아요. 모델 이름을 눌러 키를 지우고 다시 연결해 주세요.`;
    case 'quota':
      return `${service} 잔액이나 사용 한도를 다 썼어요. ${service} 결제 설정을 확인해 주세요.`;
    case 'model':
      return '이 API 키로는 고른 모델을 쓸 수 없어요. 다른 모델을 골라 주세요.';
    case 'size':
      return '보낼 내용이 이 모델이 한 번에 읽을 수 있는 양보다 커요. 테이블을 더 적게 골라 주세요.';
    case 'rate':
      return '짧은 시간에 요청이 많았어요. 잠시 뒤 다시 요청해 주세요.';
    case 'server':
      return `${service} 서버가 응답하지 못했어요. 잠시 뒤 다시 요청해 주세요.`;
    default:
      return `${service} 쪽에서 요청을 받지 않았어요. ${detail}`;
  }
}
/** 키를 넣은 사람만 고칠 수 있는 것은 OwnerError다 */
export const refusal = (kind: RefusalKind | null, text: string): Error =>
  OWNER.includes(kind) ? new OwnerError(text) : new Refused(text);

export const TOO_LONG = '답이 너무 길어 중간에 멈췄어요. 요청을 나눠서 말해 주세요.';
export const blockedText = (service: string): string =>
  `${service}의 안전 기준에 걸려 답이 중간에 멈췄어요. 요청을 바꿔 주세요.`;
export const cutError = (service: string, cause?: unknown): Error =>
  new Error(`${service}의 응답이 중간에 끊겼어요. 다시 요청해 주세요.`, { cause });

export async function callApi(
  service: string,
  request: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await request(url, init);
  } catch (error) {
    if (init.signal?.aborted || error instanceof OwnerError) throw error;
    throw new Error(`${service}에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.`, {
      cause: error,
    });
  }
}
/** 거절된 응답의 error. Gemini는 배열로 감싸 보내기도 한다 */
export async function errorOf(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  return fieldsOf(Array.isArray(body) ? body[0] : body).error;
}

/** 흘러오는 글(SSE)을 사건으로 나눈다. 조각은 글자나 줄 중간에서 끊길 수 있다 */
export async function* readEvents(stream: AsyncIterable<Uint8Array>): AsyncGenerator<Fields> {
  const decoder = new TextDecoder();
  let rest = '';
  let data: string[] = [];
  const take = function* (text: string): Generator<Fields> {
    rest += text;
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines.map((l) => l.replace(/\r$/, ''))) {
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      else if (line === '' && data.length > 0) {
        const body = data.join('\n');
        data = [];
        if (body !== '[DONE]') yield fieldsOf(JSON.parse(body));
      }
    }
  };
  for await (const chunk of stream) yield* take(decoder.decode(chunk, { stream: true }));
  yield* take(`${decoder.decode()}\n\n`);
}
/** 응답의 사건들. 읽다가 끊기면 그렇다고 알린다. 멈춘 것은 그대로 던진다 */
export async function* eventsOf(
  service: string,
  response: Response,
  signal: AbortSignal,
): AsyncGenerator<Fields> {
  if (!response.body) throw cutError(service);
  try {
    yield* readEvents(response.body as unknown as AsyncIterable<Uint8Array>);
  } catch (error) {
    throw signal.aborted ? error : cutError(service, error);
  }
}
/** 도구 입력을 읽는다. 읽지 못하면 null을 주어, 도구가 모양이 다르다고 답해 모델이 고치게 한다 */
export function inputOf(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
