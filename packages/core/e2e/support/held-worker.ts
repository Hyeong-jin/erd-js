// 배치 결과 전달 시점을 붙잡는 시험용 워커 래퍼 (SPEC-ENGINE-001 T-061, AC-ENG-020 Given).
// 실제 모듈 워커(시험 페이지의 layout-worker.js, 엔진 배포 청크와 같은 소스)를 열어 요청은 그대로 넘기고,
// 결과는 hold가 켜져 있으면 시험이 release(요청 번호)를 부를 때까지 엔진에 전하지 않는다. 결과 위치는 사본을 남긴다(판정용).
import type { LayoutWorkerFactory, LayoutWorkerLike } from '../../src/render/layout-client.js';
import type { LayoutRequest, LayoutResponse } from '../../src/render/layout-worker.js';

export interface HeldWorkers {
  readonly factory: LayoutWorkerFactory;
  /** 보낸 요청(보낸 순서) */
  posted(): { id: number; kind: string }[];
  /** 도착했지만 엔진에 전하지 않은 결과의 요청 번호(도착 순서) */
  held(): number[];
  /** 그 요청의 결과를 엔진에 전한다. 붙잡은 것이 없으면 false */
  release(id: number): boolean;
  /** 요청 번호 → 결과 위치 사본(도착한 것) */
  result(id: number): Float32Array | undefined;
  /** 워커가 끝났는가(release·dispose) */
  terminated(): boolean;
}

export function createHeldWorkers(url: URL, hold: boolean): HeldWorkers {
  const posted: { id: number; kind: string }[] = [];
  const held = new Map<number, LayoutResponse>();
  const results = new Map<number, Float32Array>();
  let wrapper: LayoutWorkerLike | null = null;
  let ended = false;
  const factory: LayoutWorkerFactory = () => {
    const real = new Worker(url, { type: 'module' });
    const w: LayoutWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage(message: LayoutRequest, transfer: Transferable[]) {
        posted.push({ id: message.id, kind: message.kind });
        real.postMessage(message, transfer);
      },
      terminate() {
        ended = true;
        real.terminate();
      },
    };
    real.onmessage = (event: MessageEvent<LayoutResponse>) => {
      const data = event.data;
      if ('positions' in data) results.set(data.id, data.positions.slice());
      if (hold) held.set(data.id, data);
      else w.onmessage?.({ data });
    };
    real.onerror = (event) => w.onerror?.(event);
    wrapper = w;
    return w;
  };
  return {
    factory,
    posted: () => posted.map((p) => ({ ...p })),
    held: () => [...held.keys()],
    release(id) {
      const data = held.get(id);
      if (data === undefined || wrapper === null) return false;
      held.delete(id);
      wrapper.onmessage?.({ data });
      return true;
    },
    result: (id) => results.get(id),
    terminated: () => ended,
  };
}
