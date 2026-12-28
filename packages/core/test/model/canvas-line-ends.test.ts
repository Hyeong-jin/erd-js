// 선 끝 규칙과 연쇄 (SPEC-CANVAS-001 REQ-CAN-006, design.md §3·D5, AC-CAN-010·011).
// 붙은 끝의 대상이 사라지거나 선의 탭에서 안 보이게 되면, 같은 명령 단계 안에서 그 끝이 지금 그린 끝점의 자유 끝이 된다.
import { describe, expect, it } from 'vitest';
import { freedLineEnds, modelBox } from '../../src/model/commands/line-ends.js';
import { createStore, setLineTargetBoxes } from '../../src/model/store.js';
import type {
  CanvasLineObject,
  CanvasObject,
  Command,
  Schema,
  Store,
} from '../../src/model/index.js';
import { lineSegment } from '../../src/render/canvas-geometry.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';

function run(store: Store, command: Command): void {
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
}

function object(schema: Schema, id: string): CanvasObject | undefined {
  return schema.canvasObjects?.find((o) => o.id === id);
}

/** 자유 끝 좌표 반올림(소수 둘째 자리, line-ends.ts와 같은 식) */
const r2 = (v: number | undefined): number => Math.round((v ?? 0) * 100) / 100 || 0;

function line(schema: Schema, id: string): CanvasLineObject {
  return object(schema, id) as CanvasLineObject;
}

/** 실행 취소 한 번이 명령 전 상태로, 다시 실행이 명령 뒤 상태로 돌아오는지 */
function expectOneStep(store: Store, before: Schema): void {
  const after = store.getSchema();
  store.undo();
  expect(store.getSchema().canvasObjects).toEqual(before.canvasObjects);
  store.redo();
  expect(store.getSchema().canvasObjects).toEqual(after.canvasObjects);
}

describe('AC-CAN-006 붙은 끝이 자유 끝이 됨', () => {
  it('AC-CAN-006 영역에서 빼기·도형 지우기·메모 탭 옮기기가 각각 한 단계로 그린 끝점의 자유 끝을 만들고 되돌리면 붙는다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push(
      {
        id: 'line_a',
        kind: 'line',
        area: 'sales',
        from: { ref: 'orders' },
        to: { x: 700, y: 700 },
      },
      { id: 'line_b', kind: 'line', from: { x: 900, y: 0 }, to: { ref: 'shape_1' } },
      { id: 'line_c', kind: 'line', from: { ref: 'note_1' }, to: { x: 0, y: 700 } },
    );
    const store = createStore(schema);
    const drawnEnd = (s: Schema, id: string, key: 'from' | 'to') => {
      const seg = lineSegment(line(s, id), (ref) => modelBox(s, ref, line(s, id).area));
      return key === 'from'
        ? { x: r2(seg?.x0), y: r2(seg?.y0) }
        : { x: r2(seg?.x1), y: r2(seg?.y1) };
    };
    const steps: Array<[Command, string, 'from' | 'to']> = [
      [
        { type: 'updateSubjectArea', subjectAreaId: 'sales', set: { tableIds: ['customer'] } },
        'line_a',
        'from',
      ],
      [{ type: 'removeCanvasObject', objectId: 'shape_1' }, 'line_b', 'to'],
      [
        { type: 'updateCanvasObject', objectId: 'note_1', set: { area: 'sales' } },
        'line_c',
        'from',
      ],
    ];
    const originals: Schema[] = [];
    steps.forEach(([command, id, key], i) => {
      const before = store.getSchema();
      originals.push(before);
      const expected = drawnEnd(before, id, key);
      run(store, command);
      expect(commandSteps(store)).toBe(i + 1);
      expect(line(store.getSchema(), id)[key]).toEqual(expected);
    });
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      store.undo();
      const [, id, key] = steps[i] as [Command, string, 'from' | 'to'];
      expect(line(store.getSchema(), id)[key]).toEqual(line(originals[i] as Schema, id)[key]);
    }
    expect(store.getSchema().canvasObjects).toEqual(schema.canvasObjects);
  });
});

