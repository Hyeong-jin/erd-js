import { describe, expect, it, vi } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { ChangeEvent } from '../../src/model/commands/types.js';
import type { Schema } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import {
  createFakeLayoutWorkers,
  relayoutSchema,
  withoutPosition,
} from '../support/relayout-schema.js';

// M7b T-061 요청 번호 무효화와 이동 테이블 제외, relayout('all' | 'selection') (design.md §7, REQ-ENG-020·021, AC-ENG-020).
// 가짜 워커가 결과 전달 시점을 붙잡는다(respond(k)를 부를 때까지 결과가 오지 않음).
//  1. 요청 번호가 가장 최근 요청 번호보다 작으면 결과 전체를 버린다.
//  2. 요청 뒤 삭제된 테이블, 명령으로 옮긴 테이블(드래그·공개 API execute·다른 다시 배치), 외부 교체로 위치가 바뀐 테이블은 뺀다.
//  3. 요청 뒤 새로 생긴 테이블은 결과에 없으므로 현재 위치를 유지한다.
//  다시 배치(전체·선택)는 결과를 위치 변경 명령 하나로 적용한다(실행 취소 한 번).

interface Mounted {
  host: ReturnType<typeof createFakeDomHost>;
  editor: ReturnType<typeof createErd>;
  internals: EditorInternals;
  changes: ChangeEvent[];
  fake: ReturnType<typeof createFakeLayoutWorkers>;
}

function mount(schema: Schema): Mounted {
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
  const changes: ChangeEvent[] = [];
  editor.on('change', (e) => changes.push(e));
  return { host, editor, internals: internals as EditorInternals, changes, fake };
}

const positionOf = (m: Mounted, id: string) =>
  m.internals.store.getSchema().tables.find((t) => t.id === id)?.position;
const positionsById = (m: Mounted) =>
  new Map(m.internals.store.getSchema().tables.map((t) => [t.id, t.position]));
const at = (p: Float32Array, i: number) => ({ x: p[2 * i] as number, y: p[2 * i + 1] as number });

describe('AC-ENG-020 (2) 붙잡은 첫 배치 결과: 옮긴·지운 테이블은 결과에서 뺀다', () => {
  it('드래그 확정(위치 명령)한 Ta, execute 위치 명령의 Td(5000, 5000), 지운 Tb — 나머지는 결과 위치', () => {
    const m = mount(relayoutSchema(8));
    const ids = m.internals.store.getSchema().tables.map((t) => t.id);
    // Ta: 드래그 확정과 같은 경로(엔진 드래그는 updateTable position 명령 하나를 실행한다)
    m.internals.interaction.select([{ kind: 'table', id: 'T2' }]);
    expect(
      m.editor.execute({ type: 'updateTable', tableId: 'T2', set: { position: { x: 11, y: 22 } } })
        .ok,
    ).toBe(true);
    expect(
      m.editor.execute({
        type: 'updateTable',
        tableId: 'T5',
        set: { position: { x: 5000, y: 5000 } },
      }).ok,
    ).toBe(true);
    expect(m.editor.execute({ type: 'removeTable', tableId: 'T7' }).ok).toBe(true);
    const changesBefore = m.changes.length;
    const result = m.fake.respond(0);
    expect(positionOf(m, 'T2')).toEqual({ x: 11, y: 22 });
    expect(positionOf(m, 'T5')).toEqual({ x: 5000, y: 5000 });
    expect(positionOf(m, 'T7')).toBeUndefined();
    expect(m.internals.store.getSchema().tables.some((t) => t.id === 'T7')).toBe(false);
    ids.forEach((id, i) => {
      if (id === 'T2' || id === 'T5' || id === 'T7') return;
      expect(positionOf(m, id), id).toEqual(at(result, i));
    });
    expect(m.changes.length).toBe(changesBefore); // 자동 위치는 변경 이벤트 없음
  });

  it('요청 뒤 새로 생긴 위치 있는 테이블은 결과에 없으므로 현재 위치를 유지한다', () => {
    const m = mount(relayoutSchema(4));
    m.editor.execute({
      type: 'addTable',
      table: { id: 'N', physicalName: 'n', columns: [], position: { x: -900, y: -900 } },
    });
    m.fake.respond(0);
    expect(positionOf(m, 'N')).toEqual({ x: -900, y: -900 });
    expect(m.fake.requests()).toHaveLength(1);
  });
});

