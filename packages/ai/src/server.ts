// 웹사이트의 서버 쪽(@erd-js/ai/server). 브라우저 대신 AI를 부른다: 키는 여기에만 있고 브라우저로 가지 않는다(설계 §7 결정 3).
// 표준 Request → Response 함수라 Cloudflare, Next.js, Deno 등에서 그대로 쓰고, Node의 http에는 nodeHandler(@erd-js/ai/node)로 잇는다.
//   GET  → { models }                                  고를 수 있는 모델
//   POST { model, effort, context, messages } → NDJSON  줄마다 응답 조각 하나, 마지막 줄은 { type: 'end' }나 { type: 'error', text }
import { instructions, TOOLS } from './prompt.ts';
import { OwnerError } from './errors.ts';
import type { AiBackend, AiMessage, AiPart } from './types.ts';

export interface AiServerOptions {
  readonly backend: AiBackend;
  /**
   * 이 요청을 받을지 정한다. 요청마다 사이트 주인에게 요금이 나오므로 반드시 정해야 한다(로그인 확인, 횟수 제한 등).
   * true면 받고, 글을 돌려주면 그 글을 사용자에게 보이고 거절한다
   */
  readonly allow: (request: Request) => boolean | string | Promise<boolean | string>;
  /** 요청을 받을 사이트의 주소(예: https://example.com). 없으면 이 서버와 같은 주소의 페이지만 받는다 */
  readonly origins?: readonly string[];
  /** 받을 요청 본문의 가장 큰 크기(바이트). 기본 1,000,000 */
  readonly maxBytes?: number;
  /** 한 번 부를 때마다 쓴 토큰 수 */
  readonly onUsage?: (usage: { model: string; sent: number; received: number }) => void;
  /** 사용자에게는 짧게만 보이는 오류의 원본 */
  readonly onError?: (error: unknown) => void;
  readonly texts?: Partial<AiServerTexts>;
}

/** 사용자에게 보일 문구 */
export interface AiServerTexts {
  readonly refused: string;
  readonly tooLarge: string;
  readonly unavailable: string;
}

const TEXTS: AiServerTexts = {
  refused: '이 요청은 받을 수 없어요.',
  tooLarge: '보낼 내용이 너무 커요. 새 대화를 시작하거나 테이블을 더 적게 골라 주세요.',
  unavailable: '지금은 AI를 쓸 수 없어요. 잠시 뒤 다시 요청해 주세요.',
};

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';

/** 조각의 아는 칸만 옮긴다. 모르는 모양이면 null */
function readPart(value: unknown): AiPart | null {
  if (!isFields(value)) return null;
  if (value.type === 'text' && isText(value.text)) return { type: 'text', text: value.text };
  if (value.type === 'raw') return { type: 'raw', data: value.data };
  if (value.type === 'toolCall' && isText(value.id) && isText(value.name)) {
    return { type: 'toolCall', id: value.id, name: value.name, input: value.input };
  }
  return null;
}

function readMessage(value: unknown): AiMessage | null {
  if (!isFields(value)) return null;
  if (value.role === 'user' && isText(value.text)) return { role: 'user', text: value.text };
  if (value.role === 'assistant' && Array.isArray(value.parts)) {
    const parts = value.parts.map(readPart);
    return parts.some((p) => p === null) ? null : { role: 'assistant', parts: parts as AiPart[] };
  }
  if (value.role === 'tool' && Array.isArray(value.results)) {
    const results = value.results.map((r: unknown) =>
      isFields(r) && isText(r.id) && isText(r.text) ? { id: r.id, text: r.text } : null,
    );
    return results.some((r) => r === null)
      ? null
      : { role: 'tool', results: results as { id: string; text: string }[] };
  }
  return null;
}

