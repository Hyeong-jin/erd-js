// OpenAI API 키로 잇는 연결(@erd-js/ai/openai).
// VS Code 확장 호스트와 웹사이트의 서버가 쓴다. 키가 있으므로 브라우저에서 쓰지 않는다.
// Responses API를 store: false, stream: true로 부른다. 키는 요청 머리글에만 넣고, 오류 문구나 기록에 남기지 않는다.
import { OwnerError } from './errors.ts';
import {
  blockedText,
  callApi,
  countOf,
  cutError,
  errorOf,
  eventsOf,
  fieldsOf,
  inputOf,
  refusal,
  refusalText,
  textOf,
  TOO_LONG,
  type Fields,
  type KeyOptions,
  type RefusalKind,
} from './http.ts';
import type {
  AiBackend,
  AiMessage,
  AiModel,
  AiModelSettings,
  AiPart,
  AiProvider,
} from './types.ts';

export const OPENAI_URL = 'https://api.openai.com/v1';
const NAME = 'OpenAI';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CONTEXT = 1_050_000;

// @MX:NOTE: [AUTO] 모델 목록 API(GET /v1/models)는 크기와 생각 깊이를 알려 주지 않아 직접 적는다(2026-12-25 공식 모델 문서 기준).
//   새 모델이 나오면 여기에 더한다: https://developers.openai.com/api/docs/models
/** 고를 수 있는 모델(싼 것이 아래) */
export const OPENAI_MODELS = [
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', efforts: EFFORTS },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', efforts: EFFORTS },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', efforts: ['none', ...EFFORTS] },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', efforts: ['none', ...EFFORTS] },
] as const;

/** 사용자의 키로 고를 수 있는 모델. available은 이 키로 쓸 수 있는 모델 ID이고, 알 수 없으면 null이다 */
export const openAiKeyModels = (available: readonly string[] | null): AiModel[] =>
  OPENAI_MODELS.filter((m) => available === null || available.includes(m.id)).map((m) => ({
    ...m,
    name: `${m.name} (OpenAI API)`,
    effortsExact: true,
    contexts: [CONTEXT],
  }));

/** 붙여 넣은 키가 이상하면 까닭을, 괜찮으면 null을 돌려준다(보내 보기 전 검사) */
export const keyProblem = (key: string): string | null =>
  /^sk-[\x21-\x7e]{10,}$/.test(key.trim()) ? null : 'sk-로 시작하는 API 키를 붙여 넣어 주세요.';

function kindOf(status: number, error: unknown): RefusalKind | null {
  const { code, type } = fieldsOf(error);
  const kind = `${textOf(type)} ${textOf(code)}`;
  if (status === 401 || /invalid_api_key/.test(kind)) return 'key';
  if (/insufficient_quota|credit_balance|spend_limit|usage_limit/.test(kind)) return 'quota';
  if (/model_not_found/.test(kind)) return 'model';
  if (/context_length_exceeded/.test(kind)) return 'size';
  if (status === 429 || /rate_limit/.test(kind)) return 'rate';
  if (status >= 500 || /server_error|overloaded/.test(kind)) return 'server';
  return status === 403 ? 'denied' : null;
}
/** 거절된 까닭을 사용자에게 보일 글로. status가 0이면 응답 안에서 온 오류다 */
export const openAiErrorText = (status: number, error: unknown): string =>
  refusalText(NAME, kindOf(status, error), textOf(fieldsOf(error).message) || `(${status})`);

function refused(status: number, error: unknown, explain?: OpenAiOptions['explain']): Error {
  const own = explain?.(status, textOf(fieldsOf(error).code)) ?? null;
  if (own !== null) return new OwnerError(own);
  return refusal(kindOf(status, error), openAiErrorText(status, error));
}

/** 모델이 낸 출력 항목인가(생각, 도구 호출, 모델의 말) */
function isOutput(value: unknown): boolean {
  const { type, role } = fieldsOf(value);
  return (
    type === 'reasoning' || type === 'function_call' || (type === 'message' && role === 'assistant')
  );
}

/** 대화를 Responses API의 input으로 바꾼다 */
export function openAiInput(messages: readonly AiMessage[]): unknown[] {
  return messages.flatMap((m): unknown[] => {
    if (m.role === 'user') return [{ role: 'user', content: m.text }];
    if (m.role === 'tool') {
      return m.results.map((r) => ({
        type: 'function_call_output',
        call_id: r.id,
        output: r.text,
      }));
    }
    // 이번 요청에서 받은 응답은 원본(생각 항목 포함)을 그대로 돌려보낸다. 글과 도구 호출은 그 안에 이미 있다
    // 웹에서는 브라우저를 거쳐 돌아오므로, 우리가 내보내는 종류의 항목만 받는다
    const raw = m.parts.flatMap((p) => (p.type === 'raw' && isOutput(p.data) ? [p.data] : []));
    if (raw.length > 0) return raw;
    const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return text === '' ? [] : [{ role: 'assistant', content: text }];
  });
}

