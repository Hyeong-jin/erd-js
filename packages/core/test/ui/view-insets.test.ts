// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { fitBounds } from '../../src/render/view.js';
import { chooseCardInsets } from '../../src/ui/view-insets.js';
import { type BoxStub, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

// SPEC-UI-005 REQ-FIT-007~010: 루트 안 내장 툴바가 캔버스 위쪽을 덮는 높이를 setViewInsets({ top })로 알린다.
// kit 엔진은 WebGL2 미지원 경로이고 화면 함수는 kit 대역이라 다시 맞춤은 판정하지 않는다(엔진 쪽은 test/editor/view-insets.test.ts).
// happy-dom은 배치를 하지 않으므로 상자는 대역으로 정한다 — 배치 T: 캔버스 호스트 위 0·높이 700, 툴바 상자 위 8·높이 38 → 덮는 높이 46.

const layoutT = (): Map<string, BoxStub> =>
  new Map<string, BoxStub>([
    ['canvas', { top: 0, left: 0, width: 1000, height: 700 }],
    ['toolbar', { top: 8, left: 8, width: 668, height: 38 }],
    ['inspector', { top: 8, left: 692, width: 300, height: 436 }],
    ['zoomButtons', { top: 500, left: 950, width: 40, height: 40 }],
    ['minimap', { top: 552, left: 792, width: 200, height: 140 }],
  ]);

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

function mount(options: Parameters<typeof mountKit>[0] = {}): Kit {
  const k = mountKit({ boxes: layoutT(), ...options });
  kits.push(k);
  return k;
}

const insetCalls = (k: Kit) => k.calls.filter((c) => c.name === 'setViewInsets').map((c) => c.args);
// 툴바(위 여백) 시험용: 위 여백을 담은 호출만, 맞춤 여백 감시가 함께 실은 오른쪽·아래 값은 뺀다(K26 카드·속성 패널 여백은 아래 K26 시험이 본다)
const topCalls = (k: Kit) =>
  insetCalls(k)
    .filter(([a]) => 'top' in (a as object))
    .map(([a]) => {
      const rest = { ...(a as Record<string, number>) };
      Reflect.deleteProperty(rest, 'right');
      Reflect.deleteProperty(rest, 'bottom');
      return [rest];
    });
const viewCalls = (k: Kit) =>
  k.calls.filter((c) => c.name === 'setViewport' || c.name === 'fitAll');
const box = (boxes: Map<string, BoxStub>, key: string, patch: Partial<BoxStub>) =>
  boxes.set(key, { ...(boxes.get(key) as BoxStub), ...patch });

describe('AC-FIT-007 붙일 때 툴바 덮는 높이 알림', () => {
  // K26 (SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정): 예전에는 위 툴바만 피했다({ top: 46 }만, 다른 부품 상자는 무시).
  // 이제 보기 카드(미니맵 + 확대 단추, 왼 792·위 500 → 오른쪽 208 / 아래 200)와 보이는 속성 패널도 피한다. 숨은 속성 패널(선택 없음)은 없음
  it('(1) 기본 부품으로 붙이면 붙이는 함수가 돌아올 때 이미 { top: 46, right: 208 } 한 번(카드는 배율이 큰 오른쪽). 숨은 패널·메뉴 상자는 무시', () => {
    const boxes = layoutT();
    const k = mount({ boxes });
    expect(insetCalls(k)).toEqual([[{ top: 46, right: 208 }]]);
    box(boxes, 'inspector', { height: 600 });
    box(boxes, 'importExportMenu', { top: 0, left: 0, width: 900, height: 600 });
    // 카드가 캔버스 높이 전체를 덮으면 아래 여백 쪽은 남는 칸이 없어 고르지 않는다 — 오른쪽 208 그대로
    box(boxes, 'zoomButtons', { top: 10, height: 300 });
    box(boxes, 'minimap', { top: 0, height: 700 });
    k.resize();
    expect(insetCalls(k)).toEqual([[{ top: 46, right: 208 }]]);
    expect(k.editor.getViewInsets()).toEqual({ top: 46, right: 208, bottom: 0, left: 0 });
    expect(viewCalls(k)).toEqual([]);
  });

  it('(1b) SPEC-CANVAS-001: 아래 편집 도구 막대가 있으면 위·아래·오른쪽 여백을 붙이기 끝에 한 번으로 알린다(처음 다시 맞춤이 모두 피하게)', () => {
    const boxes = layoutT();
    boxes.set('editTools', { top: 640, left: 300, width: 400, height: 44 });
    const k = mount({ boxes });
    expect(insetCalls(k)).toEqual([[{ top: 46, bottom: 60, right: 208 }]]);
    expect(k.editor.getViewInsets()).toMatchObject({ top: 46, bottom: 60, right: 208 });
    // 붙인 뒤의 알림은 곧바로 엔진에 간다
    box(boxes, 'editTools', { top: 600, height: 44 });
    k.resize();
    expect(insetCalls(k)).toEqual([[{ top: 46, bottom: 60, right: 208 }], [{ bottom: 100 }]]);
  });

  it('(2) 툴바 상자가 캔버스 위로 벗어나면(위 −20, 높이 38) 아래 끝 18을 알린다', () => {
    const boxes = layoutT();
    box(boxes, 'toolbar', { top: -20, height: 38 });
    expect(topCalls(mount({ boxes }))).toEqual([[{ top: 18 }]]);
  });

  it('(3) 툴바 상자 넓이 0(숨김)이면 0을 알리고 엔진 여백은 0 그대로, 화면 상태 그대로', () => {
    const boxes = layoutT();
    box(boxes, 'toolbar', { width: 0, height: 0 });
    const k = mount({ boxes });
    expect(topCalls(k)).toEqual([[{ top: 0 }]]);
    expect(k.editor.getViewInsets().top).toBe(0);
    expect(k.editor.getViewport()).toEqual({ x: -200, y: -250, zoom: 1 });
    expect(viewCalls(k)).toEqual([]);
  });

  it('(4) 툴바 상자가 캔버스와 가로로 겹치지 않으면 0을 알린다', () => {
    const boxes = layoutT();
    box(boxes, 'toolbar', { left: 1100 });
    const k = mount({ boxes });
    expect(topCalls(k)).toEqual([[{ top: 0 }]]);
    expect(k.editor.getViewInsets().top).toBe(0);
  });
});

describe('AC-FIT-008 크기·보임이 바뀔 때 다시 알림', () => {
  it('(1) 툴바 높이 76이면 { top: 84 }, (2) 같은 값이면 엔진 공개 함수를 하나도 부르지 않는다', () => {
    const boxes = layoutT();
    const k = mount({ boxes });
    box(boxes, 'toolbar', { height: 76 });
    k.resize();
    expect(topCalls(k)).toEqual([[{ top: 46 }], [{ top: 84 }]]);
    const before = k.calls.length;
    k.resize();
    expect(k.calls.length).toBe(before);
    expect(topCalls(k)).toHaveLength(2);
    expect(viewCalls(k)).toEqual([]);
  });

  it('(3) 캔버스 높이 30이면 캔버스 높이로 자른 { top: 30 }', () => {
    const boxes = layoutT();
    const k = mount({ boxes });
    box(boxes, 'canvas', { height: 30 });
    k.resize();
    expect(topCalls(k).at(-1)).toEqual([{ top: 30 }]);
    expect(viewCalls(k)).toEqual([]);
  });

  it('(4) 숨김 속성으로 툴바가 사라지면 { top: 0 }, 다시 보이면 { top: 46 }', () => {
    const boxes = layoutT();
    const k = mount({ boxes });
    k.root.setAttribute('data-erd-ui-hide', 'toolbar');
    box(boxes, 'toolbar', { width: 0, height: 0 });
    k.resize();
    expect(topCalls(k).at(-1)).toEqual([{ top: 0 }]);
    k.root.removeAttribute('data-erd-ui-hide');
    box(boxes, 'toolbar', { width: 668, height: 38 });
    k.resize();
    expect(topCalls(k)).toEqual([[{ top: 46 }], [{ top: 0 }], [{ top: 46 }]]);
    expect(viewCalls(k)).toEqual([]);
  });
});

describe('AC-FIT-009 알리지 않는 경우', () => {
  it('(1) 바깥 툴바(toolbarContainer)면 붙일 때·크기 변화·뗄 때 모두 setViewInsets를 부르지 않는다', () => {
    const k = mount({
      prepare: () => {
        const bar = document.createElement('div');
        document.body.appendChild(bar);
        return { toolbarContainer: bar };
      },
    });
    const before = k.editor.getViewInsets();
    k.resize();
    expect(topCalls(k)).toEqual([]);
    k.ui.destroy();
    expect(topCalls(k)).toEqual([]);
    // K26: 오른쪽(카드 몫)은 맞춤 여백 감시가 붙이기 전 값으로 되돌린다. 위쪽은 바깥 툴바라 건드리지 않는다
    expect(k.editor.getViewInsets().top).toBe(before.top);
  });

  it('(2) toolbar: false면 부르지 않는다', () => {
    const k = mount({ ui: { toolbar: false } });
    k.resize();
    k.ui.destroy();
    expect(topCalls(k)).toEqual([]);
  });

  it('(3) 호스트 툴바 부품이면 부르지 않는다', () => {
    const k = mount({
      ui: {
        toolbar: (slot) => {
          const bar = slot.appendChild(document.createElement('div'));
          return () => bar.remove();
        },
      },
    });
    k.resize();
    k.ui.destroy();
    expect(topCalls(k)).toEqual([]);
  });
});

describe('AC-FIT-010 뗄 때 되돌림', () => {
  const beforeMount = (editor: Kit['editor']) => editor.setViewInsets({ top: 10, left: 5 });

  it('(1) 뗄 때 붙이기 전 위쪽 값 { top: 10 } 한 번, 다른 방향은 그대로, (2) 두 번째 떼기는 아무것도 하지 않는다', () => {
    const k = mount({ beforeMount });
    // 붙이기 전 호출(kit 고리) 뒤에 알림 { top: 46 }
    expect(topCalls(k)).toEqual([[{ top: 10, left: 5 }], [{ top: 46 }]]);
    const view = k.editor.getViewport();
    k.ui.destroy();
    expect(topCalls(k)).toEqual([[{ top: 10, left: 5 }], [{ top: 46 }], [{ top: 10 }]]);
    expect(k.editor.getViewInsets()).toEqual({ top: 10, right: 0, bottom: 0, left: 5 });
    expect(k.editor.getViewport()).toEqual(view);
    expect(viewCalls(k)).toEqual([]);
    k.ui.destroy();
    expect(topCalls(k)).toHaveLength(3);
  });

  it('(3) 엔진을 먼저 해제하고 UI를 떼도 예외가 없다', () => {
    const k = mount({ beforeMount });
    k.editor.release();
    expect(() => k.ui.destroy()).not.toThrow();
  });
});

describe('K26 (SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정) 화면 맞춤이 보기 카드·보이는 속성 패널을 피한다', () => {
  const panelOf = (k: Kit) =>
    k.root.querySelector<HTMLElement>('[data-erd-part="inspector"]') as HTMLElement;

  it('보이는 속성 패널은 오른쪽 여백(왼 692 → 308), 다시 숨으면 카드 몫(208)으로 돌아간다', () => {
    const k = mount();
    expect(insetCalls(k)).toEqual([[{ top: 46, right: 208 }]]);
    panelOf(k).hidden = false;
    k.resize();
    expect(insetCalls(k).at(-1)).toEqual([{ right: 308 }]);
    panelOf(k).hidden = true;
    k.resize();
    expect(insetCalls(k).at(-1)).toEqual([{ right: 208 }]);
  });

  it('접힌 카드는 없음으로 친다(오른쪽 0), 펴면 다시 208', () => {
    const k = mount();
    const card = k.root.querySelector<HTMLElement>('[data-erd-view-card]') as HTMLElement;
    card.setAttribute('data-erd-folded', '');
    k.resize();
    expect(insetCalls(k).at(-1)).toEqual([{ right: 0 }]);
    card.removeAttribute('data-erd-folded');
    k.resize();
    expect(insetCalls(k).at(-1)).toEqual([{ right: 208 }]);
  });

  it('뗄 때 붙이기 전 오른쪽 값으로 되돌린다', () => {
    const k = mount();
    k.ui.destroy();
    expect(k.editor.getViewInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('모서리 규칙: 카드는 오른쪽·아래 가운데 맞춘 배율이 큰 쪽 — 가로로 긴 내용은 아래, 세로로 긴 내용은 오른쪽', () => {
    const canvas = { width: 1000, height: 700 };
    const card = { left: 792, top: 500, right: 992, bottom: 692 };
    const base = { top: 46, right: 0, bottom: 0, left: 0 };
    expect(chooseCardInsets(base, card, canvas, { x: 0, y: 0, w: 3000, h: 300 })).toEqual({
      ...base,
      bottom: 200,
    });
    expect(chooseCardInsets(base, card, canvas, { x: 0, y: 0, w: 300, h: 3000 })).toEqual({
      ...base,
      right: 208,
    });
    // 왼쪽에 붙은 카드는 왼쪽 여백 쪽과 견준다
    expect(
      chooseCardInsets(base, { left: 8, top: 500, right: 208, bottom: 692 }, canvas, {
        x: 0,
        y: 0,
        w: 300,
        h: 3000,
      }),
    ).toEqual({
      ...base,
      left: 208,
    });
    // 이미 더 큰 오른쪽 여백(보이는 속성 패널)이 있으면 그 값을 줄이지 않는다
    expect(chooseCardInsets({ ...base, right: 308 }, card, canvas, null)).toEqual({
      ...base,
      right: 308,
    });
  });

  it('canvas-demo.erd(내용 x 30~950, y 20~640): 맞춘 뒤 맨 오른쪽 원통(820,500 130×140)이 미니맵 카드와 겹치지 않는다', () => {
    const bounds = { x: 30, y: 20, w: 920, h: 620 };
    const cylinder = { x: 820, y: 500, w: 130, h: 140 };
    // VS Code 편집기 크기 몇 가지. 카드 200×172는 오른쪽 8·아래 8 + 탭 띠 32, 아래 막대 여백 84, 위 툴바 46
    for (const [W, H] of [
      [1200, 800],
      [900, 700],
      [1600, 900],
      [800, 1000],
    ] as const) {
      const card = { left: W - 208, top: H - 40 - 172, right: W - 8, bottom: H - 40 };
      const insets = chooseCardInsets(
        { top: 46, right: 0, bottom: 84, left: 0 },
        card,
        { width: W, height: H },
        bounds,
      );
      const v = fitBounds(bounds, W, H, insets);
      const left = (cylinder.x - v.x) * v.zoom;
      const top = (cylinder.y - v.y) * v.zoom;
      const right = left + cylinder.w * v.zoom;
      const bottom = top + cylinder.h * v.zoom;
      const overlaps =
        right > card.left && left < card.right && bottom > card.top && top < card.bottom;
      expect(overlaps, `${W}×${H} ${JSON.stringify(insets)}`).toBe(false);
    }
  });
});
