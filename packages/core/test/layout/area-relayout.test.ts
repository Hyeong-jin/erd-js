// SPEC-AREA-001 M2 AC-AREA-007 — 탭 안 다시 배치(REQ-AREA-007, design.md §3.3).
// 영역 탭의 relayout은 소속만 입력으로 넣고 결과를 탭 자리(updateSubjectArea positions)로 쓴다. 바탕 자리와 다른 영역은 그대로다.
// 배치 워커는 가짜(test/support/relayout-schema.ts)로 붙잡았다가 계산 결과를 돌려준다. 단계는 commandSteps로만 잰다.
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema, SubjectArea } from '../../src/model/types.js';
import { a0, recordChanges } from '../support/area-schema.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeLayoutWorkers } from '../support/relayout-schema.js';

function mount(schema: Schema = a0()) {
  const host = createFakeDomHost();
  const fake = createFakeLayoutWorkers();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    layoutWorker: fake.factory,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const store = (internals as EditorInternals).store;
  const changes = recordChanges((listener) => editor.on('change', listener));
  return { editor, store, fake, changes };
}

const areaOf = (s: Schema, id: string): SubjectArea =>
  s.subjectAreas.find((a) => a.id === id) as SubjectArea;
/** 탭(보기 설정)을 뺀 모델: 실행 취소 비교용(탭은 기록 밖, design.md §3.1) */
const withoutView = (s: Schema) => ({
  tables: s.tables,
  relationships: s.relationships,
  groups: s.groups,
  subjectAreas: s.subjectAreas,
});

describe('AC-AREA-007 탭 안 다시 배치', () => {
  it('(1) relayout("all")은 a1 소속의 탭 자리만 바꾸고, (2) 실행 취소 한 번으로 A0, (3) 선택 다시 배치는 고른 소속만', () => {
    const { editor, store, fake, changes } = mount();
    expect(editor.setView({ subjectAreaId: 'a1' })).toEqual({ ok: true });
    changes.clear();
    const before = fake.requests().length;

    // (1)
    editor.relayout('all');
    expect(fake.requests().length).toBe(before + 1);
    fake.respond(before);
    let s = store.getSchema();
    const a1 = areaOf(s, 'a1');
    expect(a1.positions?.['orders']).toBeDefined();
    expect(a1.positions?.['order_item']).toBeDefined();
    expect(a1.positions).not.toEqual({ orders: { x: 40, y: 40 }, order_item: { x: 40, y: 260 } });
    expect(s.tables.map((t) => t.position)).toEqual(a0().tables.map((t) => t.position));
    expect(areaOf(s, 'a2')).toEqual(areaOf(a0(), 'a2'));
    expect(changes.commandSteps(), '(1) 단계').toBe(1);

    // (2)
    expect(editor.undo()).toBe(true);
    expect(withoutView(store.getSchema())).toEqual(withoutView(a0()));

    // (3) 준비(세지 않음): orders 탭 자리를 order_item과 같은 자리에 겹쳐 놓는다(acceptance.md AC-AREA-007 0.1.5)
    editor.execute({
      type: 'updateSubjectArea',
      subjectAreaId: 'a1',
      set: { positions: { orders: { x: 40, y: 260 }, order_item: { x: 40, y: 260 } } },
    });
    changes.clear();
    expect(editor.focusElement('orders')).toBe(true);
    expect(editor.getSelection()).toEqual(['orders']);
    const k = fake.requests().length;
    editor.relayout('selection');
    expect(fake.requests().length).toBe(k + 1);
    fake.respond(k);
    s = store.getSchema();
    const after = areaOf(s, 'a1').positions ?? {};
    // (3) 개정 0.1.11(SPEC-LAYOUT-001 M7, D-24): 편집기 선택 배치는 고른 표 하나를 옛 상자 가운데 그대로(40,260)에 두고,
    // 겹친 order_item을 밀어낸다. 값은 SPEC-LAYOUT-001 design.md §11.3 후보 넷(orders의 위·아래·왼쪽·오른쪽 바깥,
    // 간격 40, 바깥쪽 올림) 가운데 옮긴 거리² → 상대 차례 뒤집힘 수(원래 이웃 orders와 가운데 x·y 차례) → y → x가
    // 가장 낮은 자리. 배치 입력은 탭 소속 차례(orders 0, order_item 1)다
    const req = fake.requests()[k];
    const [w0, h0] = [req?.width[0] ?? NaN, req?.height[0] ?? NaN];
    const [w1, h1] = [req?.width[1] ?? NaN, req?.height[1] ?? NaN];
    const side = (a: number, b: number) => Math.sign(a - b);
    const [ocx, ocy] = [40 + w0 / 2, 260 + h0 / 2];
    const flips = (x: number, y: number) =>
      Number(side(x + w1 / 2, ocx) !== side(40 + w1 / 2, ocx)) +
      Number(side(y + h1 / 2, ocy) !== side(260 + h1 / 2, ocy));
    const candidates = [
      { x: 40, y: Math.floor(260 - 40 - h1) },
      { x: 40, y: Math.ceil(260 + h0 + 40) },
      { x: Math.floor(40 - 40 - w1), y: 260 },
      { x: Math.ceil(40 + w0 + 40), y: 260 },
    ].map((c) => ({ ...c, d: (c.x - 40) ** 2 + (c.y - 260) ** 2, f: flips(c.x, c.y) }));
    candidates.sort((a, b) => a.d - b.d || a.f - b.f || a.y - b.y || a.x - b.x);
    const best = candidates[0] as { x: number; y: number };
    expect(after['orders'], '(3) orders 탭 자리 그대로').toEqual({ x: 40, y: 260 });
    expect(req?.tables).toEqual(Int32Array.from([0]));
    expect(after['order_item'], '(3) order_item 밀림').toEqual({ x: best.x, y: best.y });
    expect(s.tables.map((t) => t.position)).toEqual(a0().tables.map((t) => t.position));
    expect(changes.commandSteps(), '(3) 단계').toBe(1);
  });

  it('(1) 탭 다시 배치 요청은 소속 테이블만 담는다(바깥 테이블은 입력에 없음)', () => {
    const { editor, fake } = mount();
    editor.setView({ subjectAreaId: 'a1' });
    const k = fake.requests().length;
    editor.relayout('all');
    const req = fake.requests()[k];
    expect(req?.width.length).toBe(2);
  });

  it('"전체" 탭의 relayout("all")은 지금처럼 바탕 자리를 바꾸고 탭 자리는 그대로다', () => {
    const { editor, store, fake, changes } = mount();
    changes.clear();
    const k = fake.requests().length;
    editor.relayout('all');
    fake.respond(k);
    const s = store.getSchema();
    expect(areaOf(s, 'a1').positions).toEqual(areaOf(a0(), 'a1').positions);
    expect(changes.commandSteps()).toBe(1);
  });
});