/** 끝난 출력 항목 하나를 조각으로. 원본을 함께 준다 */
function* partsOf(item: Fields): Generator<AiPart> {
  yield { type: 'raw', data: item };
  if (item.type === 'function_call') {
    yield {
      type: 'toolCall',
      id: textOf(item.call_id),
      name: textOf(item.name),
      input: inputOf(textOf(item.arguments)),
    };
  } else if (item.type === 'message' && Array.isArray(item.content)) {
    for (const part of item.content.map(fieldsOf)) {
      const text = textOf(part.type === 'refusal' ? part.refusal : part.text);
      if (text !== '') yield { type: 'text', text };
    }
  }
}

export interface OpenAiOptions extends KeyOptions {
  /** 한 번에 받을 가장 많은 토큰(생각 포함). 없으면 모델의 한도까지 */
  readonly maxOutput?: number;
  /** 거절된 까닭을 먼저 설명한다. null이면 아래의 기본 문구를 쓴다 */
  readonly explain?: (status: number, code: string) => string | null;
  /** 도구를 이 이름으로 묶어 보낸다 */
  readonly namespace?: { readonly name: string; readonly description: string };
}

const call = (
  { key, fetch: request, url = OPENAI_URL }: OpenAiOptions,
  path: string,
  init: RequestInit,
): Promise<Response> =>
  callApi(NAME, request, url + path, {
    ...init,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  });

/** 키를 확인하고 쓸 수 있는 모델 ID를 읽는다. 키가 틀리면 던지고, 목록을 볼 권한만 없으면 null */
export async function openAiModels(options: OpenAiOptions): Promise<string[] | null> {
  const response = await call(options, '/models', { method: 'GET' });
  if (response.status === 403) return null;
  if (response.status === 401) throw new Error('붙여 넣은 키가 맞지 않아요.');
  if (!response.ok) throw new Error(openAiErrorText(response.status, await errorOf(response)));
  const { data } = fieldsOf(await response.json());
  return Array.isArray(data) ? data.map((m) => textOf(fieldsOf(m).id)) : null;
}

export function openAiProvider(
  options: OpenAiOptions,
  model: string,
  { effort }: Pick<AiModelSettings, 'effort'>,
): AiProvider {
  const { explain, namespace } = options;
  return {
    async *send({ instructions, messages, tools, signal }): AsyncGenerator<AiPart> {
      const functions = tools.map((t) => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
        // 도구의 선택 입력을 그대로 두려고 엄격 검사를 끈다. 모양은 진행 코드가 본다
        strict: false,
      }));
      const response = await call(options, '/responses', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          model,
          instructions,
          input: openAiInput(messages),
          tools: namespace ? [{ type: 'namespace', ...namespace, tools: functions }] : functions,
          ...(effort !== null && { reasoning: { effort } }),
          ...(options.maxOutput !== undefined && { max_output_tokens: options.maxOutput }),
          store: false,
          stream: true,
        }),
      });
      if (!response.ok) throw refused(response.status, await errorOf(response), explain);
      for await (const event of eventsOf(NAME, response, signal)) {
        const result = fieldsOf(event.response);
        switch (event.type) {
          case 'response.output_item.done':
            yield* partsOf(fieldsOf(event.item));
            break;
          case 'response.completed': {
            const usage = fieldsOf(result.usage);
            yield {
              type: 'usage',
              sent: countOf(usage.input_tokens),
              received: countOf(usage.output_tokens),
            };
            return;
          }
          case 'response.incomplete':
            throw refusal(
              null,
              fieldsOf(result.incomplete_details).reason === 'content_filter'
                ? blockedText(NAME)
                : TOO_LONG,
            );
          case 'response.failed':
            throw refused(0, result.error, explain);
          case 'error':
            // 까닭이 사건 자체에 있을 때와 error 안에 있을 때를 모두 받는다
            throw refused(0, event.error ?? { ...event, type: '' }, explain);
        }
      }
      throw cutError(NAME);
    },
  };
}
/**
 * 웹사이트의 서버에서 쓸 연결. 방문자가 고를 모델은 주인이 정한다(없으면 가장 싼 것 하나).
 * maxOutput은 요청 하나의 요금이 끝없이 커지지 않게 막는 값이다. OpenAI는 생각까지 25,000 이상을 권한다
 */
export function openAiBackend({
  models = ['gpt-6-luna'],
  maxOutput = 32_000,
  ...options
}: Omit<OpenAiOptions, 'fetch'> & {
  readonly fetch?: typeof fetch;
  readonly models?: readonly string[];
}): AiBackend {
  const list = models.map((id): AiModel => {
    const known = OPENAI_MODELS.find((m) => m.id === id);
    // 목록에 없는 새 모델도 쓸 수 있다. 지원하는 깊이를 모르므로 고르게 하지 않는다
    return {
      id,
      name: known?.name ?? id,
      efforts: known?.efforts ?? [],
      effortsExact: true,
      contexts: [CONTEXT],
    };
  });
  return {
    models: () => Promise.resolve(list),
    connect: (model, settings) =>
      openAiProvider({ fetch: globalThis.fetch, maxOutput, ...options }, model, settings),
  };
}
