// 선택 배치(design.md §9.2)와 저장소 자동 위치 경로 연결(design.md §9.3, REQ-CORE-012).
import { describe, expect, it } from 'vitest';
import {
  applyAutoLayout,
  buildLayoutInput,
  layoutSchema,
  layoutSelection,
  relayoutCommand,
} from '../../src/layout/index.js';
import { createStore } from '../../src/model/index.js';
import type { ChangeEvent, Schema } from '../../src/model/index.js';
import { countOverlaps } from '../support/layout-metrics.js';
import { randomSchema } from '../support/random-schema.js';
import { makeSchema } from './fixtures.js';

/** 위치 배열을 [x, y] 쌍 목록으로 */
const pairs = (positions: ArrayLike<number>): Array<[number, number]> =>
  Array.from({ length: positions.length / 2 }, (_, i) => [
    positions[2 * i] as number,
    positions[2 * i + 1] as number,
  ]);

function withPositions(schema: Schema, positions: ArrayLike<number>): Schema {
  return {
    ...schema,
    tables: schema.tables.map((t, i) => ({
      ...t,
      position: { x: positions[2 * i] as number, y: positions[2 * i + 1] as number },
    })),
  };
}

describe('선택 배치 (design.md §9.2)', () => {
  // a→b→c는 서로 이어진 선택 대상, u·v는 선택하지 않은 테이블
  const schema = makeSchema(
    [
      ['a', 2],
      ['b', 2],
      ['c', 2],
      ['u', 3],
      ['v', 1],
    ],
    [
      ['a', 'b'],
      ['b', 'c'],
      ['u', 'a'],
      ['c', 'v'],
    ],
  );
  const input = buildLayoutInput(schema);
  const selected = [0, 1, 2];

  it('선택하지 않은 테이블 위치는 그대로이고, 결과 영역은 선택 테이블의 원래 경계 상자 왼쪽 위에 놓인다', () => {
    const current = new Float32Array([5000, 300, 5600, 900, 5100, 1500, 0, 0, 0, 400]);
    const result = layoutSelection(input, selected, current);
    expect(pairs(result.positions).slice(3)).toEqual(pairs(current).slice(3));
    const xs = selected.map((i) => result.positions[2 * i] as number);
    const ys = selected.map((i) => result.positions[2 * i + 1] as number);
    expect(Math.min(...xs)).toBe(5000);
    expect(Math.min(...ys)).toBe(300);
    expect(countOverlaps(result.positions, input)).toBe(0);
  });

  it('선택 테이블 사이 관계만 쓴다: 선택 안 된 테이블로 가는 관계는 무시하고 선택 테이블끼리는 층으로 놓인다', () => {
    const current = new Float32Array([0, 0, 0, 0, 0, 0, 9000, 9000, 9500, 9000]);
    const result = layoutSelection(input, selected, current);
    // 층은 위→아래 또는 왼쪽→오른쪽(SPEC-LAYOUT-001 L6): 고른 방향의 축으로 부모가 앞이다
    const along = result.components[0]?.direction === 'right' ? 0 : 1;
    const at = (i: number): number => result.positions[2 * i + along] as number;
    expect(at(0)).toBeLessThan(at(1));
    expect(at(1)).toBeLessThan(at(2));
    expect(result.components.map((c) => [c.firstTable, c.size, c.path])).toEqual([[0, 3, 'A']]);
    expect(Array.from(result.componentOf)).toEqual([0, 0, 0, -1, -1]);
  });

  it('결과 영역이 선택하지 않은 테이블과 겹치면 영역 전체를 겹치지 않는 가장 가까운 아래쪽 위치로 함께 내린다', () => {
    // u를 결과 영역 왼쪽 위 근처에 둔다
    const current = new Float32Array([100, 100, 100, 600, 100, 1200, 100, 160, 4000, 4000]);
    const free = layoutSelection(
      input,
      selected,
      new Float32Array([100, 100, 100, 600, 100, 1200, 9e5, 9e5, 4000, 4000]),
    );
    const result = layoutSelection(input, selected, current);
    expect(countOverlaps(result.positions, input)).toBe(0);
    // 영역 안 상대 위치는 그대로이고, 모두 같은 거리만큼 아래로 내려갔다
    const dy = (result.positions[1] as number) - (free.positions[1] as number);
    expect(dy).toBeGreaterThan(0);
    for (const i of selected) {
      expect(result.positions[2 * i]).toBe(free.positions[2 * i]);
      expect((result.positions[2 * i + 1] as number) - (free.positions[2 * i + 1] as number)).toBe(
        dy,
      );
    }
    // 가장 가까운 위치: 1px만 덜 내려도 겹친다
    const lifted = Float32Array.from(result.positions);
    for (const i of selected) lifted[2 * i + 1] = (lifted[2 * i + 1] as number) - 1;
    expect(countOverlaps(lifted, input)).toBeGreaterThan(0);
  });

  it('선택 번호가 범위를 벗어나거나 위치 배열 길이가 맞지 않으면 RangeError, 중복 번호는 한 번만 센다', () => {
    const current = new Float32Array(10);
    expect(() => layoutSelection(input, [7], current)).toThrow(RangeError);
    expect(() => layoutSelection(input, [-1], current)).toThrow(RangeError);
    expect(() => layoutSelection(input, [0], new Float32Array(4))).toThrow(RangeError);
    const result = layoutSelection(input, [0, 0, 1], current);
    expect(result.components.map((c) => c.size)).toEqual([2]);
  });

  it('무작위 스키마에서 절반을 골라 다시 배치해도 겹침 0이고 선택하지 않은 위치는 바뀌지 않는다', () => {
    for (let seed = 0; seed < 100; seed++) {
      const s = randomSchema(seed);
      const box = buildLayoutInput(s);
      const full = layoutSchema(s);
      const chosen = s.tables.map((_, i) => i).filter((i) => i % 2 === 0);
      const result = layoutSelection(box, chosen, full.positions);
      expect(countOverlaps(result.positions, box), `seed ${seed}`).toBe(0);
      for (let i = 1; i < s.tables.length; i += 2) {
        expect(result.positions[2 * i]).toBe(full.positions[2 * i]);
        expect(result.positions[2 * i + 1]).toBe(full.positions[2 * i + 1]);
      }
    }
  });
});

