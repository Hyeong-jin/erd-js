// SPEC-AREA-001 감사 F1·F2.
// F1: 탭 자리 맵(SubjectArea.positions)은 평범한 객체라 `positions[id]`가 Object.prototype의 상속 속성
//     (constructor·toString·__proto__ …)을 읽는다. 테이블 이름이 그런 키여도 왕복·그리기·명령이 자기 속성만 다뤄야 한다.
// F2: `.erd` `@apos` 읽기는 줄 수에 선형이어야 한다(줄마다 자리 맵을 다시 만들면 제곱).
import { describe, expect, it } from 'vitest';
import { insertIntoAreaCommand } from '../../src/editor/area-membership.js';
import { startDrag } from '../../src/interaction/drag.js';
import type { LayoutInput } from '../../src/layout/input.js';
import { areaRelayoutCommand } from '../../src/layout/store.js';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import { createStore } from '../../src/model/store.js';
import type { Position, Schema, SubjectArea, Table } from '../../src/model/types.js';
import { visiblePosition } from '../../src/render/area-position.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';

/** Object.prototype에 같은 이름이 있는 테이블 이름들(orders는 대조군) */
const NAMES = ['orders', 'constructor', 'toString', 'hasOwnProperty', '__proto__'] as const;

const table = (id: string, i: number): Table => ({
  id,
  physicalName: id,
  columns: [
    { id: `${id}.id`, physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
  ],
  position: { x: i * 300, y: 0 },
});

/** 탭 자리 맵(자기 속성만). Object.fromEntries는 `__proto__`도 자기 속성으로 만든다 */
const positionsFor = (ids: readonly string[]): Record<string, Position> =>
  Object.fromEntries(ids.map((id) => [id, { x: 40, y: 40 + NAMES.indexOf(id as never) * 200 }]));

/** 영역 a1 = 다섯 테이블 전부. positioned = 탭 자리를 줄 테이블 */
function protoSchema(positioned: readonly string[], tab = false): Schema {
  const area: SubjectArea = { id: 'a1', name: '영역', tableIds: [...NAMES] };
  if (positioned.length > 0) area.positions = positionsFor(positioned);
  return {
    version: 1,
    tables: NAMES.map(table),
    relationships: [],
    groups: [],
    subjectAreas: [area],
    ...(tab ? { view: { names: 'logical', notation: 'ie', subjectAreaId: 'a1' } } : {}),
  } as Schema;
}

/** 자리 맵의 자기 속성 목록과 프로토타입이 그대로인지 */
function ownView(positions: Record<string, Position> | undefined): {
  entries: [string, Position][];
  plainProto: boolean;
} {
  return {
    entries: Object.entries(positions ?? {}),
    plainProto: positions === undefined || Object.getPrototypeOf(positions) === Object.prototype,
  };
}

const areaOf = (s: Schema): SubjectArea => s.subjectAreas[0] as SubjectArea;

describe('SPEC-AREA-001 감사 F1 — 프로토타입 이름 테이블의 탭 자리 왕복', () => {
  it('.erd: 다섯 테이블 모두 탭 자리가 있으면 @apos 다섯 줄을 쓰고, 다시 읽으면 오류 없이 같은 자리다', () => {
    const schema = protoSchema(NAMES);
    const text = serializeErd(schema);
    expect(text.split('\n').filter((l) => l.startsWith('@apos '))).toHaveLength(5);
    const result = parseErd(text);
    expect(result.errors).toEqual([]);
    expect(ownView(areaOf(result.schema).positions)).toEqual(ownView(areaOf(schema).positions));
    expect(serializeErd(result.schema)).toBe(text);
  });

  it('.erd: orders만 탭 자리가 있으면 저장이 실패하지 않고, 읽은 자리 맵은 orders 하나뿐이다', () => {
    const schema = protoSchema(['orders']);
    const text = serializeErd(schema);
    expect(text.split('\n').filter((l) => l.startsWith('@apos '))).toEqual([
      '@apos a1 orders 40 40',
    ]);
    const result = parseErd(text);
    expect(result.errors).toEqual([]);
    expect(ownView(areaOf(result.schema).positions)).toEqual({
      entries: [['orders', { x: 40, y: 40 }]],
      plainProto: true,
    });
  });

  it('JSON: 프로토타입 이름 키의 탭 자리가 왕복하고, JSON 글의 "__proto__" 키도 자기 속성으로 남는다', () => {
    const schema = protoSchema(NAMES);
    const text = serializeJsonSchema(schema);
    expect(text).toContain('"__proto__"');
    const back = parseJsonSchema(text);
    expect(ownView(areaOf(back).positions)).toEqual(ownView(areaOf(schema).positions));
    expect(serializeJsonSchema(back)).toBe(text);
    // orders만 있는 맵도 저장·읽기가 된다
    const partial = parseJsonSchema(serializeJsonSchema(protoSchema(['orders'])));
    expect(ownView(areaOf(partial).positions).entries).toEqual([['orders', { x: 40, y: 40 }]]);
  });

  it('YAML: 프로토타입 이름 키의 탭 자리가 왕복한다', () => {
    const schema = protoSchema(NAMES);
    const text = serializeYamlSchema(schema);
    const back = parseYamlSchema(text);
    expect(ownView(areaOf(back).positions)).toEqual(ownView(areaOf(schema).positions));
    expect(serializeYamlSchema(back)).toBe(text);
  });

  it('그리기 자리: 탭 자리가 없는 constructor·toString·hasOwnProperty·__proto__는 바탕 자리를 쓴다', () => {
    const schema = protoSchema(['orders']);
    const area = areaOf(schema);
    for (const [i, id] of NAMES.entries()) {
      const at = visiblePosition(schema.tables[i] as Table, area);
      expect(at, id).toEqual(id === 'orders' ? { x: 40, y: 40 } : { x: i * 300, y: 0 });
    }
    // 탭 자리가 있으면 그 자리
    const full = protoSchema(NAMES);
    for (const [i, id] of NAMES.entries())
      expect(visiblePosition(full.tables[i] as Table, areaOf(full)), id).toEqual({
        x: 40,
        y: 40 + i * 200,
      });
  });
});

describe('SPEC-AREA-001 감사 F1 — 탭 자리 쓰기는 자기 속성으로', () => {
  it('넣기 규칙: __proto__·constructor를 영역에 넣으면 바탕 자리가 자기 속성 탭 자리로 든다', () => {
    const schema = protoSchema([]);
    areaOf(schema).tableIds = ['orders'];
    const command = insertIntoAreaCommand(schema, 'a1', ['__proto__', 'constructor']);
    expect(command?.type).toBe('updateSubjectArea');
    const positions = (command as { set: { positions: Record<string, Position> } }).set.positions;
    expect(ownView(positions)).toEqual({
      entries: [
        ['__proto__', { x: 1200, y: 0 }],
        ['constructor', { x: 300, y: 0 }],
      ],
      plainProto: true,
    });
    const store = createStore(schema);
    expect(store.execute(command as never).ok).toBe(true);
    const after = ownView(areaOf(store.getSchema()).positions);
    expect(after.plainProto).toBe(true);
    expect(Object.fromEntries(after.entries)).toEqual(
      Object.fromEntries([
        ['constructor', { x: 300, y: 0 }],
        ['__proto__', { x: 1200, y: 0 }],
      ]),
    );
  });

  it('다시 배치: areaRelayoutCommand가 __proto__ 테이블 자리를 자기 속성으로 쓴다', () => {
    const area = { id: 'a1', tableIds: [...NAMES] };
    const input = { ids: [...NAMES] } as unknown as LayoutInput;
    const xy = NAMES.flatMap((_, i) => [i * 10, i * 20]);
    const command = areaRelayoutCommand(input, xy, [0, 1, 2, 3, 4], area);
    const positions = (command as { set: { positions: Record<string, Position> } }).set.positions;
    expect(ownView(positions)).toEqual({
      entries: NAMES.map((id, i) => [id, { x: i * 10, y: i * 20 }]),
      plainProto: true,
    });
  });

  it('탭 끌기: __proto__·constructor를 끌면 탭 자리가 자기 속성으로 바뀌고 다른 키는 생기지 않는다', () => {
    const store = createStore(protoSchema(['orders'], true));
    const data = createRenderData(store.getSchema());
    syncStore(store, data, () => undefined);
    const session = startDrag(store, data, ['__proto__', 'constructor']);
    session.moveBy(5, 7);
    expect(session.commit()?.ok).toBe(true);
    const after = ownView(areaOf(store.getSchema()).positions);
    expect(after.plainProto).toBe(true);
    expect(Object.fromEntries(after.entries)).toEqual(
      Object.fromEntries([
        ['orders', { x: 40, y: 40 }],
        ['constructor', { x: 305, y: 7 }],
        ['__proto__', { x: 1205, y: 7 }],
      ]),
    );
  });
});

describe('SPEC-AREA-001 감사 F2 — @apos 읽기는 선형', () => {
  function aposText(n: number): string {
    const ids = Array.from({ length: n }, (_, i) => `t${i}`);
    return [
      'erd 1',
      ...ids.map((id) => `table ${id} {\n  id BIGINT [pk]\n}`),
      `area a1 "A" { ${ids.join(', ')} }`,
      '---',
      ...ids.map((id, i) => `@apos a1 ${id} ${i} 0`),
      '',
    ].join('\n');
  }

  /** 세 번 중 가장 빠른 시간. 한 번이 2초를 넘으면 이미 판정이 나므로 멈춘다 */
  function fastest(text: string): { ms: number; positioned: number } {
    let ms = Infinity;
    let positioned = 0;
    for (let k = 0; k < 3; k++) {
      const start = performance.now();
      const result = parseErd(text);
      ms = Math.min(ms, performance.now() - start);
      positioned = Object.keys(areaOf(result.schema).positions ?? {}).length;
      if (ms > 2000) break;
    }
    return { ms, positioned };
  }

  it('@apos 8,000줄 읽기 시간이 2,000줄의 9배 미만이다(제곱이면 약 16배)', () => {
    const small = fastest(aposText(2_000));
    const large = fastest(aposText(8_000));
    expect(small.positioned).toBe(2_000);
    expect(large.positioned).toBe(8_000);
    expect(large.ms / small.ms, `${large.ms.toFixed(1)}ms / ${small.ms.toFixed(1)}ms`).toBeLessThan(
      9,
    );
  }, 120_000);
});
