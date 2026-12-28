import { describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type { Schema, Viewport } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { fitBounds } from '../../src/render/view.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { NO_INSETS, expectFit, type Insets4, type WorldBox } from '../support/fit-judge.js';

// SPEC-UI-005 REQ-FIT-001~006: 공개 내용 범위(getContentBounds), 보기 여백(setViewInsets·getViewInsets),
// 여백을 피하는 화면 맞춤, 처음 맞춤 뒤 화면이 그대로일 때의 한 번 다시 맞춤, WebGL2 미지원 에디터.
// 캔버스 C = 1000×700 CSS px, 스키마 G(acceptance.md 공통 조건).

const W = 1000;
const H = 700;

const column = (tableId: string) => ({
  id: `${tableId}.id`,
  physicalName: 'id',
  dataType: 'BIGINT',
  nullable: false,
  primaryKey: true,
});

/** 스키마 G: 테이블 a(0,0), b(320,0), c(0,240), 그룹 g(소속 b, c), 주제 영역 onlyA(소속 a) */
const schemaG = (): Schema => ({
  version: 1,
  tables: [
    { id: 'a', physicalName: 'a', position: { x: 0, y: 0 }, columns: [column('a')] },
    {
      id: 'b',
      physicalName: 'b',
      position: { x: 320, y: 0 },
      groupId: 'g',
      columns: [column('b')],
    },
    {
      id: 'c',
      physicalName: 'c',
      position: { x: 0, y: 240 },
      groupId: 'g',
      columns: [column('c')],
    },
  ],
  relationships: [],
  groups: [{ id: 'g', name: '주문 처리' }],
  subjectAreas: [{ id: 'onlyA', name: 'A만', tableIds: ['a'] }],
});

const emptySchema = (): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
});

/** 애니메이션 호스트: matchMedia가 늘 matches: false(reduced motion 아님) */
const animated = { matchMedia: () => ({ matches: false }) };

function mount(
  schema: Schema = schemaG(),
  hostOptions: Parameters<typeof createFakeDomHost>[0] = {},
) {
  const host = createFakeDomHost(hostOptions);
  const box = host.containerEvents as unknown as { clientWidth: number; clientHeight: number };
  box.clientWidth = W;
  box.clientHeight = H;
  const editor = createErd(host.container, { schema, fonts: { webFonts: [] } });
  const changes: Viewport[] = [];
  editor.on('viewportchange', (v) => changes.push(v));
  return { host, editor, changes };
}

/** getElementRect(화면) → 월드 상자 */
function worldBox(editor: ErdEditor, id: string): WorldBox {
  const r = editor.getElementRect(id);
  if (!r) throw new Error(`no rect for ${id}`);
  const vp = editor.getViewport();
  return {
    x: vp.x + r.x / vp.zoom,
    y: vp.y + r.y / vp.zoom,
    w: r.width / vp.zoom,
    h: r.height / vp.zoom,
  };
}

