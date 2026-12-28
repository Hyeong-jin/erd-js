// Gemini API 키로 잇는 연결(@erd-js/ai/gemini).
// Interactions API를 store: false, stream: true로 부른다. 키가 있으므로 브라우저에서 쓰지 않는다.
import {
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

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta';
const NAME = 'Gemini';
const CONTEXT = 1_048_576;

// @MX:NOTE: [AUTO] 모델 목록 API는 고를 수 있는 생각 깊이를 알려 주지 않아 직접 적는다(2026-12-27 공식 문서 기준).
//   새 모델이 나오면 여기에 더한다: https://ai.google.dev/gemini-api/docs/thinking
/** 고를 수 있는 모델(싼 것이 아래) */
export const GEMINI_MODELS = [
  { id: 'gemini-4-carbon', name: 'Gemini Carbon', efforts: ['low', 'medium', 'high'] },
  { id: 'gemini-4-neon', name: 'Gemini Neon', efforts: ['low', 'medium', 'high', 'xhigh'] },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    efforts: ['minimal', 'low', 'medium', 'high'],
  },
] as const;

/** 사용자의 키로 고를 수 있는 모델 */
export const geminiKeyModels = (available: readonly string[]): AiModel[] =>
  GEMINI_MODELS.filter((m) => available.includes(m.id)).map((m) => ({
    ...m,
    name: `${m.name} (Gemini API)`,
    effortsExact: true,
    contexts: [CONTEXT],
  }));

/** 키의 모양은 정해져 있지 않다(두 종류가 있고 바뀌는 중이다). 잘못 붙여 넣은 것만 거른다 */
export const geminiKeyProblem = (key: string): string | null =>
  /^[\x21-\x7e]{20,}$/.test(key.trim())
    ? null
    : 'Google AI Studio에서 만든 API 키를 붙여 넣어 주세요.';

function kindOf(status: number, error: Fields): RefusalKind | null {
  const reasons = Array.isArray(error.details)
    ? error.details.map((d) => textOf(fieldsOf(d).reason))
    : [];
  const code = `${textOf(error.code)} ${textOf(error.status)}`;
  if (status === 401 || reasons.some((r) => r.startsWith('API_KEY_'))) return 'key';
  if (status === 402 || /quota_exceeded/.test(code)) return 'quota';
  if (status === 403 || /PERMISSION_DENIED/i.test(code)) return 'denied';
  if (status === 404 || /NOT_FOUND/i.test(code)) return 'model';
  if (status === 429 || /RESOURCE_EXHAUSTED|rate_limit/i.test(code)) return 'rate';
  return status >= 500 || /timeout|unavailable|internal|overloaded/i.test(code) ? 'server' : null;
}
/** status가 0이면 응답 안에서 온 오류다 */
function refused(status: number, value: unknown): Error {
  const error = fieldsOf(value);
  const kind = kindOf(status, error);
  const detail = textOf(error.message) || `(${status})`;
  const text = refusalText(NAME, kind, detail);
  // 잠깐 몰린 것과 하루·한 달 한도를 같은 번호로 알려 주므로 둘 다 적는다
  return refusal(
    kind,
    kind === 'rate' ? `${text} 계속되면 Gemini 사용 한도를 확인해 주세요.` : text,
  );
}

const headers = (key: string): Record<string, string> => ({
  'x-goog-api-key': key,
  'content-type': 'application/json',
});