describe('AC-CAN-006 선 끝 연쇄: 대상이 사라지면 자유 끝', () => {
  it('붙은 도형을 지우면 선의 시작이 도형 경계 위 그린 점의 자유 끝이 된다(한 단계)', () => {
    const store = createStore(canvasFixture());
    const before = store.getSchema();
    // 지우기 전 그린 끝점(모델 상자 기준)
    const seg = lineSegment(line(before, 'line_1'), (id) => modelBox(before, id, undefined));
    run(store, { type: 'removeCanvasObject', objectId: 'shape_1' });
    const after = store.getSchema();
    expect(object(after, 'shape_1')).toBeUndefined();
    expect(line(after, 'line_1').from).toEqual({ x: r2(seg?.x0), y: r2(seg?.y0) });
    expect(line(after, 'line_1').to).toEqual({ x: 400, y: 300 });
    expectOneStep(store, before);
  });

  it('붙은 테이블을 지우면 그 끝이 자유 끝이 된다(테이블 외곽은 자리 + 어림 크기)', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push({
      id: 'line_2',
      kind: 'line',
      from: { ref: 'customer' },
      to: { ref: 'note_1' },
    });
    const store = createStore(schema);
    const before = store.getSchema();
    const seg = lineSegment(line(before, 'line_2'), (id) => modelBox(before, id, undefined));
    run(store, { type: 'removeTable', tableId: 'customer' });
    const after = line(store.getSchema(), 'line_2');
    expect(after.from).toEqual({ x: r2(seg?.x0), y: r2(seg?.y0) });
    expect(after.to).toEqual({ ref: 'note_1' });
    expectOneStep(store, before);
  });

  it('그린 외곽 공급자가 있으면 그 값을 쓴다(엔진 경로)', () => {
    const store = createStore(canvasFixture());
    setLineTargetBoxes(store, (id) =>
      id === 'shape_1' ? { x: 0, y: 0, w: 100, h: 100, shape: 'rect' } : null,
    );
    run(store, { type: 'removeCanvasObject', objectId: 'shape_1' });
    // (50,50)에서 (400,300)으로 가는 선이 사각형 (0,0,100,100)의 오른쪽 변과 만나는 점
    const from = line(store.getSchema(), 'line_1').from as { x: number; y: number };
    expect(from.x).toBe(100);
    expect(from.y).toBeCloseTo(50 + (50 * 250) / 350, 1);
    setLineTargetBoxes(store, null);
  });

  it('영역에서 테이블을 빼면 그 탭 선의 끝만 자유 끝이 된다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push(
      {
        id: 'line_s',
        kind: 'line',
        area: 'sales',
        from: { ref: 'customer' },
        to: { x: 10, y: 10 },
      },
      { id: 'line_a', kind: 'line', from: { ref: 'customer' }, to: { x: 10, y: 10 } },
    );
    const store = createStore(schema);
    const before = store.getSchema();
    run(store, {
      type: 'updateSubjectArea',
      subjectAreaId: 'sales',
      set: { tableIds: ['orders'] },
    });
    const after = store.getSchema();
    expect(line(after, 'line_s').from).not.toHaveProperty('ref');
    expect(line(after, 'line_a').from).toEqual({ ref: 'customer' });
    expectOneStep(store, before);
  });

  it('영역 탭 자리가 있으면 테이블 외곽 어림에 그 자리를 쓴다', () => {
    const schema = canvasFixture();
    schema.subjectAreas[0] = {
      id: 'sales',
      name: 'sales',
      tableIds: ['customer', 'orders'],
      positions: { customer: { x: 1000, y: 0 } },
    };
    expect(modelBox(schema, 'customer', 'sales')).toEqual({
      x: 1000,
      y: 0,
      w: 200,
      h: 40,
      shape: 'rect',
    });
    expect(modelBox(schema, 'customer', undefined)).toEqual({
      x: 0,
      y: 400,
      w: 200,
      h: 40,
      shape: 'rect',
    });
    expect(modelBox(schema, 'orders', 'sales')).toEqual({
      x: 300,
      y: 400,
      w: 200,
      h: 40,
      shape: 'rect',
    });
  });

  it('modelBox: 메모·도형은 모델 상자, 글자·선·없는 ID는 null, 자리 없는 테이블은 (0,0)', () => {
    const schema = canvasFixture();
    expect(modelBox(schema, 'note_1', undefined)).toEqual({
      x: 120,
      y: 80,
      w: 200,
      h: 120,
      shape: 'rect',
    });
    expect(modelBox(schema, 'shape_1', undefined)).toEqual({
      x: 400,
      y: 60,
      w: 160,
      h: 100,
      shape: 'cylinder',
    });
    expect(modelBox(schema, 'text_1', 'sales')).toBeNull();
    expect(modelBox(schema, 'line_1', undefined)).toBeNull();
    expect(modelBox(schema, 'nope', undefined)).toBeNull();
    delete schema.tables[0]?.position;
    expect(modelBox(schema, 'customer', undefined)).toEqual({
      x: 0,
      y: 0,
      w: 200,
      h: 40,
      shape: 'rect',
    });
    const shape = schema.canvasObjects?.[1] as { shape?: string };
    delete shape.shape;
    expect(modelBox(schema, 'shape_1', undefined)?.shape).toBe('rect');
  });
});

