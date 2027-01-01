// @vitest-environment happy-dom
// SPEC-CANVAS-001 K30(2026-12-10 사용자 결정): 아래 막대 선 도구에 도형처럼 종류 고르기. 고르기는 28×28 아이콘 단추 여섯의 한 줄이고,
// 선 단추는 고른 종류의 아이콘·▾와 이름("선: 꺾인 화살표")을 보인다. 새 선은 고른 종류의 값(모양·화살촉·점선)을 받는다
import { afterEach, describe, expect, it } from 'vitest';
import { registerCanvasTools, type CanvasToolChannel } from '../../src/editor/ui-host.js';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import type { LineStyle } from '../../src/interaction/canvas-object.js';
import { createStore } from '../../src/model/store.js';
import type { CanvasLineObject, Viewport } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { LINE_PRESETS, type LinePreset } from '../../src/ui/edit-tools.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { selectionSchema } from '../support/selection-schema.js';
import { type Kit, mountKit, preferFloating, s0Schema } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const setup = () => {
  const k = mountKit();
  kits.push(k);
  // 엔진 통로 대역: 막대가 넘긴 선 종류 값을 모은다(happy-dom에는 WebGL 엔진이 없다)
  const styles: LineStyle[] = [];
  const channel: CanvasToolChannel = {
    run: () => false,
    selectTables: () => undefined,
    onConnectHandles: () => undefined,
    onConnectPreset: () => undefined,
    setShapeKind: () => undefined,
    setLineStyle: (s) => styles.push(s),
    setConnectPreset: () => undefined,
    setBarBottom: () => undefined,
    visibleBand: () => ({ top: 0, bottom: 900 }),
    onToolAgain: () => undefined,
    mac: false,
    actionKeys: () => [],
    canUndo: () => false,
    canRedo: () => false,
  };
  registerCanvasTools(k.host, channel);
  const bar = k.part('editTools');
  const line = bar.querySelector<HTMLButtonElement>('[data-erd-tool="line"]') as HTMLButtonElement;
  const menu = bar.querySelector<HTMLElement>('[data-erd-line-menu]') as HTMLElement;
  const items = [...menu.querySelectorAll<HTMLButtonElement>('button')];
  return { k, line, menu, items, styles };
};
const iconOf = (node: Element): string | null =>
  node.querySelector('svg[data-erd-icon]')?.getAttribute('data-erd-icon') ?? null;
const key = (target: Element, k: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

describe('선 종류 고르기 — 아이콘 단추 여섯의 한 줄', () => {
  it('종류 여섯이 차례대로 아이콘 단추이고 이름은 aria-label·title, 글자는 없다', () => {
    const { items, menu } = setup();
    expect(menu.getAttribute('aria-orientation')).toBe('horizontal');
    expect(menu.hasAttribute('data-erd-pop')).toBe(true);
    expect(items.map((b) => b.dataset.line)).toEqual([
      'plain',
      'arrow',
      'both',
      'dashed',
      'elbow',
      'curve',
    ]);
    expect(items.map(iconOf)).toEqual([
      'line-plain',
      'line-arrow',
      'line-both',
      'line-dashed',
      'line-elbow',
      'line-curve',
    ]);
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual([
      '선',
      '화살표',
      '양쪽 화살표',
      '점선 화살표',
      '꺾인 화살표',
      '곡선 화살표',
    ]);
    for (const b of items) {
      expect(b.title).toBe(b.getAttribute('aria-label'));
      expect(b.textContent).toBe('');
    }
  });

  it('한 줄 배치 규칙(가로 줄, 28×28 단추)이 공통 팝업 규칙보다 구체적이다', () => {
    const rule =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-line-menu\]\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('flex-direction:row');
    expect(rule).toContain('min-width:0');
    expect(rule).toContain('width:max-content');
    const button =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-line-menu\] button\{([^}]*)\}/)?.[1] ?? '';
    expect(button).toContain('width:28px');
    expect(button).toContain('height:28px');
    expect(UI_STYLE_TEXT).toContain('[data-erd-line-menu][hidden]{display:none}');
    expect(UI_STYLE_TEXT).toContain('[data-erd-part="editTools"] [data-erd-line-arrow]');
  });

  it('선 단추는 처음 "선: 화살표", 고르면 그 아이콘·이름·눌림 표시로 바뀌고 선 도구가 켜지며 엔진에 종류 값을 넘긴다', () => {
    const { k, line, menu, items, styles } = setup();
    expect(iconOf(line)).toBe('line-arrow');
    expect(line.getAttribute('aria-label')).toBe('선: 화살표');
    expect(line.title.startsWith('선: 화살표')).toBe(true);
    const arrow = line.querySelector<SVGElement>('[data-erd-line-arrow]');
    expect(arrow).not.toBeNull();
    arrow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menu.hidden).toBe(false);
    items[4]?.click();
    expect(menu.hidden).toBe(true);
    expect(iconOf(line)).toBe('line-elbow');
    expect(line.getAttribute('aria-label')).toBe('선: 꺾인 화살표');
    expect(line.title.startsWith('선: 꺾인 화살표')).toBe(true);
    expect(line.querySelector('[data-erd-line-arrow]')).not.toBeNull();
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'false',
      'false',
      'true',
      'false',
    ]);
    expect(document.activeElement).toBe(line);
    expect(styles.at(-1)).toEqual({ route: 'elbow' });
    expect(k.calls.filter((c) => c.name === 'setTool').at(-1)?.args).toEqual(['line']);
  });

  it('ArrowDown으로 열고 좌우로 돌며 Escape는 닫고 선 단추로 초점', () => {
    const { line, menu, items } = setup();
    line.focus();
    key(line, 'ArrowDown');
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(items[1]);
    key(items[1] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(items[2]);
    key(items[2] as HTMLElement, 'ArrowLeft');
    key(items[1] as HTMLElement, 'ArrowLeft');
    key(items[0] as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(items[5]);
    key(items[5] as HTMLElement, 'Escape');
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(line);
  });
});