/** 키를 확인하고 쓸 수 있는 모델 ID를 읽는다 */
export async function geminiModels({
  key,
  fetch: request,
  url = GEMINI_URL,
}: KeyOptions): Promise<string[]> {
  const response = await callApi(NAME, request, `${url}/models?pageSize=1000`, {
    headers: headers(key),
  });
  if (!response.ok) {
    const error = await errorOf(response);
    throw kindOf(response.status, fieldsOf(error)) === 'key'
      ? new Error('붙여 넣은 키가 맞지 않아요.')
      : refused(response.status, error);
  }
  const { models } = fieldsOf(await response.json());
  return Array.isArray(models)
    ? models.map((m) => textOf(fieldsOf(m).name).replace(/^models\//, ''))
    : [];
}

const OUTPUT = ['thought', 'model_output', 'function_call'];

/** 대화를 Interactions API의 input으로 바꾼다 */
export const geminiInput = (messages: readonly AiMessage[]): unknown[] =>
  messages.flatMap((m): unknown[] => {
    if (m.role === 'user') return [{ type: 'user_input', content: m.text }];
    if (m.role === 'tool') {
      return m.results.map((r) => ({
        type: 'function_result',
        call_id: r.id,
        result: [{ type: 'text', text: r.text }],
      }));
    }
    // 저장하지 않고 이어 갈 때는 생각 단계를 받은 그대로 돌려보내야 한다
    const raw = m.parts.flatMap((p) =>
      p.type === 'raw' && OUTPUT.includes(textOf(fieldsOf(p.data).type)) ? [p.data] : [],
    );
    if (raw.length > 0) return raw;
    const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return text === '' ? [] : [{ type: 'model_output', content: [{ type: 'text', text }] }];
  });

export function geminiProvider(
  { key, fetch: request, url = GEMINI_URL }: KeyOptions,
  model: string,
  { effort }: Pick<AiModelSettings, 'effort'>,
): AiProvider {
  return {
    async *send({ instructions, messages, tools, signal }): AsyncGenerator<AiPart> {
      const response = await callApi(NAME, request, `${url}/interactions`, {
        method: 'POST',
        signal,
        headers: headers(key),
        body: JSON.stringify({
          model,
          system_instruction: instructions,
          input: geminiInput(messages),
          tools: tools.map((t) => ({
            type: 'function',
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
          })),
          ...(effort !== null && { generation_config: { thinking_level: effort } }),
          store: false,
          stream: true,
        }),
      });
      if (!response.ok) throw refused(response.status, await errorOf(response));
      // 단계마다 번호가 있어, 섞여 와도 제 단계에 붙인다
      const steps = new Map<unknown, { step: Fields; text: string; json: string }>();
      for await (const event of eventsOf(NAME, response, signal)) {
        const at = steps.get(event.index);
        switch (event.event_type) {
          case 'step.start':
            steps.set(event.index, { step: { ...fieldsOf(event.step) }, text: '', json: '' });
            break;
          case 'step.delta': {
            const delta = fieldsOf(event.delta);
            if (!at) break;
            if (delta.type === 'text') at.text += textOf(delta.text);
            if (delta.type === 'arguments_delta') at.json += textOf(delta.arguments);
            if (delta.type === 'thought_signature') at.step.signature = delta.signature;
            break;
          }
          case 'step.stop': {
            if (!at) break;
            steps.delete(event.index);
            const { step, text, json } = at;
            if (step.type === 'function_call') {
              const input = json === '' ? step.arguments : inputOf(json);
              yield { type: 'raw', data: { ...step, arguments: input ?? {} } };
              yield { type: 'toolCall', id: textOf(step.id), name: textOf(step.name), input };
            } else if (step.type === 'model_output') {
              if (text === '') break;
              yield { type: 'raw', data: { ...step, content: [{ type: 'text', text }] } };
              yield { type: 'text', text };
            } else yield { type: 'raw', data: step };
            break;
          }
          case 'interaction.completed': {
            const { status, usage: used, errors } = fieldsOf(event.interaction);
            if (status === 'failed' || status === 'cancelled') {
              throw refused(0, Array.isArray(errors) ? errors[0] : null);
            }
            if (status === 'incomplete' || status === 'requires_continuation') {
              throw refusal(null, TOO_LONG);
            }
            const usage = fieldsOf(used);
            yield {
              type: 'usage',
              sent: countOf(usage.total_input_tokens),
              received: countOf(usage.total_output_tokens) + countOf(usage.total_thought_tokens),
            };
            return;
          }
          case 'error':
            throw refused(0, event.error);
        }
      }
      throw cutError(NAME);
    },
  };
}
