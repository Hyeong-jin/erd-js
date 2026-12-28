// 내장 UI 페이지의 처음 화면 (SPEC-UI-005 REQ-FIT-011, AC-FIT-011 (4)).
// 페이지는 UI 없이 엔진을 만든 뒤 mountUi로 붙이므로, 처음 붙인 뒤 한 번 내용 범위와 보기 여백(툴바 덮는 높이)으로 처음 화면을 계산한다.
// 부품 체크 상자로 다시 붙일 때는 화면을 그대로 둔다. happy-dom에는 WebGL2가 없으므로 엔진과 mountUi를 대역으로 바꾼다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiHandle } from '@erd-js/core/ui';

/** 그룹이 있는 예제 스키마의 대역 범위(테이블 y 0, 그룹 제목 띠 48) */
const BG = { x: 0, y: -48, width: 600, height: 500 };
const log: string[] = [];
/** 대역 엔진의 위쪽 보기 여백: 대역 mountUi가 툴바 덮는 높이 46을 알리고 뗄 때 0으로 되돌린다(REQ-FIT-007·010) */
let top = 0;

vi.mock('@erd-js/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/core')>()),
  createErd: () => ({
    setViewport: (v: unknown) => log.push(`setViewport(${JSON.stringify(v)})`),
    getContentBounds: () => ({ ...BG }),
    getViewInsets: () => ({ top, right: 0, bottom: 0, left: 0 }),
    release: () => log.push('release'),
    // 페이지가 색 계획을 편집기 테마로 따른다(SPEC-SITE-003 M4 F-06). 이 시험의 화면 순서와 무관해 기록하지 않는다
    setTheme: () => undefined,
    // DDL 데모가 처음 화면 뒤에 물리 이름 보기로 둔다(AC-EDIT-023 (4)). 기록하지 않는다
    setView: () => ({ ok: true }),
  }),
}));
vi.mock('@erd-js/core/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/core/ui')>()),
  mountUi: (): UiHandle => {
    log.push('mountUi');
    top = 46;
    return {
      root: document.createElement('div'),
      slot: () => null,
      destroy: () => {
        log.push('destroy');
        top = 0;
      },
    };
  },
}));

// SPEC-EDIT-001 AC-EDIT-023 (4): 그리기 데모의 createEditor 감싸개와 React 데모 둘도 같은 대역으로 부른다
type Captured = { createEditor?: (host: HTMLElement, options: object) => unknown };
const seen: { options: Captured | null } = { options: null };
vi.mock('@erd-js/markdown', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/markdown')>()),
  renderErdBlocks: (_root: ParentNode, options: Captured) => {
    seen.options = options;
    return { blocks: [], release: () => {}, stateOf: () => null };
  },
}));
vi.mock('@erd-js/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    ErdEditor: forwardRef(function FakeErdEditor(_props: object, ref) {
      useImperativeHandle(
        ref,
        () => ({
          setViewport: (v: unknown) => log.push(`setViewport(${JSON.stringify(v)})`),
          getContentBounds: () => ({ ...BG }),
          getViewInsets: () => ({ top, right: 0, bottom: 0, left: 0 }),
          setTheme: () => undefined,
        }),
        [],
      );
      return null;
    }),
  };
});

const { default: builtInUi } = await import('../src/pages/built-in-ui');
const { default: uiOptions } = await import('../src/pages/ui-options');
const { translate } = await import('../src/i18n/i18n');
const { startViewport, loadSampleSchema } = await import('../src/demos/sample-schema');
const { HOME_DEMO } = await import('../src/demos/home-demo');
const { ENGINE_DEMOS } = await import('../src/demos/engine-demos');
const { DDL_DEMOS } = await import('../src/demos/ddl-demos');
const { MARKDOWN_DEMOS } = await import('../src/demos/markdown-demos');
const { REACT_DEMOS } = await import('../src/demos/react-demos');
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');

afterEach(() => {
  log.length = 0;
  top = 0;
  document.body.replaceChildren();
});

