// @vitest-environment happy-dom
// SPEC-CANVAS-001 K31(2026-12-10 사용자 결정): 아래 막대 관계 잇기 도구에 도형·선처럼 종류 고르기. 고르기는 까마귀발 아이콘 단추 일곱의 한 줄이고,
// 관계 단추는 고른 종류의 아이콘·▾와 이름("관계 잇기: 1 : 0..N")을 보인다. 관계 잇기(도구·연결 드래그)는 고른 종류의 관계를 만든다
import { afterEach, describe, expect, it } from 'vitest';
import { registerCanvasTools, type CanvasToolChannel } from '../../src/editor/ui-host.js';
import { CONNECT_PRESETS, type ConnectPreset } from '../../src/interaction/connect.js';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import type { Viewport } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { ICON_DASHED_PATHS } from '../../src/ui/icons.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { connectSchema } from '../support/keyboard-schema.js';
import { type Kit, mountKit, preferFloating } from './kit.js';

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
  // 엔진 통로 대역: 막대가 넘긴 관계 종류를 모은다(happy-dom에는 WebGL 엔진이 없다)
  const presets: string[] = [];
  const channel: CanvasToolChannel = {
    run: () => false,
    selectTables: () => undefined,
    onConnectHandles: () => undefined,
    onConnectPreset: () => undefined,
    setShapeKind: () => undefined,
    setLineStyle: () => undefined,
    setConnectPreset: (p) => presets.push(p),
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
  const rel = bar.querySelector<HTMLButtonElement>(
    '[data-erd-tool="relationship"]',
  ) as HTMLButtonElement;
  const menu = bar.querySelector<HTMLElement>('[data-erd-relationship-menu]') as HTMLElement;
  const items = [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  return { k, rel, menu, items, presets };
};
const iconOf = (node: Element): string | null =>
  node.querySelector('svg[data-erd-icon]')?.getAttribute('data-erd-icon') ?? null;
const key = (target: Element, k: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

const ORDER = [
  'oneToMany',
  'oneToOneOrMany',
  'oneToOne',
  'oneToZeroOrOne',
  'identifying',
  'optionalToMany',
  'manyToMany',
];
const TITLES = [
  '1 : 0..N',
  '1 : 1..N',
  '1 : 1',
  '1 : 0..1',
  '식별 1 : 0..N',
  '0..1 : 0..N',
  '0..N : 0..N',
];
const SPOKEN = [
  '하나 대 0개 이상',
  '하나 대 1개 이상',
  '하나 대 하나',
  '하나 대 0개 또는 1개',
  '식별, 하나 대 0개 이상',
  '0개 또는 1개 대 0개 이상',
  '다대다, 0개 이상 대 0개 이상',
];

describe('관계 종류 고르기 — 까마귀발 아이콘 단추 일곱의 한 줄', () => {
  it('종류 일곱이 차례대로 아이콘 단추이고 눈에 보이는 이름은 title, 읽는 이름은 aria-label, 글자는 없다', () => {
    const { items, menu } = setup();
    expect(menu).not.toBeNull();
    expect(menu.getAttribute('aria-orientation')).toBe('horizontal');
    expect(menu.hasAttribute('data-erd-pop')).toBe(true);
    expect(items).toHaveLength(7);
    expect(items.map((b) => b.dataset.relationship)).toEqual(ORDER);
    expect(items.map(iconOf)).toEqual([
      'rel-one-many',
      'rel-one-one-many',
      'rel-one-one',
      'rel-one-zero-one',
      'rel-identifying',
      'rel-zero-one-many',
      'rel-many-many',
    ]);
    expect(items.map((b) => b.title)).toEqual(TITLES);
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual(SPOKEN);
    for (const b of items) expect(b.textContent).toBe('');
  });

  it('아이콘: 캔버스처럼 비식별은 점선 가운데 줄, 식별은 실선(점선 경로 없음)', () => {
    const { items } = setup();
    const dashedOf = (b: Element): string | null =>
      b.querySelector('path[stroke-dasharray]')?.getAttribute('stroke-dasharray') ?? null;
    expect(items.map((b) => dashedOf(b) !== null)).toEqual([
      true,
      true,
      true,
      true,
      false,
      true,
      true,
    ]);
    expect(ICON_DASHED_PATHS['rel-identifying' as keyof typeof ICON_DASHED_PATHS]).toBeUndefined();
  });

  it('관계 그림은 가로로 넓다(56×24 viewBox, 폭 42px). 다른 아이콘은 그대로다', () => {
    const { items, k } = setup();
    for (const b of items)
      expect(b.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 56 24');
    const note = k.part('editTools').querySelector('[data-erd-tool="note"] svg');
    expect(note?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(UI_STYLE_TEXT).toContain('[data-erd-icon^="rel-"]{width:42px}');
  });

  it('한 줄 배치 규칙(가로 줄, 58×28 단추 — 넓은 관계 그림)이 공통 팝업 규칙보다 구체적이다', () => {
    const rule =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-relationship-menu\]\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('flex-direction:row');
    expect(rule).toContain('width:max-content');
    const button =
      UI_STYLE_TEXT.match(
        /\[data-erd-pop\]\[data-erd-relationship-menu\] button\{([^}]*)\}/,
      )?.[1] ?? '';
    expect(button).toContain('width:58px');
    expect(button).toContain('height:28px');
    expect(UI_STYLE_TEXT).toContain('[data-erd-relationship-menu][hidden]{display:none}');
    expect(UI_STYLE_TEXT).toContain('[data-erd-part="editTools"] [data-erd-relationship-arrow]');
  });

  it('관계 단추는 처음 1 : 0..N, 고르면 그 아이콘·이름·눌림 표시로 바뀌고 관계 도구가 켜지며 엔진에 종류를 넘긴다', () => {
    const { k, rel, menu, items, presets } = setup();
    expect(iconOf(rel)).toBe('rel-one-many');
    expect(rel.getAttribute('aria-label')).toBe('관계 잇기: 하나 대 0개 이상');
    expect(rel.title.startsWith('관계 잇기: 1 : 0..N')).toBe(true);
    // 처음 값은 막대를 만들 때 넘긴다(대역 통로는 그 뒤에 달려 받지 못함). 엔진의 처음 값도 같은 oneToMany다
    expect(presets).toEqual([]);
    const arrow = rel.querySelector<SVGElement>('[data-erd-relationship-arrow]');
    expect(arrow).not.toBeNull();
    arrow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menu.hidden).toBe(false);
    items[4]?.click();
    expect(menu.hidden).toBe(true);
    expect(iconOf(rel)).toBe('rel-identifying');
    expect(rel.getAttribute('aria-label')).toBe('관계 잇기: 식별, 하나 대 0개 이상');
    expect(rel.title.startsWith('관계 잇기: 식별 1 : 0..N')).toBe(true);
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'false',
      'false',
      'true',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(rel);
    expect(presets.at(-1)).toBe('identifying');
    expect(k.calls.filter((c) => c.name === 'setTool').at(-1)?.args).toEqual(['relationship']);
  });

  it('ArrowDown으로 열고 좌우로 돌며 Escape는 닫고 관계 단추로 초점', () => {
    const { rel, menu, items } = setup();
    rel.focus();
    key(rel, 'ArrowDown');
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(items[0]);
    key(items[0] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(items[1]);
    key(items[1] as HTMLElement, 'ArrowLeft');
    key(items[0] as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(items[6]);
    key(items[6] as HTMLElement, 'Escape');
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(rel);
  });
});

describe('관계 도구는 고른 종류의 관계를 만든다(엔진)', () => {
  const engine = () => {
    const store = createStore(connectSchema());
    const data = createRenderData(store.getSchema());
    const index = createSpatialIndex(data);
    let viewport: Viewport = { x: -50, y: -50, zoom: 1 };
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
    /** 월드 (x, y)를 누르고 뗀다 */
    const click = (x: number, y: number): void => {
      ui.pointerDown(p(x + 50, y + 50));
      ui.pointerUp(p(x + 50, y + 50));
    };
    return { store, ui, click };
  };
  const added = (store: ReturnType<typeof createStore>) =>
    store.getSchema().relationships.find((r) => r.parentTableId === 'A' && r.childTableId === 'C');

  for (const preset of ORDER as ConnectPreset[]) {
    it(`${preset}: 부모 A, 자식 C를 차례로 고르면 그 종류의 관계`, () => {
      const { store, ui, click } = engine();
      ui.setConnectPreset(preset);
      expect(ui.setTool('relationship')).toBe(true);
      click(60, 10);
      click(60, 310);
      expect(added(store)).toMatchObject(CONNECT_PRESETS[preset]);
    });
  }

  it('모르는 이름은 무시하고 기본 종류(1 : 0..N)를 쓴다', () => {
    const { store, ui, click } = engine();
    ui.setConnectPreset('nope');
    ui.setTool('relationship');
    click(60, 10);
    click(60, 310);
    expect(added(store)).toMatchObject(CONNECT_PRESETS.oneToMany);
  });

  it('식별 종류로 같은 테이블을 두 번 고르면 자기 참조 거부(관계 없음)', () => {
    const { store, ui, click } = engine();
    const before = store.getSchema().relationships.length;
    ui.setConnectPreset('identifying');
    ui.setTool('relationship');
    click(60, 10);
    click(60, 10);
    expect(store.getSchema().relationships).toHaveLength(before);
  });
});
