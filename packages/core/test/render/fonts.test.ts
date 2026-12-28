import { describe, expect, it } from 'vitest';
import {
  FONT_WAIT_MS,
  createDocumentFontLoader,
  createFontFlow,
} from '../../src/render/glyph-atlas/fonts.js';

// T-029 글꼴 흐름 상태 기계 (REQ-ENG-006 둘째~넷째 문장, design.md §4 글꼴 흐름 1~4).
// t = 0은 엔진을 컨테이너에 붙인 시점(마운트). 시계는 가짜(now)를 넣는다.
//  1. 대기 시간 상한(기본 3초) 전이고 웹 글꼴이 아직이면 글리프를 만들지 않는다(요청이 이미 실패했어도).
//  2. 상한이 먼저 지나면 대체 글꼴로 만든다.
//  3. 대체 글꼴로 만든 뒤 웹 글꼴이 도착하면 아틀라스를 비우고 웹 글꼴로 다시 만든다(generation 증가).
//  4. 글꼴이 끝내 오지 않으면(응답 실패 포함) 대체 글꼴을 계속 쓴다.

const WEB = '"ErdTestFont", "Apple SD Gothic Neo", sans-serif';
const FALLBACK = '"Apple SD Gothic Neo", sans-serif';

function deferred() {
  let resolve!: (ok: boolean) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 마이크로태스크를 비운다(load 약속의 then이 돈 뒤) */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function setup(options: { timeoutMs?: number; webFont?: string | null } = {}) {
  let t = 0;
  const load = deferred();
  let loads = 0;
  let changes = 0;
  const flow = createFontFlow({
    webFont: options.webFont === undefined ? WEB : options.webFont,
    fallbackFont: FALLBACK,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    now: () => t,
    load: () => {
      loads++;
      return load.promise;
    },
    onChange: () => changes++,
  });
  return {
    flow,
    load,
    at: (ms: number) => (t = ms),
    loads: () => loads,
    changes: () => changes,
  };
}

describe('글꼴 대기 시간 상한', () => {
  it('기본 대기 시간 상한은 3초다', () => {
    expect(FONT_WAIT_MS).toBe(3_000);
  });

  it('마운트하자마자 웹 글꼴 로딩을 한 번 시작하고, 상한 전에는 글리프를 만들 글꼴이 없다(null)', () => {
    const s = setup();
    expect(s.loads()).toBe(1);
    s.at(2_999);
    expect(s.flow.font()).toBeNull();
    expect(s.flow.state).toBe('waiting');
  });

  it('상한 전에 웹 글꼴이 오면 웹 글꼴로 만든다(비우기 없음)', async () => {
    const s = setup();
    s.at(800);
    s.load.resolve(true);
    await settle();
    expect(s.flow.state).toBe('web');
    expect(s.flow.font()).toBe(WEB);
    expect(s.flow.generation).toBe(0);
    expect(s.changes()).toBe(1);
  });

  it('상한이 먼저 지나면 대체 글꼴로 만든다(t = 3초부터)', () => {
    const s = setup();
    s.at(3_000);
    expect(s.flow.font()).toBe(FALLBACK);
    expect(s.flow.state).toBe('fallback');
  });

  it('웹 글꼴 요청이 상한 전에 실패해도 상한까지 기다린 뒤 대체 글꼴로 시작한다', async () => {
    const s = setup();
    s.at(500);
    s.load.resolve(false);
    await settle();
    expect(s.flow.font()).toBeNull();
    expect(s.flow.webFailed).toBe(true);
    s.at(2_999);
    expect(s.flow.font()).toBeNull();
    s.at(3_000);
    expect(s.flow.font()).toBe(FALLBACK);
  });

  it('요청이 예외로 끝나도(HTTP 404 등) 실패로 보고 같은 규칙을 따른다', async () => {
    const s = setup();
    s.load.reject(new Error('NetworkError'));
    await settle();
    expect(s.flow.webFailed).toBe(true);
    expect(s.flow.font()).toBeNull();
    s.at(3_000);
    expect(s.flow.font()).toBe(FALLBACK);
  });

  it('호스트가 정한 상한 값을 쓴다', () => {
    const s = setup({ timeoutMs: 500 });
    s.at(499);
    expect(s.flow.font()).toBeNull();
    s.at(500);
    expect(s.flow.font()).toBe(FALLBACK);
  });
});

describe('웹 글꼴 늦은 도착과 실패', () => {
  it('대체 글꼴로 만든 뒤 웹 글꼴이 오면 generation을 올려 아틀라스 비우기·재생성을 알린다', async () => {
    const s = setup();
    s.at(3_000);
    expect(s.flow.font()).toBe(FALLBACK);
    s.at(10_000);
    s.load.resolve(true);
    await settle();
    expect(s.flow.state).toBe('web');
    expect(s.flow.font()).toBe(WEB);
    expect(s.flow.generation).toBe(1);
    expect(s.changes()).toBe(1);
  });

  it('대체 글꼴을 쓰기 전에(아무도 font()를 묻지 않은 채) 상한이 지난 뒤 웹 글꼴이 와도 대체 상태였으므로 generation이 오른다', async () => {
    const s = setup();
    s.at(5_000);
    s.load.resolve(true);
    await settle();
    expect(s.flow.generation).toBe(1);
    expect(s.flow.font()).toBe(WEB);
  });

  it('글꼴이 끝내 오지 않으면 대체 글꼴을 계속 쓰고 비우기(generation)도 없다', async () => {
    const s = setup();
    s.load.resolve(false);
    await settle();
    for (const t of [3_000, 9_000, 15_000]) {
      s.at(t);
      expect(s.flow.font()).toBe(FALLBACK);
    }
    expect(s.flow.generation).toBe(0);
    expect(s.changes()).toBe(0);
  });

  it('웹 글꼴을 정하지 않았으면 기다리지 않고 바로 대체 글꼴로 만든다(로딩 없음)', () => {
    const s = setup({ webFont: null });
    expect(s.loads()).toBe(0);
    expect(s.flow.font()).toBe(FALLBACK);
    expect(s.flow.state).toBe('fallback');
  });

  it('해제한 뒤 도착한 웹 글꼴은 알리지 않는다', async () => {
    const s = setup();
    s.flow.dispose();
    s.load.resolve(true);
    await settle();
    expect(s.changes()).toBe(0);
  });
});

describe('문서 글꼴 로더 (document.fonts)', () => {
  type LoadResult = { faces?: unknown[]; error?: Error };
  const docWith = (results: Record<string, LoadResult>) => {
    const asked: string[] = [];
    const fonts = {
      load(font: string) {
        asked.push(font);
        const family = /"(.+)"/.exec(font)?.[1] ?? '';
        const r = results[family] ?? { faces: [] };
        return r.error ? Promise.reject(r.error) : Promise.resolve(r.faces ?? []);
      },
    };
    return { doc: { fonts } as unknown as Document, asked };
  };

  it('정한 글꼴마다 `<크기>px "이름"`으로 불러오고, 선언된 글꼴을 다 불러오면 true', async () => {
    const { doc, asked } = docWith({ Pretendard: { faces: [{}] } });
    const load = createDocumentFontLoader(doc, ['Pretendard Variable', 'Pretendard'], 32);
    await expect(load()).resolves.toBe(true);
    expect(asked).toEqual(['32px "Pretendard Variable"', '32px "Pretendard"']);
  });

  it('어느 글꼴도 @font-face로 선언되지 않았으면(빈 결과) false — 웹 글꼴이 오지 않은 것으로 본다', async () => {
    const { doc } = docWith({});
    await expect(createDocumentFontLoader(doc, ['Pretendard'], 32)()).resolves.toBe(false);
  });

  it('요청이 실패하면(HTTP 404 등으로 거부) false', async () => {
    const { doc } = docWith({ ErdTestFont: { error: new Error('NetworkError') } });
    await expect(createDocumentFontLoader(doc, ['ErdTestFont'], 32)()).resolves.toBe(false);
  });

  it('문서에 FontFaceSet이 없으면 false', async () => {
    await expect(createDocumentFontLoader({} as Document, ['X'], 32)()).resolves.toBe(false);
  });
});
