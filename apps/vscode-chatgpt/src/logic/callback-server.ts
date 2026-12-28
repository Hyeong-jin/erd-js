// 브라우저 로그인이 돌아오는 자리: 이 컴퓨터(127.0.0.1)에서만 받는 작은 서버. 로그인 한 번 동안만 켠다.
// 토큰은 여기로 오지 않는다(한 번 쓰는 코드만 온다). vscode를 import하지 않는다
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CALLBACK_PATH } from '@erd-js/ai/chatgpt';

/** 이 안에 로그인을 마치지 않으면 그만둔다 */
export const SIGN_IN_TIMEOUT = 10 * 60_000;

const page = (text: string): string =>
  `<!doctype html><html lang="ko"><meta charset="utf-8"><title>erd-js</title><body style="font:16px system-ui;margin:20vh auto;max-width:28em;text-align:center"><p>${text}</p></body></html>`;

export interface CallbackServer<T> {
  readonly redirectUri: string;
  /** read가 null이 아닌 값을 준 첫 요청의 결과. 닫거나 시간이 다 되면 null */
  readonly result: Promise<T | null>;
  close(): void;
}

/** read는 돌아온 값을 검사한다. null이면 우리가 시작한 로그인이 아니므로 계속 기다린다 */
export async function listenForCallback<T extends NonNullable<unknown>>(
  read: (params: URLSearchParams) => T | null,
  timeout = SIGN_IN_TIMEOUT,
): Promise<CallbackServer<T>> {
  let settle!: (value: T | null) => void;
  const result = new Promise<T | null>((resolve) => {
    settle = resolve;
  });
  const server = createServer((request, response) => {
    const answer = (status: number, text: string): void => {
      response.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        connection: 'close',
      });
      response.end(page(text));
    };
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
      answer(404, '없는 주소예요.');
      return;
    }
    const value = read(url.searchParams);
    if (value === null) {
      answer(400, '이 로그인은 VS Code에서 시작한 것이 아니에요. VS Code에서 다시 시작해 주세요.');
      return;
    }
    answer(200, 'VS Code로 돌아가 주세요. 이 창은 닫아도 돼요.');
    settle(value);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // 포트는 남는 것을 쓴다. 등록한 주소에서 포트만 달라도 된다
    server.listen(0, '127.0.0.1', resolve);
  });
  const timer = setTimeout(() => settle(null), timeout);
  const { port } = server.address() as AddressInfo;
  return {
    redirectUri: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
    result,
    close() {
      clearTimeout(timer);
      settle(null);
      server.close();
    },
  };
}