describe('AC-CAN-006 탭 옮기기와 선 끝', () => {
  it('붙은 메모를 영역 탭으로 옮기면 그 메모에 붙은 끝이 자유 끝이 된다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push({
      id: 'line_2',
      kind: 'line',
      from: { ref: 'note_1' },
      to: { x: 0, y: 0 },
    });
    const store = createStore(schema);
    const before = store.getSchema();
    run(store, { type: 'updateCanvasObject', objectId: 'note_1', set: { area: 'sales' } });
    const after = store.getSchema();
    expect(object(after, 'note_1')?.area).toBe('sales');
    expect(line(after, 'line_2').from).not.toHaveProperty('ref');
    expectOneStep(store, before);
  });

  it('선을 영역 탭으로 옮기면 새 탭에서 안 보이는 끝만 자유 끝이 된다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push({
      id: 'line_2',
      kind: 'line',
      from: { ref: 'customer' },
      to: { ref: 'item' },
    });
    const store = createStore(schema);
    run(store, { type: 'updateCanvasObject', objectId: 'line_2', set: { area: 'sales' } });
    const after = line(store.getSchema(), 'line_2');
    expect(after.area).toBe('sales');
    expect(after.from).toEqual({ ref: 'customer' });
    expect(after.to).not.toHaveProperty('ref');
  });

  it('같은 탭으로 다시 주면 아무 끝도 바꾸지 않는다', () => {
    const store = createStore(canvasFixture());
    run(store, {
      type: 'updateCanvasObject',
      objectId: 'shape_1',
      set: { area: undefined, text: 'x' },
    });
    expect(line(store.getSchema(), 'line_1').from).toEqual({ ref: 'shape_1' });
  });

  it('영역을 지우면 그 탭 물건이 함께 지워지고 다른 탭 선의 끝은 그대로다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push(
      { id: 'note_s', kind: 'note', area: 'sales', x: 0, y: 0, w: 100, h: 60 },
      {
        id: 'line_s',
        kind: 'line',
        area: 'sales',
        from: { ref: 'note_s' },
        to: { x: 500, y: 500 },
      },
    );
    const store = createStore(schema);
    const before = store.getSchema();
    run(store, { type: 'removeSubjectArea', subjectAreaId: 'sales' });
    const ids = store.getSchema().canvasObjects?.map((o) => o.id);
    expect(ids).toEqual(['note_1', 'shape_1', 'line_1']);
    expectOneStep(store, before);
  });
});