describe('AC-ENG-020 (3) 붙잡은 첫 배치 결과: 외부 교체로 위치가 바뀐 테이블은 뺀다', () => {
  it('Tc의 위치만 다른 스키마로 교체(load)한 뒤 결과를 풀면 Tc는 교체된 위치, 나머지는 결과 위치', () => {
    const m = mount(relayoutSchema(6));
    const schema = m.internals.store.getSchema();
    const replaced: Schema = {
      ...schema,
      tables: schema.tables.map((t) =>
        t.id === 'T3' ? { ...t, position: { x: 7000, y: -70 } } : t,
      ),
    };
    const loaded = m.editor.load({ format: 'json', text: JSON.stringify(replaced) });
    expect(loaded.ok).toBe(true);
    expect(m.fake.requests()).toHaveLength(1); // 교체가 위치 없는 테이블을 새로 만들지 않았다
    const result = m.fake.respond(0);
    expect(positionOf(m, 'T3')).toEqual({ x: 7000, y: -70 });
    schema.tables.forEach((t, i) => {
      if (t.id !== 'T3') expect(positionOf(m, t.id), t.id).toEqual(at(result, i));
    });
  });
});

describe('AC-ENG-020 (4) 요청 번호 무효화: 전체 다시 배치 결과를 붙잡은 채 선택 다시 배치', () => {
  it('첫 결과는 버려져 위치 변경 명령이 기록되지 않고, 둘째 결과만 명령 하나로 적용되며 실행 취소 한 번으로 되돌아간다', () => {
    const m = mount(relayoutSchema(30, { positioned: true }));
    expect(m.fake.requests()).toHaveLength(0);
    const original = positionsById(m);
    const chosen = ['T3', 'T4', 'T9', 'T10', 'T20'];
    m.internals.interaction.select(chosen.map((id) => ({ kind: 'table' as const, id })));
    m.editor.relayout('all');
    m.editor.relayout('selection');
    const [all, selection] = m.fake.requests();
    expect(all?.kind).toBe('all');
    expect(selection?.kind).toBe('selection');
    expect([...(selection?.tables ?? [])].sort((a, b) => a - b)).toEqual([2, 3, 8, 9, 19]);

    m.fake.respond(0);
    expect(m.changes).toEqual([]);
    expect(m.internals.store.canUndo()).toBe(false);
    expect(positionsById(m)).toEqual(original);
    expect(m.internals.layoutStats()).toMatchObject({ discarded: 1, applied: 0 });

    const result = m.fake.respond(1);
    expect(m.changes).toHaveLength(1);
    expect(m.changes[0]?.cause).toBe('command');
    // 개정 0.8.10(SPEC-LAYOUT-001 M7): 편집기 선택 배치는 선택 밖 테이블을 밀어낼 수 있다. 결과를 통째로 쓴다
    const ids = m.internals.store.getSchema().tables.map((t) => t.id);
    ids.forEach((id, i) => {
      expect(positionOf(m, id), id).toEqual(at(result, i));
    });
    expect(
      chosen.some(
        (id) =>
          positionOf(m, id)?.x !== original.get(id)?.x ||
          positionOf(m, id)?.y !== original.get(id)?.y,
      ),
    ).toBe(true);
    expect(m.editor.undo()).toBe(true);
    expect(positionsById(m)).toEqual(original);
    expect(m.editor.undo()).toBe(false);
  });
});

