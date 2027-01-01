import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { ErdEditor } from '../../src/editor/types.js';
import type { Column, Schema } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

// SPEC-UI-003 M5 AC-TED-005 (24) 순서 끌기 자동 이동(design.md §16.3, SPEC-ENGINE-001 개정 E12, Q5 B).
// 연결 드래그 자동 이동 시험(test/relationships/connect-preview.test.ts:104-119)처럼 시각을 넣어 autoPan(now)을 부른다.
// 가짜 DOM 호스트: 캔버스 640×400, 왼쪽 위 = 클라이언트 (10, 20). T3은 컬럼 30개라 캔버스보다 길다.

const H = 400;
const columns = (): Column[] =>
  Array.from({ length: 30 }, (_, k) => ({
    id: `t3.c${k}`,
    physicalName: `c${k}`,
    dataType: 'INT',
    nullable: false,
    primaryKey: k === 0,
  }));
const schema = (): Schema => ({
  version: 1,
  tables: [{ id: 't3', physicalName: 't3', position: { x: 0, y: 0 }, columns: columns() }],
  relationships: [],
  groups: [],
  subjectAreas: [],
});

function mount(viewportY = -20) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: schema(),
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  editor.setViewport({ x: -40, y: viewportY, zoom: 1 });
  host.flush();
  const canvas = host.canvas();
  const send = (type: string, x: number, y: number) =>
    canvas.send(type, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      shiftKey: false,
      clientX: 10 + x,
      clientY: 20 + y,
    });
  return { host, editor, ui: (internals as EditorInternals).interaction, send };
}
type M = ReturnType<typeof mount>;

/** 첫 키 아닌 컬럼(c1)의 순서 끌기를 시작한다: 손잡이(startColumnReorder) 또는 캔버스 안 순서 구역(행 왼쪽 끝 + 16px) */
function startReorder(m: M, how: 'handle' | 'zone'): void {
  const r = m.editor.getElementRect('t3.c1');
  if (!r) throw new Error('no row');
  if (how === 'handle') {
    const ok = m.editor.startColumnReorder('t3.c1', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      shiftKey: false,
      clientX: 10 + r.x - 20,
      clientY: 20 + r.y + r.height / 2,
    } as unknown as PointerEvent);
    expect(ok).toBe(true);
  } else {
    m.send('pointerdown', r.x + 16, r.y + r.height / 2);
  }
  expect(m.ui.state.mode).toBe('reordering');
}
/** 시각 t부터 16ms 간격으로 n번 autoPan을 부르고 매 프레임의 화면 y를 돌려준다 */
function run(m: M, from: number, n: number): { ys: number[]; t: number; last: boolean } {
  let t = from;
  let last = false;
  const ys: number[] = [];
  for (let k = 0; k < n; k++) {
    last = m.ui.autoPan(t);
    ys.push(m.editor.getViewport().y);
    t += 16;
  }
  return { ys, t, last };
}
/** k번째 프레임의 화면 y(없으면 NaN — 시험이 실패한다) */
const yAt = (ys: readonly number[], k: number): number => ys[k] ?? Number.NaN;
const bottomOf = (editor: ErdEditor): number => {
  const r = editor.getElementRect('t3');
  return r ? r.y + r.height : NaN;
};
const order = (editor: ErdEditor): string[] =>
  (JSON.parse(editor.serialize('json')) as Schema).tables[0]?.columns.map((c) => c.id) ?? [];

