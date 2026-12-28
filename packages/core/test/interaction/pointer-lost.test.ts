// 놓음을 받지 못한 끌기(VS Code 웹뷰에서 pointerup 대신 lostpointercapture·pointercancel·창 초점 잃음이 온다).
// 마우스·펜은 흐름을 잃으면 마지막으로 본 점에서 놓은 것으로 끝낸다(보통 놓음과 같은 실행 취소 한 단계).
// 되돌리기는 Escape와 터치 pointercancel(스크롤 몸짓 등)만 한다.
import { describe, expect, it } from 'vitest';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import type { CanvasBoxObject, Viewport } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { selectionSchema } from '../support/selection-schema.js';

const NOTE: CanvasBoxObject = {
  id: 'n1',
  kind: 'note',
  x: 1000,
  y: 600,
  w: 160,
  h: 80,
  text: 'memo',
};

function setup() {
  const store = createStore({ ...selectionSchema(), canvasObjects: [NOTE] });
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport: Viewport = { x: -100, y: -100, zoom: 1 };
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
  store.subscribe(() => ui.pruneSelection());
  const p = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 월드 → 화면 */
  const s = (x: number, y: number) => ({ x: x - viewport.x, y: y - viewport.y });
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const header = (id: string) => {
    const r = rect(id);
    return s(r.x + r.w / 2, r.y + 10);
  };
  const note = () => store.getSchema().canvasObjects?.find((o) => o.id === 'n1') as CanvasBoxObject;
  /** 누르고 50·40 끈다(놓음 없음) */
  const press = (from: { x: number; y: number }, extra: Partial<PointerInput> = {}) => {
    ui.pointerDown(p(from.x, from.y, extra));
    ui.pointerMove(p(from.x + 25, from.y + 20, extra));
    ui.pointerMove(p(from.x + 50, from.y + 40, extra));
  };
  return { store, ui, p, s, rect, header, note, press };
}

describe('놓음을 잃은 끌기는 마지막 점에서 놓는다(마우스·펜)', () => {
  it('테이블: pointerLost면 옮긴 자리에 남고 실행 취소 한 번으로 돌아간다', () => {
    const t = setup();
    t.press(t.header('t1'));
    t.ui.pointerLost();
    expect(t.rect('t1')).toMatchObject({ x: 50, y: 40 });
    expect(t.ui.pointerBusy).toBe(false);
    expect(t.store.undo()).not.toBeNull();
    expect(t.rect('t1')).toMatchObject({ x: 0, y: 0 });
    expect(t.store.canUndo()).toBe(false);
  });

  it('캔버스 물건: pointerLost면 옮긴 자리에 남고 실행 취소 한 번으로 돌아간다', () => {
    const t = setup();
    t.press(t.s(1080, 640));
    t.ui.pointerLost();
    expect(t.note()).toMatchObject({ x: 1050, y: 640 });
    expect(t.store.undo()).not.toBeNull();
    expect(t.note()).toMatchObject({ x: 1000, y: 600 });
    expect(t.store.canUndo()).toBe(false);
  });

  it('마우스 pointercancel도 놓음이다(테이블·물건)', () => {
    const t = setup();
    const from = t.header('t1');
    t.press(from);
    t.ui.pointerCancel(t.p(from.x + 50, from.y + 40));
    expect(t.rect('t1')).toMatchObject({ x: 50, y: 40 });
    const at = t.s(1080, 640);
    t.press(at, { type: 'pen' });
    t.ui.pointerCancel(t.p(at.x + 50, at.y + 40, { type: 'pen' }));
    expect(t.note()).toMatchObject({ x: 1050, y: 640 });
  });

  it('끄는 중 새 누름이 오면 앞 끌기를 마지막 점에서 놓고 새 누름을 받는다', () => {
    const t = setup();
    t.press(t.header('t1'));
    t.ui.pointerDown(t.p(5, 5));
    t.ui.pointerUp(t.p(5, 5));
    expect(t.rect('t1')).toMatchObject({ x: 50, y: 40 });
  });

  it('문턱을 넘지 않은 누름은 흐름을 잃어도 아무것도 옮기지 않는다', () => {
    const t = setup();
    const from = t.header('t1');
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 1, from.y));
    t.ui.pointerLost();
    expect(t.rect('t1')).toMatchObject({ x: 0, y: 0 });
    expect(t.store.canUndo()).toBe(false);
  });

  it('터치 pointercancel은 아무것도 옮기지 않는다', () => {
    const t = setup();
    const from = t.header('t1');
    t.press(from, { type: 'touch' });
    t.ui.pointerCancel(t.p(from.x + 50, from.y + 40, { type: 'touch' }));
    expect(t.rect('t1')).toMatchObject({ x: 0, y: 0 });
    expect(t.store.canUndo()).toBe(false);
  });

  it('Escape는 그대로 되돌린다(테이블·물건)', () => {
    const t = setup();
    t.press(t.header('t1'));
    expect(t.ui.keyDown('Escape')).toBe(true);
    t.ui.pointerLost();
    expect(t.rect('t1')).toMatchObject({ x: 0, y: 0 });
    t.press(t.s(1080, 640));
    expect(t.ui.keyDown('Escape')).toBe(true);
    expect(t.note()).toMatchObject({ x: 1000, y: 600 });
    expect(t.store.canUndo()).toBe(false);
  });
});