describe("relayout('all' | 'selection')", () => {
  it('전체: 결과를 명령 하나로 모든 테이블에 적용하고(변경 알림 한 번), 실행 취소 한 번으로 되돌린다', () => {
    const m = mount(relayoutSchema(12, { positioned: true }));
    const original = positionsById(m);
    m.editor.relayout('all');
    const result = m.fake.respond(0);
    expect(m.changes).toHaveLength(1);
    m.internals.store
      .getSchema()
      .tables.forEach((t, i) => expect(t.position).toEqual(at(result, i)));
    // 렌더링 데이터도 따라온다
    const rd = m.internals.renderData;
    expect(rd.tables.rect(rd.tables.indexOf('T5'))).toMatchObject(at(result, 4));
    m.editor.undo();
    expect(positionsById(m)).toEqual(original);
  });

  it('붙잡은 다시 배치 결과에서도 그 사이 명령으로 옮긴 테이블과 지운 테이블은 뺀다', () => {
    const m = mount(relayoutSchema(10, { positioned: true }));
    m.editor.relayout('all');
    m.editor.execute({ type: 'updateTable', tableId: 'T1', set: { position: { x: -1, y: -2 } } });
    m.editor.execute({ type: 'removeTable', tableId: 'T6' });
    const result = m.fake.respond(0);
    expect(positionOf(m, 'T1')).toEqual({ x: -1, y: -2 });
    expect(positionOf(m, 'T2')).toEqual(at(result, 1));
    expect(m.changes).toHaveLength(3);
    // 이름만 바꾼 테이블은 옮긴 것이 아니다(배치한 그대로 다시 부르면 정리만 하므로 하나를 옮겨 둔다)
    m.editor.execute({ type: 'updateTable', tableId: 'T3', set: { position: { x: 9, y: 9 } } });
    m.editor.relayout('all');
    m.editor.execute({ type: 'updateTable', tableId: 'T2', set: { logicalName: '이름' } });
    const second = m.fake.respond(1);
    expect(positionOf(m, 'T2')).toEqual(at(second, 1));
  });

  it('전체를 배치한 그대로 다시 부르면 새로 배치하지 않고 몇 개만 옮겨 정리한다: 실행 취소 한 번, 옮긴 뒤에는 처음부터 배치', async () => {
    const m = mount(relayoutSchema(12, { positioned: true }));
    m.editor.relayout('all');
    m.fake.respond(0);
    const arranged = positionsById(m);
    m.editor.relayout('all');
    m.editor.relayout('all'); // 정리하는 동안 또 눌러도 하나만 한다
    await vi.waitFor(() => expect(m.changes).toHaveLength(2), 5000);
    expect(m.fake.requests()).toHaveLength(1);
    const next = positionsById(m);
    const moved = [...arranged].filter(
      ([id, p]) => JSON.stringify(next.get(id)) !== JSON.stringify(p),
    );
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.length).toBeLessThanOrEqual(6);
    m.editor.undo();
    expect(positionsById(m)).toEqual(arranged);
    m.editor.execute({ type: 'updateTable', tableId: 'T3', set: { position: { x: 9, y: 9 } } });
    m.editor.relayout('all');
    expect(m.fake.requests()).toHaveLength(2);
  });

  it('선택: 선택한 테이블과 선택한 그룹의 소속 테이블만 대상. 선택이 없거나 모르는 값이면 요청하지 않는다', () => {
    const m = mount(relayoutSchema(8, { positioned: true, group: [5, 6, 7] }));
    m.editor.relayout('selection');
    expect(m.fake.requests()).toHaveLength(0);
    m.internals.interaction.select([
      { kind: 'table', id: 'T1' },
      { kind: 'group', id: 'G1' },
      { kind: 'column', id: 'T2.c0', tableId: 'T2' },
    ]);
    m.editor.relayout('selection');
    expect([...(m.fake.requests()[0]?.tables ?? [])].sort()).toEqual([0, 4, 5, 6]);
    (m.editor.relayout as (target: unknown) => void)('nope');
    expect(m.fake.requests()).toHaveLength(1);
  });

  it('위치 없는 테이블을 기다리던 배치가 더 새로운 선택 다시 배치로 버려지면, 그 뒤 남은 위치 없는 테이블을 다시 요청한다', () => {
    const base = relayoutSchema(6, { positioned: true });
    const m = mount({
      ...base,
      tables: base.tables.map((t, i) => (i >= 4 ? withoutPosition(t) : t)),
    });
    expect(m.fake.requests()[0]?.kind).toBe('pending');
    m.internals.interaction.select([{ kind: 'table', id: 'T1' }]);
    m.editor.relayout('selection');
    m.fake.respond(0); // 낡음: 버림
    expect(positionOf(m, 'T5')).toBeUndefined();
    m.fake.respond(1);
    expect(m.fake.requests()[2]?.kind).toBe('pending');
    expect([...(m.fake.requests()[2]?.tables ?? [])]).toEqual([4, 5]);
    m.fake.respond(2);
    expect(positionOf(m, 'T5')).toBeDefined();
    expect(positionOf(m, 'T6')).toBeDefined();
  });
});