describe('AC-TED-005 (24) 순서 끌기 자동 이동', () => {
  for (const how of ['handle', 'zone'] as const) {
    it(`(${how === 'handle' ? '가' : '나'}) ${how === 'handle' ? 'startColumnReorder' : '캔버스 안 순서 구역'}로 시작해 아래 끝 띠에 두면 y가 프레임마다 늘고(0.6 px/ms) x는 그대로, T3 아래 끝이 보이면 멈춘다`, () => {
      const m = mount();
      startReorder(m, how);
      const v0 = m.editor.getViewport();
      m.send('pointermove', 100, H - 10);
      const first = run(m, 1000, 4);
      // 첫 프레임은 시계만 맞추고(경과 0) 그 뒤 프레임마다 0.6 × 16 = 9.6
      expect(yAt(first.ys, 0)).toBe(v0.y);
      expect(yAt(first.ys, 1) - yAt(first.ys, 0)).toBeCloseTo(9.6, 6);
      expect(yAt(first.ys, 3) - yAt(first.ys, 2)).toBeCloseTo(9.6, 6);
      expect(m.editor.getViewport().x).toBe(v0.x);
      // 아래 끝이 캔버스 안에 들어올 때까지 돌리면 멈춘다
      const rest = run(m, first.t, 200);
      expect(bottomOf(m.editor)).toBeLessThanOrEqual(H);
      expect(rest.last).toBe(false);
      const stopped = m.editor.getViewport().y;
      run(m, rest.t, 5);
      expect(m.editor.getViewport().y).toBe(stopped);
      // 멈추기 바로 전 프레임에는 아래 끝이 아직 밖이었다(넘치게 옮기지 않음: 한 단계 9.6 안)
      expect(bottomOf(m.editor)).toBeGreaterThan(H - 9.6 - 1);
    });
  }

  it('(다) 놓으면 moveColumn 하나로, 놓은 순간 포인터의 월드 위치가 가리키는 줄로 옮긴다(처음 화면에 없던 아래쪽 줄)', () => {
    const m = mount();
    startReorder(m, 'handle');
    m.send('pointermove', 100, H - 10);
    // 옮기기 전 포인터 아래 줄은 캔버스 안 줄이다
    expect(m.editor.getElementRect('t3.c29')?.y ?? 0).toBeGreaterThan(H);
    run(m, 1000, 200);
    m.send('pointerup', 100, H - 10);
    // 테이블 끝이 보일 때까지 옮겼으므로 포인터는 마지막 줄 위(또는 그 아래 clamp) — c1이 맨 끝으로 간다
    expect(order(m.editor).at(-1)).toBe('t3.c1');
    expect(order(m.editor)).toHaveLength(30);
  });

  it('(가) 옮기는 동안 표시선은 포인터 아래 줄(옮긴 뒤 월드 위치로 계산)에 있다', () => {
    const m = mount();
    startReorder(m, 'handle');
    m.send('pointermove', 100, H - 10);
    run(m, 1000, 8);
    const lines = m.ui.overlay(1).filter((o) => o.h === 4 && o.w > 100);
    expect(lines).toHaveLength(1);
    const v = m.editor.getViewport();
    const pointerWorldY = v.y + (H - 10);
    // 표시선은 포인터 월드 위치와 한 줄(24) 안에 있다
    expect(Math.abs((lines[0]?.y ?? 0) - pointerWorldY)).toBeLessThanOrEqual(24);
  });

  it('(라) 위 끝 띠로 끌어 올리면 y가 줄다가 T3 머리 위 끝이 캔버스 안이면 멈춘다', () => {
    const m = mount(200);
    startReorder(m, 'handle');
    m.send('pointermove', 100, 10);
    const a = run(m, 1000, 3);
    expect(yAt(a.ys, 2)).toBeLessThan(yAt(a.ys, 0));
    const rest = run(m, a.t, 200);
    expect(rest.last).toBe(false);
    expect(m.editor.getElementRect('t3')?.y ?? -1).toBeGreaterThanOrEqual(0);
  });

  it('(마) 포인터를 띠 밖(캔버스 가운데)으로 옮기면 그 프레임부터 멈춘다', () => {
    const m = mount();
    startReorder(m, 'handle');
    m.send('pointermove', 100, H - 10);
    const a = run(m, 1000, 3);
    m.send('pointermove', 100, H / 2);
    const y = m.editor.getViewport().y;
    expect(m.ui.autoPan(a.t)).toBe(false);
    expect(m.editor.getViewport().y).toBe(y);
  });

  it('(바) 가로 띠(왼쪽 끝)에서는 화면이 움직이지 않는다', () => {
    const m = mount();
    startReorder(m, 'handle');
    m.send('pointermove', 10, H / 2);
    const v0 = m.editor.getViewport();
    const a = run(m, 1000, 5);
    expect(a.last).toBe(false);
    expect(m.editor.getViewport()).toEqual(v0);
  });

  it('(사) 연결 드래그 자동 이동은 그대로(아래 끝 띠에서 같은 빠르기, 테이블 끝에서 멈추지 않음)', () => {
    const reorder = mount();
    startReorder(reorder, 'handle');
    reorder.send('pointermove', 100, H - 10);
    const a = run(reorder, 1000, 4);
    const m = mount();
    const r = m.editor.getElementRect('t3.c1');
    if (!r) throw new Error('no row');
    m.send('pointermove', r.x + r.width / 2, r.y + r.height / 2);
    const h = m.ui.connectHandles().find((x) => x.side === 1);
    if (!h) throw new Error('no handle');
    const v = m.editor.getViewport();
    m.send('pointerdown', (h.rect.x - v.x) * v.zoom + 14, (h.rect.y - v.y) * v.zoom + 14);
    m.send('pointermove', 100, H - 10);
    expect(m.ui.state.mode).toBe('connecting');
    const b = run(m, 1000, 4);
    expect(yAt(b.ys, 3) - yAt(b.ys, 1)).toBeCloseTo(yAt(a.ys, 3) - yAt(a.ys, 1), 6);
    // 테이블 아래 끝이 보여도 계속 옮긴다(SPEC-REL-001 그대로)
    const rest = run(m, b.t, 200);
    expect(rest.last).toBe(true);
    expect(bottomOf(m.editor)).toBeLessThan(0);
  });
});