/** 본문을 한도까지만 읽는다. 넘으면 null(content-length를 믿지 않는다) */
async function readBody(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

// @MX:ANCHOR: [AUTO] 브라우저의 요청이 AI 서비스로 가는 하나뿐인 입구
// @MX:REASON: 안내문과 도구는 서버가 정하고 브라우저가 보낸 것은 쓰지 않는다. 이 규칙, 출처 확인, allow를 빼면 남이 주인의 키로 아무 일이나 시킬 수 있다
export function createAiHandler(options: AiServerOptions): (request: Request) => Promise<Response> {
  const { backend, maxBytes = 1_000_000 } = options;
  const texts = { ...TEXTS, ...options.texts };
  const refuse = (status: number, text: string): Response =>
    Response.json({ error: text }, { status, headers: { 'cache-control': 'no-store' } });
  const report = (error: unknown): string => {
    if (error instanceof OwnerError || !(error instanceof Error)) {
      options.onError?.(error);
      return texts.unavailable;
    }
    return error.message;
  };

  return async (request) => {
    const origin = request.headers.get('origin');
    const allowed = options.origins ?? [new URL(request.url).origin];
    if (origin !== null && !allowed.includes(origin)) return refuse(403, texts.refused);
    const post = request.method === 'POST';
    if (!post && request.method !== 'GET') return refuse(405, texts.refused);
    // 다른 사이트의 양식이 보낼 수 없는 형식만 받는다
    if (post && !/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
      return refuse(415, texts.refused);
    }
    try {
      const verdict = await options.allow(request);
      if (verdict !== true) return refuse(403, verdict === false ? texts.refused : verdict);
      const models = await backend.models();
      if (!post) {
        return Response.json({ models }, { headers: { 'cache-control': 'no-store' } });
      }
      const text = await readBody(request, maxBytes);
      if (text === null) return refuse(413, texts.tooLarge);
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        // 아래에서 모양이 다르다고 답한다
      }
      if (!isFields(body) || !Array.isArray(body.messages)) return refuse(400, texts.refused);
      const messages = body.messages.map(readMessage);
      const model = models.find((m) => m.id === (body as Fields).model);
      if (!model || messages.length === 0 || messages.some((m) => m === null)) {
        return refuse(400, texts.refused);
      }
      const { effort, context } = body;
      const provider = backend.connect(model.id, {
        effort: isText(effort) && model.efforts.includes(effort) ? effort : null,
        context: typeof context === 'number' && model.contexts.includes(context) ? context : null,
      });
      const abort = new AbortController();
      request.signal.addEventListener('abort', () => abort.abort(), { once: true });
      const parts = provider.send({
        instructions: instructions(),
        messages: messages as AiMessage[],
        tools: TOOLS,
        signal: abort.signal,
      });
      return new Response(stream(parts, model.id, abort), {
        headers: {
          'content-type': 'application/x-ndjson; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    } catch (error) {
      options.onError?.(error);
      return refuse(503, texts.unavailable);
    }
  };

  function stream(
    parts: AsyncIterable<AiPart>,
    model: string,
    abort: AbortController,
  ): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    const line = (value: object): Uint8Array => encoder.encode(`${JSON.stringify(value)}\n`);
    return new ReadableStream({
      async start(controller) {
        try {
          for await (const part of parts) {
            if (abort.signal.aborted) return;
            if (part.type === 'usage') {
              options.onUsage?.({ model, sent: part.sent, received: part.received });
            }
            controller.enqueue(line(part));
          }
          controller.enqueue(line({ type: 'end' }));
        } catch (error) {
          if (abort.signal.aborted) return;
          controller.enqueue(line({ type: 'error', text: report(error) }));
        }
        controller.close();
      },
      // 사용자가 멈추거나 페이지를 떠났다: AI도 멈춰 요금이 더 나오지 않게 한다
      cancel: () => abort.abort(),
    });
  }
}

/** 같은 사람이 정한 시간에 정한 수만큼만 요청하게 한다. 서버 하나의 메모리에서만 센다(여러 대면 공용 저장소를 쓴다) */
export function createRateLimit({
  requests,
  minutes,
}: {
  readonly requests: number;
  readonly minutes: number;
}): (who: string) => boolean {
  const seen = new Map<string, number[]>();
  return (who) => {
    const now = Date.now();
    const since = now - minutes * 60_000;
    // 오래된 사람을 지워 메모리가 계속 늘지 않게 한다
    if (seen.size > 10_000) {
      for (const [key, times] of seen) if ((times.at(-1) ?? 0) <= since) seen.delete(key);
    }
    const recent = (seen.get(who) ?? []).filter((t) => t > since);
    if (recent.length >= requests) return false;
    seen.set(who, [...recent, now]);
    return true;
  };
}