describe('SPEC-LAYOUT-001 AC-LAY-028 (e) 선택 배치 결과 통째 판정(D-26, design.md §13.3)', () => {
  /** T1·T2를 고르면 결과 자리가 T3과 겹치도록 둔 스키마: 선택 배치가 T3을 밀어낸다 */
  function pushing(): Mounted {
    const base = relayoutSchema(4, { positioned: true });
    const at: Record<string, { x: number; y: number }> = {
      T1: { x: 0, y: 0 },
      T2: { x: 1200, y: 0 },
      T3: { x: 560, y: 0 },
      T4: { x: 3000, y: 3000 },
    };
    const m = mount({
      ...base,
      tables: base.tables.map((t) => ({ ...t, position: at[t.id] ?? { x: 0, y: 0 } })),
    });
    m.internals.interaction.select([
      { kind: 'table', id: 'T1' },
      { kind: 'table', id: 'T2' },
    ]);
    return m;
  }

  it('밀릴 표를 기다리는 사이 사용자가 옮기면 결과 전체를 버린다: 모델 그대로, 실행 취소 목록 그대로', () => {
    const m = pushing();
    m.editor.relayout('selection');
    m.editor.execute({ type: 'updateTable', tableId: 'T3', set: { position: { x: 561, y: 1 } } });
    const before = positionsById(m);
    const changes = m.changes.length;
    const result = m.fake.respond(0);
    // 이 결과는 T3을 밀었다(밀릴 표가 실제로 있었음)
    expect(at(result, 2)).not.toEqual({ x: 560, y: 0 });
    expect(positionsById(m)).toEqual(before);
    expect(m.changes).toHaveLength(changes);
    expect(m.internals.layoutStats()).toMatchObject({ discarded: 1, applied: 0 });
    expect(m.editor.undo()).toBe(true); // 사용자의 이동만 되돌린다
    expect(m.editor.undo()).toBe(false);
  });

  it('기다리는 사이 관계없는 표만 옮겼으면 선택 표 + 밀린 표를 명령 하나로 쓴다', () => {
    const m = pushing();
    const original = positionsById(m);
    m.editor.relayout('selection');
    m.editor.execute({
      type: 'updateTable',
      tableId: 'T4',
      set: { position: { x: 3001, y: 3000 } },
    });
    const changes = m.changes.length;
    const result = m.fake.respond(0);
    expect(m.changes).toHaveLength(changes + 1);
    ['T1', 'T2', 'T3'].forEach((id, i) => expect(positionOf(m, id), id).toEqual(at(result, i)));
    expect(positionOf(m, 'T3')).not.toEqual(original.get('T3'));
    expect(positionOf(m, 'T4')).toEqual({ x: 3001, y: 3000 });
    expect(m.editor.undo()).toBe(true);
    expect(positionOf(m, 'T3')).toEqual(original.get('T3'));
  });

  it('기다리는 사이 캔버스 물건이 바뀌면 결과 전체를 버린다', () => {
    const m = pushing();
    m.editor.relayout('selection');
    m.editor.execute({
      type: 'addCanvasObject',
      object: { id: 'n1', kind: 'note', x: 5000, y: 5000, w: 100, h: 60 },
    });
    const before = positionsById(m);
    m.fake.respond(0);
    expect(positionsById(m)).toEqual(before);
    expect(m.internals.layoutStats()).toMatchObject({ discarded: 1 });
  });
});

