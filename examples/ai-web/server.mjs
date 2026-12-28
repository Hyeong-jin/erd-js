// AI 명령창을 붙인 웹사이트의 서버 예제. OpenAI 키는 이 서버에만 있고, 페이지는 /api/ai로만 말한다.
//   node server.mjs                      키 없이: 정해진 답만 하는 가짜 AI
//   OPENAI_API_KEY=… node server.mjs     진짜 OpenAI. 요청마다 이 키의 주인에게 요금이 나온다
import { createServer } from 'node:http';
import { demoBackend } from '@erd-js/ai/demo';
import { CLIENT_ADDRESS, nodeHandler } from '@erd-js/ai/node';
import { openAiBackend } from '@erd-js/ai/openai';
import { createAiHandler, createRateLimit } from '@erd-js/ai/server';
import { createServer as createVite } from 'vite';

const key = process.env.OPENAI_API_KEY;
const port = Number(process.env.PORT ?? 5180);

// 요청 하나에 AI를 여러 번(최대 8번) 부를 수 있다. 사람마다의 한도와, 모두를 더한 하루 한도를 함께 둔다
const perVisitor = createRateLimit({ requests: 60, minutes: 10 });
const everyone = createRateLimit({ requests: 1000, minutes: 24 * 60 });

const ai = nodeHandler(
  createAiHandler({
    // models를 정하지 않으면 가장 싼 모델 하나만 고를 수 있다
    backend: key ? openAiBackend({ key }) : demoBackend(),
    // 실제 사이트에서는 여기서 로그인도 확인한다. 확인하지 않으면 누구나 내 키로 요청할 수 있다
    allow(request) {
      if (request.method === 'GET') return true;
      const visitor = request.headers.get(CLIENT_ADDRESS) ?? '';
      if (perVisitor(visitor) && everyone('all')) return true;
      return '요청이 너무 많아요. 잠시 뒤 다시 요청해 주세요.';
    },
    maxBytes: 500_000,
    onUsage: ({ model, sent, received }) =>
      console.log(`${model}: ${sent} tokens in, ${received} out`),
    onError: (error) => console.error(error),
  }),
);

// 페이지는 Vite 개발 서버가 준다. 배포할 때는 `vite build` 결과를 주는 서버로 바꾼다
const vite = await createVite({ server: { middlewareMode: true }, appType: 'spa' });

createServer((req, res) => {
  if (req.url?.split('?')[0] === '/api/ai') void ai(req, res);
  else vite.middlewares(req, res);
}).listen(port, '127.0.0.1', () => {
  console.log(`http://localhost:${port} — ${key ? 'OpenAI' : '가짜 AI(정해진 답)'}`);
});
