// AI 명령창 페이지의 데모. 이 사이트에는 서버가 없고 진짜 키도 두지
// 않는다: 서버 쪽 처리기를 페이지 안에서 돌리고, 정해진 답만 하는 가짜 AI를 잇는다. 요청은 브라우저를 떠나지 않는다.
// run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import { demoBackend } from '@erd-js/ai/demo';
import { createAiHandler } from '@erd-js/ai/server';
import { mountAi, type WebAi } from '@erd-js/ai/web';
import type { ErdEditor } from '@erd-js/core';
import { translate, type Lang } from '../i18n/i18n';
import { AI_LABELS_EN, AI_SESSION_TEXTS_EN } from './ai-labels-en';
import type { Demo } from './demo';

/** 사이트 서버를 대신하는 가짜 fetch */
function demoServer(lang: Lang): typeof fetch {
  const handler = createAiHandler({ backend: demoBackend({ lang }), allow: () => true });
  return (url, init) => handler(new Request(new URL(String(url), location.href), init));
}

/** 가짜 AI가 답하는 요청들 */
export const AI_REQUESTS = [
  'aiCommand.try.coupon',
  'aiCommand.try.phone',
  'aiCommand.try.shipping',
] as const;

/** 그 요청들을 첫 화면의 보기로 둔 문구 */
const labelsOf = (lang: Lang) => ({
  ...(lang === 'en' && AI_LABELS_EN),
  suggestions: AI_REQUESTS.map((key) => translate(lang, key)),
});

const mount = {
  keyCalls: ['mountAi(editor, {', "url: '/api/ai'"],
  snippet: `import { mountAi } from '@erd-js/ai/web';

const ai = mountAi(editor, {
  host, // the element you gave to createErd
  url: '/api/ai', // your own server, not the AI service
  diagram: 'order-system', // keeps the conversation in this browser
});

// Open the window from your own button…
ai.panel.toggle();
// …or send a request for the user
ai.ask('Add coupons');`,
  run(editor: ErdEditor, host: HTMLElement, lang: Lang): WebAi {
    return mountAi(editor, {
      host,
      url: '/api/ai',
      fetch: demoServer(lang),
      storage: null,
      labels: labelsOf(lang),
      ...(lang === 'en' && { sessionTexts: AI_SESSION_TEXTS_EN }),
    });
  },
} satisfies Demo;

const ask = {
  keyCalls: ['ai.ask('],
  snippet: mount.snippet,
  run(ai: WebAi, request: string): void {
    ai.ask(request);
  },
} satisfies Demo;

/** 페이지를 떠날 때 명령창을 먼저 치우고 엔진을 놓는다 */
const release = {
  keyCalls: ['ai.destroy()', 'editor.release()'],
  snippet: `// When you are done: stop the AI first, then give back the WebGL context
ai.destroy();
editor.release();`,
  run(ai: WebAi, editor: ErdEditor): void {
    ai.destroy();
    editor.release();
  },
} satisfies Demo;

/** 서버 쪽 코드. 이 사이트에서는 돌지 않는다(예제 examples/ai-web이 같은 호출을 한다) */
export const SERVER_SAMPLE = `// Runs on your server only
import { openAiBackend } from '@erd-js/ai/openai';
import { createAiHandler, createRateLimit } from '@erd-js/ai/server';

const limit = createRateLimit({ requests: 60, minutes: 10 });

export const handler = createAiHandler({
  backend: openAiBackend({ key: process.env.OPENAI_API_KEY ?? '' }),
  async allow(request) {
    const user = await signedInUser(request); // your own login check
    if (request.method === 'GET') return user !== null;
    return user !== null && limit(user.id);
  },
});

// Next.js: app/api/ai/route.ts
export { handler as GET, handler as POST };`;

export const AI_COMMAND_DEMOS = { mount, ask, release };