describe('built-in UI page start view (SPEC-UI-005 AC-FIT-011 (4))', () => {
  it('computes the start view once after the first mountUi and keeps it when a part switch remounts the UI', () => {
    const main = document.createElement('main');
    document.body.append(main);
    const cleanup = builtInUi.mount(main, {
      lang: 'en',
      t: (key) => translate('en', key),
      navigate: () => undefined,
    });
    const first = log.indexOf('mountUi');
    expect(first).toBeGreaterThanOrEqual(0);
    // 첫 mountUi 뒤 setViewport 한 건: 툴바 덮는 높이 46 + 24 아래에서 그룹 제목 띠가 시작한다
    expect(log.slice(first + 1)).toEqual(['setViewport({"x":-24,"y":-118,"zoom":1})']);
    const before = log.length;
    // 부품 체크 상자 하나를 끄고 켠다 → UI만 떼었다 다시 붙고 화면은 그대로
    const minimap = [...main.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      (input) => input.closest('label')?.textContent?.includes('minimap'),
    );
    if (!minimap) throw new Error('no minimap switch');
    minimap.click();
    minimap.click();
    expect(log.slice(before)).toEqual(['destroy', 'mountUi', 'destroy', 'mountUi']);
    cleanup();
  });
});

// SPEC-EDIT-001 REQ-EDIT-023: 루트 폭이 600 미만이면 배율 0.75로 열어 내용 왼쪽 위가 캔버스 왼쪽·위쪽 여백 아래 24 CSS px에 온다
describe('AC-EDIT-023 좁은 틀 배율 0.75', () => {
  const ctx: Parameters<typeof builtInUi.mount>[1] = {
    lang: 'en',
    t: (key) => translate('en', key),
    navigate: () => undefined,
  };
  /** 마지막 setViewport 값 */
  const last = (): { x: number; y: number; zoom: number } => {
    const line = [...log].reverse().find((l) => l.startsWith('setViewport('));
    if (!line) throw new Error('no setViewport');
    return JSON.parse(line.slice('setViewport('.length, -1)) as {
      x: number;
      y: number;
      zoom: number;
    };
  };

  it('(1)(2) 루트 폭 341이면 배율 0.75, 600이면 배율 1', () => {
    const bounds = { x: -16, y: -48, width: 300, height: 200 };
    const insets = { top: 48, right: 0, bottom: 0, left: 0 };
    expect(startViewport(bounds, insets, 341)).toEqual({ x: -48, y: -144, zoom: 0.75 });
    expect(startViewport(bounds, insets, 600)).toEqual({ x: -40, y: -120, zoom: 1 });
    // 아직 배치되지 않은 루트(폭 0)는 넓은 틀로 본다(기존 시험들의 happy-dom 루트)
    expect(startViewport(bounds, insets, 0)).toEqual({ x: -40, y: -120, zoom: 1 });
    expect(startViewport(null, insets, 341)).toBeNull();
  });

  it('(4) 처음 화면을 정하는 호출마다 루트 폭을 넘긴다(루트 폭 341)', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(341);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = () => {
      const node = document.createElement('div');
      document.body.append(node);
      return node;
    };
    const cases: [string, () => Promise<void> | void][] = [
      ['home-demo', () => void HOME_DEMO.run(host(), 'en')],
      ['engine-demos', () => void ENGINE_DEMOS.create.run(host(), 'en')],
      ['ddl-demos', () => void DDL_DEMOS.create.run(host(), 'en')],
      [
        'markdown-demos',
        () => {
          MARKDOWN_DEMOS.render.run(MARKDOWN_DEMOS.parser.run(), host(), '', null, () => {});
          seen.options?.createEditor?.(host(), {});
        },
      ],
      ...(['controlled', 'uncontrolled'] as const).map((name): [string, () => Promise<void>] => [
        `react-demos ${name}`,
        async () => {
          const root = createRoot(host());
          await act(async () => {
            root.render(
              createElement(REACT_DEMOS[name].run, {
                initial: loadSampleSchema('en'),
                t: (key: string) => key,
              }),
            );
          });
          await act(async () => root.unmount());
        },
      ]),
      ['built-in-ui', () => void builtInUi.mount(host(), ctx)],
      ['ui-options', () => void uiOptions.mount(host(), ctx)],
    ];
    for (const [name, run] of cases) {
      log.length = 0;
      top = 0;
      await run();
      const v = last();
      expect(v.zoom, name).toBe(0.75);
      // 내용 왼쪽(BG.x 0)이 캔버스 왼쪽에서 24 CSS px: x = 0 − 24 / 0.75
      expect(v.x, name).toBe(-32);
    }
    vi.restoreAllMocks();
  });
});
