// Node의 http(와 Express)에서 createAiHandler를 쓰게 잇는다(@erd-js/ai/node).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeStream } from 'node:stream/web';

/**
 * 방문자의 주소를 담는 머리글. allow에서 횟수를 셀 때 쓴다. 방문자가 보낸 값은 버리고 실제 연결의 주소로 바꾼다.
 * 프록시 뒤에서는 프록시의 주소가 되므로, 그때는 프록시가 믿을 수 있게 넣어 주는 머리글을 쓴다
 */
export const CLIENT_ADDRESS = 'x-erd-client-address';

/** origin: 이 서버를 여는 주소. 프록시 뒤처럼 Host 머리글이 바깥 주소와 다르면 정해야 한다 */
export function nodeHandler(
  handler: (request: Request) => Promise<Response>,
  { origin }: { readonly origin?: string } = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    let response: Response;
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      }
      headers.set(CLIENT_ADDRESS, req.socket.remoteAddress ?? '');
      const secure = 'encrypted' in req.socket && req.socket.encrypted === true;
      const base = origin ?? `${secure ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;
      const body = req.method === 'GET' || req.method === 'HEAD' ? null : Readable.toWeb(req);
      // duplex는 본문을 흘려보낼 때 Node가 요구하지만 DOM 타입에는 없다
      const init = { method: req.method, headers, body, signal: abort.signal, duplex: 'half' };
      response = await handler(new Request(new URL(req.url ?? '/', base), init as RequestInit));
    } catch {
      // 주소나 머리글이 요청 하나로 읽히지 않는다. 던지면 서버가 멈춘다
      res.writeHead(400).end();
      return;
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) {
      res.end();
      return;
    }
    const stream = Readable.fromWeb(response.body as NodeStream);
    // 사용자가 중간에 끊은 것은 오류가 아니다
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };
}