describe('속성 패널 — 선 "모양" 칸', () => {
  it('화살촉 칸 바로 뒤에 직선·꺾은선·곡선 고르기, 직선은 값을 지우고 다른 것은 route를 쓴다', async () => {
    const k = mountKit({
      schema: {
        ...s0Schema(),
        canvasObjects: [
          { id: 'l1', kind: 'line', from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, route: 'curve' },
        ],
      },
    });
    kits.push(k);
    k.select(['l1']);
    await k.frame();
    const panel = k.part('inspector');
    const fields = [...panel.querySelectorAll<HTMLElement>('[data-erd-field]')].map(
      (f) => f.dataset.erdField,
    );
    expect(fields.indexOf('route')).toBe(fields.indexOf('arrow') + 1);
    // K33: 선택 상자 대신 아이콘 단추 줄(라디오 묶음)이다
    const radios = [
      ...panel.querySelectorAll<HTMLButtonElement>('[data-erd-field="route"] [role="radio"]'),
    ];
    expect(radios.map((b) => [b.dataset.value, b.getAttribute('aria-label')])).toEqual([
      ['straight', '직선'],
      ['elbow', '꺾은선'],
      ['curve', '곡선'],
    ]);
    expect(radios.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    const lastSet = () =>
      (
        k.calls.filter((c) => c.name === 'execute').at(-1)?.args[0] as {
          set?: Record<string, unknown>;
        }
      ).set;
    radios[1]?.click();
    expect(lastSet()).toEqual({ route: 'elbow' });
    radios[0]?.click();
    expect(lastSet()).toEqual({ route: undefined });
  });
});

describe('새 선은 고른 종류의 값을 받는다(엔진)', () => {
  const expected: Record<LinePreset, Partial<CanvasLineObject>> = {
    plain: { arrow: 'none' },
    arrow: {},
    both: { arrow: 'both' },
    dashed: { dashed: true },
    elbow: { route: 'elbow' },
    curve: { route: 'curve' },
  };
  for (const preset of Object.keys(expected) as LinePreset[]) {
    it(`${preset}`, () => {
      const store = createStore(selectionSchema());
      const data = createRenderData(store.getSchema());
      const index = createSpatialIndex(data);
      let viewport: Viewport = { x: -1000, y: -1000, zoom: 1 };
      syncStore(store, data, () => undefined);
      const ui = createInteraction(
        {
          store,
          data,
          index,
          getViewport: () => viewport,
          setViewport: (v) => {
            viewport = v;
          },
          invalidate: () => undefined,
          size: () => ({ width: 1600, height: 900 }),
        },
        { marqueeMode: 'intersect', snap: false },
      );
      const p = (x: number, y: number): PointerInput => ({
        id: 1,
        type: 'mouse',
        x,
        y,
        button: 0,
        shift: false,
      });
      ui.setLineStyle(LINE_PRESETS[preset]);
      expect(ui.setTool('line')).toBe(true);
      // 빈 자리(월드 −900, −900 → −700, −800)에 끌어 만든다
      ui.pointerDown(p(100, 100));
      ui.pointerMove(p(200, 150));
      ui.pointerMove(p(300, 200));
      ui.pointerUp(p(300, 200));
      const lines = (store.getSchema().canvasObjects ?? []).filter(
        (o): o is CanvasLineObject => o.kind === 'line',
      );
      expect(lines).toHaveLength(1);
      const { from, to, ...rest } = lines[0] as CanvasLineObject;
      Reflect.deleteProperty(rest, 'id');
      expect(from).toEqual({ x: -900, y: -900 });
      expect(to).toEqual({ x: -700, y: -800 });
      expect(rest).toEqual({ kind: 'line', ...expected[preset] });
    });
  }
});