describe('저장소 자동 위치 경로 연결 (design.md §9.3, REQ-CORE-012)', () => {
  const schema = makeSchema(
    [
      ['a', 2],
      ['b', 3],
      ['c', 1],
    ],
    [['a', 'b']],
  );

  it('위치가 없는 테이블을 배치해 자동 위치로 넣는다: 변경 이벤트와 실행 취소 기록이 없다', () => {
    const store = createStore(schema);
    const events: ChangeEvent[] = [];
    store.subscribe((event) => events.push(event));
    const outcome = applyAutoLayout(store);
    expect(outcome.applied).toEqual(['a', 'b', 'c']);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
    const placed = store.getSchema().tables.map((t) => [t.position?.x, t.position?.y]);
    const expected = layoutSchema(schema).positions;
    expect(placed).toEqual(pairs(expected));
    expect(outcome.result?.components.length).toBe(2);
  });

  it('위치가 있는 테이블은 건드리지 않고, 위치 없는 테이블은 그 아래 또는 오른쪽에 겹치지 않게 놓는다', () => {
    const partial: Schema = {
      ...schema,
      tables: schema.tables.map((t) => (t.id === 'c' ? { ...t, position: { x: 300, y: 200 } } : t)),
    };
    const store = createStore(partial);
    const outcome = applyAutoLayout(store);
    expect(outcome.applied).toEqual(['a', 'b']);
    const tables = store.getSchema().tables;
    expect(tables[2]?.position).toEqual({ x: 300, y: 200 });
    const positions = tables.flatMap((t) => [t.position?.x ?? NaN, t.position?.y ?? NaN]);
    expect(countOverlaps(positions, buildLayoutInput(partial))).toBe(0);
    // 놓는 쪽은 아래 또는 오른쪽(SPEC-LAYOUT-001 D-6, REQ-LAY-008). 어느 쪽이든 새 테이블 전체가 c의 아래 또는 오른쪽에 있다.
    const input = buildLayoutInput(partial);
    const cBottom = 200 + (input.height[2] as number);
    const cRight = 300 + (input.width[2] as number);
    const fresh = positions.slice(0, 4);
    const below = Math.min(...fresh.filter((_, k) => k % 2 === 1)) > cBottom;
    const right = Math.min(...fresh.filter((_, k) => k % 2 === 0)) > cRight;
    expect(below || right).toBe(true);
  });

  it('위치 없는 테이블이 없으면 아무것도 하지 않는다', () => {
    const placed = withPositions(schema, [0, 0, 0, 300, 600, 0]);
    const store = createStore(placed);
    const before = store.getSchema();
    const outcome = applyAutoLayout(store);
    expect(outcome).toEqual({ applied: [], result: null });
    expect(store.getSchema()).toBe(before);
  });

  it('사용자가 요청한 다시 배치는 명령 하나(실행 취소 한 단계, 변경 이벤트 하나)로 적용한다', () => {
    const placed = withPositions(schema, [0, 0, 0, 300, 600, 0]);
    const store = createStore(placed);
    const events: ChangeEvent[] = [];
    store.subscribe((event) => events.push(event));
    const input = buildLayoutInput(placed);
    const result = layoutSchema(placed);
    const outcome = store.execute(relayoutCommand(input, result.positions));
    expect(outcome.ok).toBe(true);
    expect(events).toHaveLength(1);
    expect(store.getSchema().tables.map((t) => [t.position?.x, t.position?.y])).toEqual(
      pairs(result.positions),
    );
    store.undo();
    expect(store.getSchema()).toEqual(createStore(placed).getSchema());
  });

  it('선택 다시 배치 명령은 선택한 테이블의 위치만 바꾼다', () => {
    const placed = withPositions(schema, [0, 0, 0, 300, 600, 0]);
    const input = buildLayoutInput(placed);
    const result = layoutSelection(input, [0, 1], new Float32Array([0, 0, 0, 300, 600, 0]));
    const command = relayoutCommand(input, result.positions, [0, 1]);
    expect(command).toMatchObject({ type: 'batch' });
    expect(
      command.type === 'batch' &&
        command.commands.map((c) => c.type === 'updateTable' && c.tableId),
    ).toEqual(['a', 'b']);
  });
});
