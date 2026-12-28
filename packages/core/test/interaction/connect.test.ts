import { describe, expect, it } from 'vitest';
import {
  CONNECT_PRESETS,
  FAN_CHIP,
  FAN_RADIUS_PX,
  FAN_STEP_PX,
  HANDLE_INSET_PX,
  HANDLE_ZONE_PX,
  MIN_ZONE_TABLE_PX,
  columnZone,
  connectCommand,
  fanOffsets,
} from '../../src/interaction/connect.js';
import { createStore } from '../../src/model/store.js';
import { connectSchema } from '../support/keyboard-schema.js';

// T-040 관계 만들기 드래그 (design.md §6.1, REQ-ENG-014). 컬럼 행 구역 판정과 놓은 대상 → SPEC-CORE-001 관계 만들기 명령.
// 놓는 곳의 뜻은 SPEC-REL-001 REQ-REL-013을 따른다.

const rect = { x: 100, y: 50, w: 200, h: 94 };

describe('컬럼 행 구역 (손잡이 = 순서 변경, 나머지 = 본문)', () => {
  it('배율 1: 왼쪽 끝에서 12~24 화면 px만 순서 손잡이이고 양 끝을 포함한 나머지는 본문이다(2026-12-22: 연결은 테이블 옆 손잡이)', () => {
    expect([HANDLE_INSET_PX, HANDLE_ZONE_PX]).toEqual([12, 12]);
    for (const x of [100, 111.9, 124, 288, 299.9]) expect(columnZone(rect, x, 1)).toBe('body');
    for (const x of [112, 123.9]) expect(columnZone(rect, x, 1)).toBe('handle');
  });

  it('구역 폭은 화면 px라 배율이 커지면 월드 폭이 줄어든다', () => {
    expect([105.9, 106, 111.9, 112].map((x) => columnZone(rect, x, 2))).toEqual([
      'body',
      'handle',
      'handle',
      'body',
    ]);
  });

  it(`화면에서 테이블 폭이 ${MIN_ZONE_TABLE_PX}px보다 좁으면 구역을 나누지 않는다(모두 본문)`, () => {
    const at = (zoom: number) => columnZone(rect, rect.x + 13 / zoom, zoom);
    expect(at((MIN_ZONE_TABLE_PX - 1) / rect.w)).toBe('body');
    expect(at(MIN_ZONE_TABLE_PX / rect.w)).toBe('handle');
  });
});

describe('관계 만들기 명령(놓는 곳의 뜻, SPEC-REL-001 REQ-REL-013)', () => {
  const schema = connectSchema();

  it('다른 테이블의 헤더(테이블)에 놓으면 끌기 시작한 테이블이 부모: 비식별, one / zeroOrMany, 자식 컬럼은 관계 만들기 규칙', () => {
    expect(connectCommand(schema, 'A', { kind: 'table', tableId: 'C' }, false)).toEqual({
      command: {
        type: 'addRelationship',
        relationship: {
          parentTableId: 'A',
          childTableId: 'C',
          identifying: false,
          parentCardinality: 'one',
          childCardinality: 'zeroOrMany',
        },
      },
      rejection: null,
    });
  });

  it('명령을 실행하면 A → C 관계와 C의 FK 컬럼이 생기고 실행 취소 한 번으로 둘 다 사라진다', () => {
    const store = createStore(connectSchema());
    const before = JSON.stringify(store.getSchema());
    const { command } = connectCommand(schema, 'A', { kind: 'table', tableId: 'C' }, false);
    if (!command) throw new Error('expected a command');
    expect(store.execute(command).ok).toBe(true);
    const after = store.getSchema();
    const rel = after.relationships.find((r) => r.parentTableId === 'A' && r.childTableId === 'C');
    expect(rel).toBeDefined();
    expect(after.tables.find((t) => t.id === 'C')?.columns.length).toBe(3);
    store.undo();
    expect(JSON.stringify(store.getSchema())).toBe(before);
  });

  // 2026-12-22 사용자 결정: 쓸 수 없는 컬럼에 놓아도 관계 잇기 도구로 컬럼을 누른 것과 같이 관계를 만든다
  it('컬럼 행을 FK로 쓸 수 없으면(타입 다름, 비식별 관계의 자식 PK) 테이블에 놓은 것과 같다', () => {
    const onTable = connectCommand(schema, 'A', { kind: 'table', tableId: 'C' }, false);
    expect(onTable.command).not.toBeNull();
    for (const columnId of ['C.name', 'C.id'])
      expect(
        connectCommand(schema, 'A', { kind: 'row', tableId: 'C', columnId }, false),
        columnId,
      ).toEqual(onTable);
  });

  it('부모 키가 2컬럼이면 컬럼 행에 놓아도 규칙이다', () => {
    const plan = connectCommand(
      schema,
      'B',
      { kind: 'row', tableId: 'C', columnId: 'C.name' },
      false,
    );
    expect(plan.rejection).toBeNull();
    expect(plan.command).toMatchObject({ relationship: { parentTableId: 'B', childTableId: 'C' } });
    expect(
      plan.command?.type === 'addRelationship' && plan.command.relationship.childColumnIds,
    ).toBe(undefined);
  });

  it('같은 테이블은 벗어났다 돌아온 경우에만 자기 참조이고, 놓을 곳이 없거나 테이블이 없으면 명령이 없다', () => {
    const none = { command: null, rejection: null };
    expect(connectCommand(schema, 'A', { kind: 'table', tableId: 'A' }, false)).toEqual(none);
    expect(
      connectCommand(schema, 'A', { kind: 'row', tableId: 'A', columnId: 'A.name' }, false),
    ).toEqual(none);
    expect(connectCommand(schema, 'A', null, true)).toEqual(none);
    expect(connectCommand(schema, 'A', { kind: 'table', tableId: 'Z' }, true)).toEqual(none);
    expect(
      connectCommand(schema, 'A', { kind: 'table', tableId: 'A' }, true).command,
    ).toMatchObject({
      relationship: { parentTableId: 'A', childTableId: 'A' },
    });
  });
});

describe('관계 종류 부채꼴 자리(2026-12-23)', () => {
  it('여섯 종류가 모두 반지름 위에 있고, 위에서 아래로 같은 간격이며, 아이콘 상자가 서로 겹치지 않는다', () => {
    const at = fanOffsets();
    expect(at.map((o) => o.preset)).toEqual(Object.keys(CONNECT_PRESETS));
    for (const o of at) {
      expect(Math.hypot(o.x, o.y)).toBeCloseTo(FAN_RADIUS_PX, 6);
      expect(o.x).toBeGreaterThan(0);
    }
    for (let k = 1; k < at.length; k++) {
      expect((at[k]?.y ?? 0) - (at[k - 1]?.y ?? 0)).toBeCloseTo(FAN_STEP_PX, 6);
    }
    expect(FAN_STEP_PX).toBeGreaterThan(FAN_CHIP.h);
  });
});