describe('위치 없는 테이블이 나중에 들어올 때 (확인 요청 2: 외부 교체·붙여넣기도 임시 격자 뒤 자동 배치)', () => {
  it('외부 교체로 위치 없는 테이블이 생기면 임시 격자에 두고 새 요청을 보낸다', () => {
    const m = mount(relayoutSchema(3, { positioned: true }));
    const next = relayoutSchema(5, { positioned: true });
    const schema: Schema = {
      ...next,
      tables: next.tables.map((t, i) => (i >= 3 ? withoutPosition(t) : t)),
    };
    m.editor.load({ format: 'json', text: JSON.stringify(schema) });
    const req = m.fake.requests()[0];
    expect(req?.kind).toBe('pending');
    expect([...(req?.tables ?? [])]).toEqual([3, 4]);
    const rd = m.internals.renderData;
    expect(Number.isFinite(rd.tables.rect(rd.tables.indexOf('T4')).x)).toBe(true);
    const result = m.fake.respond(0);
    expect(positionOf(m, 'T4')).toEqual(at(result, 3));
    expect(positionOf(m, 'T1')).toEqual(next.tables[0]?.position);
  });

  it('명령으로 위치 없는 테이블을 더해도 요청한다. 이미 요청에 든 테이블만 바뀐 이벤트는 다시 요청하지 않는다', () => {
    const m = mount(relayoutSchema(3));
    expect(m.fake.requests()).toHaveLength(1);
    m.editor.execute({ type: 'updateTable', tableId: 'T1', set: { logicalName: 'x' } });
    expect(m.fake.requests()).toHaveLength(1);
    m.editor.execute({ type: 'addTable', table: { id: 'N', physicalName: 'n', columns: [] } });
    expect(m.fake.requests()).toHaveLength(2);
    m.fake.respond(0); // 낡음
    expect(positionOf(m, 'T1')).toBeUndefined();
    m.fake.respond(1);
    expect(['T1', 'T2', 'T3', 'N'].every((id) => positionOf(m, id) !== undefined)).toBe(true);
  });
});

describe('실패와 해제', () => {
  it('워커가 계산 오류로 답하면 결과를 버리고 위치 없는 테이블을 한 번 다시 요청한다(계속 실패하면 멈춤)', () => {
    const m = mount(relayoutSchema(3));
    m.fake.fail(0);
    expect(m.fake.requests()).toHaveLength(2);
    m.fake.fail(1);
    expect(m.fake.requests()).toHaveLength(2);
    expect(m.internals.layoutStats()).toMatchObject({ discarded: 2, applied: 0 });
  });

  it('release: 워커를 끝내고, 그 뒤 도착한 결과는 모델을 바꾸지 않으며 relayout은 아무것도 하지 않는다', () => {
    const m = mount(relayoutSchema(4));
    m.editor.release();
    expect(m.fake.workers[0]?.terminated).toBe(true);
    m.fake.respond(0);
    expect(positionOf(m, 'T1')).toBeUndefined();
    m.editor.relayout('all');
    expect(m.fake.requests()).toHaveLength(1);
  });

  it('WebGL2를 만들 수 없는 에디터의 relayout은 아무것도 하지 않는다(그릴 화면·선택이 없음)', () => {
    const host = createFakeDomHost({ webgl2: false });
    const factory = vi.fn(() => null);
    const editor = createErd(host.container, {
      schema: relayoutSchema(3, { positioned: true }),
      layoutWorker: factory,
    } as InternalCreateErdOptions);
    expect(() => editor.relayout('all')).not.toThrow();
    expect(factory).not.toHaveBeenCalled();
  });
});