describe('선 끝 대상 규칙(D5): 명령 거부', () => {
  const cases: Array<[string, CanvasLineObject]> = [
    ['자기 자신', { id: 'line_x', kind: 'line', from: { ref: 'line_x' }, to: { x: 0, y: 0 } }],
    ['글자', { id: 'line_x', kind: 'line', from: { ref: 'text_1' }, to: { x: 0, y: 0 } }],
    ['선', { id: 'line_x', kind: 'line', from: { x: 0, y: 0 }, to: { ref: 'line_1' } }],
    ['없는 ID', { id: 'line_x', kind: 'line', from: { ref: 'ghost' }, to: { x: 0, y: 0 } }],
    [
      '다른 탭 테이블',
      { id: 'line_x', kind: 'line', area: 'sales', from: { ref: 'item' }, to: { x: 0, y: 0 } },
    ],
    [
      '다른 탭 메모',
      { id: 'line_x', kind: 'line', area: 'sales', from: { ref: 'note_1' }, to: { x: 0, y: 0 } },
    ],
  ];
  for (const [name, input] of cases) {
    it(`${name}에 붙은 선은 넣지 못한다`, () => {
      const store = createStore(canvasFixture());
      const before = store.getSchema();
      const result = store.execute({ type: 'addCanvasObject', object: input });
      expect(result.ok).toBe(false);
      expect(store.getSchema()).toBe(before);
    });
  }

  it('선 끝을 보이지 않는 대상으로 고치는 명령은 거부되고 모델이 그대로다', () => {
    const store = createStore(canvasFixture());
    const before = store.getSchema();
    const result = store.execute({
      type: 'updateCanvasObject',
      objectId: 'line_1',
      set: { to: { ref: 'text_1' } },
    });
    expect(result.ok).toBe(false);
    expect(store.getSchema()).toBe(before);
  });

  it('같은 탭에서 보이는 테이블·메모·도형에는 붙는다', () => {
    const store = createStore(canvasFixture());
    run(store, {
      type: 'addCanvasObject',
      object: { id: 'line_2', kind: 'line', from: { ref: 'orders' }, to: { ref: 'note_1' } },
    });
    run(store, {
      type: 'addCanvasObject',
      object: {
        id: 'line_3',
        kind: 'line',
        area: 'sales',
        from: { ref: 'customer' },
        to: { x: 1, y: 2 },
      },
    });
    expect(store.getSchema().canvasObjects?.map((o) => o.id)).toContain('line_3');
  });
});

describe('freedLineEnds', () => {
  const boxes = (id: string) =>
    id === 'a' || id === 'b' ? { x: 0, y: 0, w: 100, h: 100, shape: 'rect' as const } : null;

  it('바꿀 끝이 없으면 null', () => {
    const l: CanvasLineObject = {
      id: 'l',
      kind: 'line',
      from: { ref: 'a' },
      to: { x: 500, y: 50 },
    };
    expect(freedLineEnds(l, () => false, boxes)).toBeNull();
  });

  it('두 끝이 겹친 대상이라 같은 점이 되면 끝을 1px 비킨다', () => {
    const l: CanvasLineObject = { id: 'l', kind: 'line', from: { ref: 'a' }, to: { ref: 'b' } };
    const next = freedLineEnds(l, () => true, boxes);
    expect(next).not.toBeNull();
    const from = next?.from as { x: number; y: number };
    const to = next?.to as { x: number; y: number };
    expect(to.x).toBe(from.x + 1);
    expect(to.y).toBe(from.y);
  });

  it('그린 점을 구하지 못하면 (0, 0) 자유 끝', () => {
    const l: CanvasLineObject = {
      id: 'l',
      kind: 'line',
      from: { ref: 'gone' },
      to: { x: 5, y: 5 },
    };
    expect(
      freedLineEnds(
        l,
        () => true,
        () => null,
      ),
    ).toEqual({ from: { x: 0, y: 0 }, to: { x: 5, y: 5 } });
  });

  it('끝 좌표는 소수 둘째 자리로 반올림한다', () => {
    const l: CanvasLineObject = {
      id: 'l',
      kind: 'line',
      from: { ref: 'a' },
      to: { x: 333, y: 77 },
    };
    const from = freedLineEnds(l, (ref) => ref === 'a', boxes)?.from as { x: number; y: number };
    expect(Math.round(from.x * 100) / 100).toBe(from.x);
    expect(Math.round(from.y * 100) / 100).toBe(from.y);
  });
});