function contentBox(editor: ErdEditor): WorldBox {
  const b = editor.getContentBounds();
  if (!b) throw new Error('no content bounds');
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

const near = (a: number, b: number, tol = 0.5) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
const sameViewport = (a: Viewport, b: Viewport, tol = 1e-9) => {
  near(a.x, b.x, tol);
  near(a.y, b.y, tol);
  near(a.zoom, b.zoom, tol);
};
const top46: Insets4 = { ...NO_INSETS, top: 46 };

describe('AC-FIT-001 그룹을 넣은 내용 범위', () => {
  it('(1) 키는 x·y·width·height, 위 끝은 그룹 제목 띠, 테이블과 그룹 상자를 모두 담는다', () => {
    const { editor } = mount();
    const bounds = editor.getContentBounds();
    expect(bounds).not.toBeNull();
    expect(Object.keys(bounds as object).sort()).toEqual(['height', 'width', 'x', 'y']);
    const [a, b, c] = ['a', 'b', 'c'].map((id) => worldBox(editor, id)) as [
      WorldBox,
      WorldBox,
      WorldBox,
    ];
    const box = contentBox(editor);
    const groupLeft = Math.min(b.x, c.x) - 16;
    const groupTop = Math.min(b.y, c.y) - 48;
    const groupRight = Math.max(b.x + b.w, c.x + c.w) + 16;
    const groupBottom = Math.max(b.y + b.h, c.y + c.h) + 16;
    near(box.y, groupTop);
    near(box.x, Math.min(a.x, groupLeft));
    near(box.x + box.w, Math.max(a.x + a.w, b.x + b.w, c.x + c.w, groupRight));
    near(box.y + box.h, Math.max(a.y + a.h, b.y + b.h, c.y + c.h, groupBottom));
    for (const t of [a, b, c]) {
      expect(t.x).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(t.y).toBeGreaterThanOrEqual(box.y - 0.5);
      expect(t.x + t.w).toBeLessThanOrEqual(box.x + box.w + 0.5);
      expect(t.y + t.h).toBeLessThanOrEqual(box.y + box.h + 0.5);
    }
    editor.release();
  });

  it('(2) 돌려받은 객체를 고쳐도 다음 값은 그대로다(사본)', () => {
    const { editor } = mount();
    const first = editor.getContentBounds() as { x: number; y: number };
    const copy = { ...first };
    first.x = 9999;
    first.y = 9999;
    expect(editor.getContentBounds()).toEqual(copy);
    editor.release();
  });

  it('(3) 주제 영역 onlyA면 a의 월드 상자와 같다(숨은 그룹 상자를 넣지 않음)', () => {
    const { editor } = mount();
    expect(editor.setView({ subjectAreaId: 'onlyA' }).ok).toBe(true);
    const a = worldBox(editor, 'a');
    const box = contentBox(editor);
    near(box.x, a.x);
    near(box.y, a.y);
    near(box.w, a.w);
    near(box.h, a.h);
    editor.release();
  });

  it('(4) 테이블이 없으면 null, (5) 해제 뒤 null', () => {
    const empty = mount(emptySchema());
    expect(empty.editor.getContentBounds()).toBeNull();
    empty.editor.release();
    const { editor } = mount();
    editor.release();
    expect(editor.getContentBounds()).toBeNull();
  });
});

describe('AC-FIT-002 여백 쓰기·읽기 규칙', () => {
  it('(1)~(7) 합치기, 값 정리, 모르는 키 무시, 객체 아님 무시, 사본, 해제 뒤 무시. 화면은 움직이지 않는다', () => {
    const { editor, changes } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    changes.length = 0;
    const set = editor.setViewInsets as (insets: unknown) => void;
    // (1)
    expect(editor.getViewInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    // (2)
    editor.setViewInsets({ top: 46 });
    editor.setViewInsets({ left: 10 });
    expect(editor.getViewInsets()).toEqual({ top: 46, right: 0, bottom: 0, left: 10 });
    // (3)
    set({ top: -5, right: Number.NaN, bottom: Infinity, left: '7' });
    expect(editor.getViewInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    // (4)
    set({ top: 12, extra: 3 });
    const four = editor.getViewInsets();
    expect(four).toEqual({ top: 12, right: 0, bottom: 0, left: 0 });
    expect('extra' in four).toBe(false);
    // (5)
    set(null);
    set(5);
    expect(editor.getViewInsets()).toEqual({ top: 12, right: 0, bottom: 0, left: 0 });
    // (6)
    const copy = editor.getViewInsets() as { top: number };
    copy.top = 500;
    expect(editor.getViewInsets()).toEqual({ top: 12, right: 0, bottom: 0, left: 0 });
    expect(editor.getViewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(changes).toEqual([]);
    // (7)
    editor.release();
    expect(() => editor.setViewInsets({ top: 99 })).not.toThrow();
    expect(editor.getViewInsets()).toEqual({ top: 12, right: 0, bottom: 0, left: 0 });
  });
});

describe('AC-FIT-003 화면 맞춤이 여백을 피함 (에디터)', () => {
  it('(4) setViewInsets({ top: 46 }) 뒤 fitAll은 내용 범위를 남은 칸 안에 맞춘다', () => {
    const { editor } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    editor.setViewInsets({ top: 46 });
    editor.fitAll();
    expectFit(contentBox(editor), editor.getViewport(), W, H, top46);
    editor.release();
  });

  it('(5) a를 선택하고 setViewInsets({ top: 46 }) 뒤 fitSelection은 a를 남은 칸 안에 맞춘다', () => {
    const { editor } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    // 검색 이동(focusElement)이 a를 선택한다. 화면은 이미 움직였으므로 다시 맞춤과 무관하다
    expect(editor.focusElement('a')).toBe(true);
    expect(editor.getSelection()).toEqual(['a']);
    const a = worldBox(editor, 'a');
    editor.setViewInsets({ top: 46 });
    editor.fitSelection();
    expectFit(a, editor.getViewport(), W, H, top46);
    editor.release();
  });

  it('(6) 선택 없이 fitSelection은 화면을 바꾸지 않는다', () => {
    const { editor } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    editor.setViewInsets({ top: 46 });
    editor.fitSelection();
    expect(editor.getViewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    editor.release();
  });

  it('(7) 여백이 화면을 다 덮으면(위 690) 여백 없이 fitAll한 값과 같다', () => {
    const plain = mount();
    plain.editor.setViewport({ x: 0, y: 0, zoom: 1 });
    plain.editor.fitAll();
    const expected = plain.editor.getViewport();
    plain.editor.release();
    const { editor } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    editor.setViewInsets({ top: 690 });
    editor.fitAll();
    sameViewport(editor.getViewport(), expected);
    editor.release();
  });
});

describe('AC-FIT-004 처음 한 번 다시 맞춤', () => {
  it('(1) 애니메이션 호스트에서도 다시 맞춤은 즉시이고 viewportchange 1건, (2) 같은 호스트의 fitAll은 애니메이션', () => {
    const { editor, changes } = mount(schemaG(), animated);
    const v0 = editor.getViewport();
    editor.setViewInsets({ top: 46 });
    const refit = editor.getViewport();
    expect(refit).not.toEqual(v0);
    expectFit(contentBox(editor), refit, W, H, top46);
    expect(changes).toHaveLength(1);
    // (2) 대조군: 화면 맞춤은 다음 프레임부터 바뀐다
    editor.setViewport(v0);
    editor.fitAll();
    expect(editor.getViewport()).toEqual(v0);
    expect(editor.getViewport()).not.toEqual(refit);
    editor.release();
  });

  it('(3) 다시 맞춘 뒤 곧바로 fitAll해도 화면이 같다', () => {
    const { editor } = mount();
    editor.setViewInsets({ top: 46 });
    const refit = editor.getViewport();
    editor.fitAll();
    sameViewport(editor.getViewport(), refit);
    editor.release();
  });

  it('(4) 값이 그대로인 첫 호출은 한 번을 쓰지 않는다', () => {
    const { editor, changes } = mount();
    const v0 = editor.getViewport();
    editor.setViewInsets({ top: 0 });
    expect(editor.getViewport()).toEqual(v0);
    expect(changes).toEqual([]);
    editor.setViewInsets({ top: 46 });
    expect(editor.getViewport()).not.toEqual(v0);
    expectFit(contentBox(editor), editor.getViewport(), W, H, top46);
    expect(changes).toHaveLength(1);
    editor.release();
  });

  it('(5) 컨테이너 크기 변화는 움직임이 아니다: 그 뒤 첫 여백에 다시 맞춘다', () => {
    const { host, editor } = mount();
    host.resize(1200, 700);
    editor.setViewInsets({ top: 46 });
    expectFit(contentBox(editor), editor.getViewport(), 1200, 700, top46);
    editor.release();
  });

  it('(6) 빈 다이어그램: 목표가 처음 화면이라 화면·알림 그대로, 한 번은 쓴다', () => {
    const { editor, changes } = mount(emptySchema());
    const v0 = editor.getViewport();
    editor.setViewInsets({ top: 46 });
    expect(editor.getViewport()).toEqual(v0);
    expect(changes).toEqual([]);
    expect(editor.load({ format: 'json', text: JSON.stringify(schemaG()) }).ok).toBe(true);
    const before = editor.getViewport();
    editor.setViewInsets({ top: 80 });
    expect(editor.getViewport()).toEqual(before);
    editor.release();
  });
});

describe('AC-FIT-005 움직였거나 한 번을 썼으면 다시 맞추지 않음', () => {
  const cases: [string, (m: ReturnType<typeof mount>) => void][] = [
    ['(1) setViewport', ({ editor }) => editor.setViewport({ x: 5, y: 5, zoom: 1 })],
    ['(2) zoomBy', ({ editor }) => editor.zoomBy(1.25)],
    ['(3) fitAll', ({ editor }) => editor.fitAll()],
    [
      '(4) fitSelection(선택 있음)',
      ({ host, editor }) => {
        // focusElement는 그 자체로 움직임이라 쓰지 않고, 캔버스 누름으로 a를 고른다(누름만으로는 화면이 그대로)
        const before = editor.getViewport();
        selectByClick(host, editor, 'a');
        expect(editor.getSelection()).toEqual(['a']);
        expect(editor.getViewport()).toEqual(before);
        editor.fitSelection();
        expect(editor.getViewport()).not.toEqual(before);
      },
    ],
    ['(5) focusElement', ({ editor }) => expect(editor.focusElement('b')).toBe(true)],
    [
      '(6) 휠(배율 바뀜)',
      ({ host, editor }) => {
        const before = editor.getViewport();
        host.canvas().send('wheel', {
          clientX: 300,
          clientY: 300,
          deltaY: -100,
          deltaMode: 0,
          ctrlKey: true,
        });
        expect(editor.getViewport().zoom).not.toBe(before.zoom);
      },
    ],
    [
      '(9) 화면 밖 요소로 setFocus(화면 안 옮김)',
      ({ host, editor }) => {
        // 크기 변화는 움직임이 아니다. 줄여서(화면 중심 유지) c를 화면 밖에 둔다
        host.resize(300, 200);
        const before = editor.getViewport();
        editor.setFocus('c');
        expect(editor.getViewport()).not.toEqual(before);
      },
    ],
  ];
  for (const [name, prepare] of cases) {
    it(`${name} 뒤 setViewInsets는 화면을 옮기지 않고, 다음 fitAll이 그 여백을 쓴다`, () => {
      const m = mount();
      prepare(m);
      const before = m.editor.getViewport();
      const count = m.changes.length;
      m.editor.setViewInsets({ top: 46 });
      expect(m.editor.getViewport()).toEqual(before);
      expect(m.changes).toHaveLength(count);
      m.editor.fitAll();
      const size = name.startsWith('(9)') ? { w: 300, h: 200 } : { w: W, h: H };
      expectFit(contentBox(m.editor), m.editor.getViewport(), size.w, size.h, top46);
      m.editor.release();
    });
  }

  it('(7) 다시 맞춘 뒤 두 번째 여백 변경은 화면을 옮기지 않는다', () => {
    const { editor } = mount();
    editor.setViewInsets({ top: 46 });
    const before = editor.getViewport();
    editor.setViewInsets({ top: 80 });
    expect(editor.getViewport()).toEqual(before);
    expect(editor.getViewInsets().top).toBe(80);
    editor.release();
  });

  it('(8) 선택 없는 fitSelection은 움직임이 아니다: 그 뒤 다시 맞춤이 일어난다', () => {
    const { editor, changes } = mount();
    const v0 = editor.getViewport();
    editor.fitSelection();
    editor.setViewInsets({ top: 46 });
    expect(editor.getViewport()).not.toEqual(v0);
    expectFit(contentBox(editor), editor.getViewport(), W, H, top46);
    expect(changes).toHaveLength(1);
    editor.release();
  });
});

describe('AC-FIT-006 WebGL2 미지원 에디터', () => {
  it('(1) 내용 범위 null, (2) 여백 규칙 같음·자동 다시 맞춤 없음, (3) fitAll은 저장된 여백을 쓴다', () => {
    const { editor } = mount(schemaG(), { webgl2: false });
    const v0 = editor.getViewport();
    // 그 에디터의 렌더링 데이터 범위(지금 fitAll이 쓰는 것). 처음 맞춤이 같은 범위인지 먼저 확인한다
    const bounds = createRenderData(schemaG()).bounds();
    sameViewport(v0, fitBounds(bounds, W, H));
    // (1)
    expect(editor.getContentBounds()).toBeNull();
    // (2)
    editor.setViewInsets({ top: 46, right: -1 });
    expect(editor.getViewInsets()).toEqual({ top: 46, right: 0, bottom: 0, left: 0 });
    expect(editor.getViewport()).toEqual(v0);
    // (3)
    editor.fitAll();
    sameViewport(editor.getViewport(), fitBounds(bounds, W, H, top46));
    expect(editor.getViewport()).not.toEqual(v0);
    editor.release();
  });
});

/** 캔버스 누름으로 테이블 하나를 고른다(가짜 캔버스 왼쪽 위 = (10, 20)) */
function selectByClick(
  host: ReturnType<typeof createFakeDomHost>,
  editor: ErdEditor,
  id: string,
): void {
  const r = editor.getElementRect(id);
  if (!r) throw new Error(`no rect for ${id}`);
  const p = { clientX: 10 + r.x + r.width / 2, clientY: 20 + r.y + 6 };
  const send = (type: string) =>
    host
      .canvas()
      .send(type, { pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, ...p });
  send('pointerdown');
  send('pointerup');
}
