// Anthropic API 키로 잇는 연결(@erd-js/ai/anthropic).
// Messages API를 fetch로 직접 부른다: 다른 연결과 같이 확장에 SDK를 넣지 않는다. 키가 있으므로 브라우저에서 쓰지 않는다.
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
import type { AiMessage, AiModel, AiModelSettings, AiPart, AiProvider } from './types.ts';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1';
const VERSION = '2026-10-21';
const NAME = 'Anthropic';
/** 한 번에 받을 가장 많은 토큰(생각 포함). 요청마다 꼭 적어야 한다. 생각 깊이를 고를 수 있는 모델은 모두 이만큼 낸다 */
const MAX_OUTPUT = 64_000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** 붙여 넣은 키가 이상하면 까닭을, 괜찮으면 null을 돌려준다(보내 보기 전 검사) */
export const anthropicKeyProblem = (key: string): string | null =>
  /^sk-ant-[\x21-\x7e]{10,}$/.test(key.trim())
    ? null
    : 'sk-ant-로 시작하는 API 키를 붙여 넣어 주세요.';

function kindOf(status: number, error: Fields): RefusalKind | null {
  const type = textOf(error.type);
  if (status === 401 || type === 'authentication_error') return 'key';
  if (
    type === 'billing_error' ||
    fieldsOf(error.details).error_code === 'enforced_spend_limit_reached'
  ) {
    return 'quota';
  }
  if (type === 'not_found_error') return 'model';
  if (type === 'permission_error') return 'denied';
  if (type === 'request_too_large') return 'size';
  if (status === 429 || type === 'rate_limit_error') return 'rate';
  return status >= 500 || /^(api|timeout|overloaded)_error$/.test(type) ? 'server' : null;
}
/** status가 0이면 응답 안에서 온 오류다 */
function refused(status: number, value: unknown): Error {
  const error = fieldsOf(value);
  const kind = kindOf(status, error);
  return refusal(kind, refusalText(NAME, kind, textOf(error.message) || `(${status})`));
}

const headers = (key: string): Record<string, string> => ({
  'x-api-key': key,
  'anthropic-version': VERSION,
  'content-type': 'application/json',
});

/** 키를 확인하고 쓸 수 있는 모델을 읽는다. 크기와 생각 깊이도 서비스가 알려 준다 */
export async function anthropicModels({
  key,
  fetch: request,
  url = ANTHROPIC_URL,
}: KeyOptions): Promise<AiModel[]> {
  const response = await callApi(NAME, request, `${url}/models?limit=1000`, {
    headers: headers(key),
  });
  if (response.status === 401) throw new Error('붙여 넣은 키가 맞지 않아요.');
  if (!response.ok) throw refused(response.status, await errorOf(response));
  const { data } = fieldsOf(await response.json());
  return (Array.isArray(data) ? data.map(fieldsOf) : []).flatMap((m): AiModel[] => {
    const { thinking, effort } = fieldsOf(m.capabilities);
    const supports = (value: unknown): boolean => fieldsOf(value).supported === true;
    // 생각 깊이를 스스로 맞추는 모델만 보인다: 그보다 옛 모델은 요청 모양이 다르다
    if (textOf(m.id) === '' || !supports(fieldsOf(fieldsOf(thinking).types).adaptive)) return [];
    return [
      {
        id: textOf(m.id),
        name: `${textOf(m.display_name) || textOf(m.id)} (Anthropic API)`,
        efforts: EFFORTS.filter((level) => supports(fieldsOf(effort)[level])),
        effortsExact: true,
        contexts: countOf(m.max_input_tokens) > 0 ? [countOf(m.max_input_tokens)] : [],
      },
    ];
  });
}

const OUTPUT = ['thinking', 'redacted_thinking', 'text', 'tool_use'];

/** 대화를 Messages API의 messages로 바꾼다 */
export const anthropicMessages = (messages: readonly AiMessage[]): unknown[] =>
  messages.flatMap((m): unknown[] => {
    if (m.role === 'user') return [{ role: 'user', content: m.text }];
    if (m.role === 'tool') {
      const content = m.results.map((r) => ({
        type: 'tool_result',
        tool_use_id: r.id,
        content: r.text,
      }));
      return [{ role: 'user', content }];
    }
    // 이번 요청에서 받은 블록은 생각까지 그대로 돌려보낸다(바꾸면 서비스가 거절한다)
    const raw = m.parts.flatMap((p) =>
      p.type === 'raw' && OUTPUT.includes(textOf(fieldsOf(p.data).type)) ? [p.data] : [],
    );
    const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    if (raw.length === 0 && text === '') return [];
    return [{ role: 'assistant', content: raw.length > 0 ? raw : text }];
  });

export function anthropicProvider(
  { key, fetch: request, url = ANTHROPIC_URL }: KeyOptions,
  model: string,
  { effort }: Pick<AiModelSettings, 'effort'>,
): AiProvider {
  return {
    async *send({ instructions, messages, tools, signal }): AsyncGenerator<AiPart> {
      const response = await callApi(NAME, request, `${url}/messages`, {
        method: 'POST',
        signal,
        headers: headers(key),
        body: JSON.stringify({
          model,
          max_tokens: MAX_OUTPUT,
          thinking: { type: 'adaptive' },
          ...(effort !== null && { output_config: { effort } }),
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema,
          })),
          // 안내문과 도구는 요청마다 같으므로 여기까지를 저장해 두고 다시 쓴다(다시 읽는 값이 훨씬 싸다)
          system: [{ type: 'text', text: instructions, cache_control: { type: 'ephemeral' } }],
          messages: anthropicMessages(messages),
          stream: true,
        }),
      });
      if (!response.ok) throw refused(response.status, await errorOf(response));
      let sent = 0;
      let received = 0;
      let reason = '';
      let block: Fields = {};
      let json = '';
      for await (const event of eventsOf(NAME, response, signal)) {
        const delta = fieldsOf(event.delta);
        switch (event.type) {
          case 'message_start': {
            const usage = fieldsOf(fieldsOf(event.message).usage);
            sent =
              countOf(usage.input_tokens) +
              countOf(usage.cache_creation_input_tokens) +
              countOf(usage.cache_read_input_tokens);
            break;
          }
          case 'content_block_start':
            block = { ...fieldsOf(event.content_block) };
            json = '';
            break;
          case 'content_block_delta':
            json += textOf(delta.partial_json);
            for (const name of ['text', 'thinking', 'signature']) {
              if (name in delta) block[name] = textOf(block[name]) + textOf(delta[name]);
            }
            break;
          case 'content_block_stop': {
            if (block.type === 'tool_use') {
              const input = json === '' ? block.input : inputOf(json);
              // 돌려보낼 때는 객체여야 한다
              yield { type: 'raw', data: { ...block, input: input ?? {} } };
              yield { type: 'toolCall', id: textOf(block.id), name: textOf(block.name), input };
            } else if (block.type !== 'text' || block.text !== '') {
              yield { type: 'raw', data: block };
              if (block.type === 'text') yield { type: 'text', text: textOf(block.text) };
            }
            break;
          }
          case 'message_delta':
            reason = textOf(delta.stop_reason) || reason;
            received = countOf(fieldsOf(event.usage).output_tokens) || received;
            break;
          case 'message_stop':
            if (reason === 'refusal') throw refusal(null, blockedText(NAME));
            if (reason === 'model_context_window_exceeded') {
              throw refusal('size', refusalText(NAME, 'size', ''));
            }
            if (reason === 'max_tokens') throw refusal(null, TOO_LONG);
            yield { type: 'usage', sent, received };
            return;
          case 'error':
            throw refused(0, event.error);
        }
      }
      throw cutError(NAME);
    },
  };
}
