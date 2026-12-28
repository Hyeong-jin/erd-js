// AC-CORE-019 불러올 때 검사와 고리 위 연쇄 종료 (REQ-CORE-020, 015, design.md §6.2, §7),
// 그리고 테이블 ID 중복이 있는 스키마의 불러오기·편집 동작.
import { describe, expect, it } from 'vitest';
import {
  createStore,
  erdAdapter,
  jsonAdapter,
  loadSchema,
  serializeErd,
  serializeJsonSchema,
  validateSchema,
} from '../../src/model/index.js';
import type { LoadFinding, Schema } from '../../src/model/index.js';
import { CommandContext, IndexCache } from '../../src/model/commands/context.js';
import { runCommand } from '../../src/model/commands/handlers.js';
import { Draft, IdPositions } from '../../src/model/commands/ops.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';
import { yamlAdapter } from '../../src/yaml/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

/** (가) 일곱 가지 문제를 하나씩 담은 스키마 */
function caseA(): Schema {
  return schema(
    [
      // 식별 고리 P → Q → P
      table('P', [column('P', 'k', 'INT', pk)]),
      table('Q', [column('Q', 'k', 'INT', pk)]),
      // r1·r2 끝점
      table('T1', [column('T1', 'id', 'INT', pk)]),
      table('U1', [
        column('U1', 'id', 'INT', pk),
        column('U1', 'x_id', 'INT', { nullable: false }),
      ]),
      // r3: 타입 불일치
      table('T3', [column('T3', 'id', 'INT', pk)]),
      table('U3', [
        column('U3', 'id', 'INT', pk),
        column('U3', 't3_id', 'BIGINT', { nullable: false }),
      ]),
      // r4: 필수 관계인데 FK가 NULL 허용
      table('T4', [column('T4', 'id', 'INT', pk)]),
      table('U4', [
        column('U4', 'id', 'INT', pk),
        column('U4', 't4_id', 'INT', { nullable: true }),
      ]),
      // 물리명이 같은 테이블 두 개
      table('dup_1', [], { physicalName: 'dup' }),
      table('dup_2', [], { physicalName: 'dup' }),
      // r5: 자식 컬럼이 아닌 소유 ID
      table('T5', [column('T5', 'id', 'INT', pk)]),
      table('U5', [
        column('U5', 'id', 'INT', pk),
        column('U5', 't5_id', 'INT', { nullable: false }),
        column('U5', 'other', 'INT'),
      ]),
    ],
    [
      rel('P', ['P.k'], 'Q', ['Q.k'], { id: 'pq', identifying: true }),
      rel('Q', ['Q.k'], 'P', ['P.k'], { id: 'qp', identifying: true }),
      rel('ghost', ['ghost.id'], 'U1', ['U1.x_id'], { id: 'r1' }),
      rel('T1', ['T1.nope'], 'U1', ['U1.x_id'], { id: 'r2' }),
      rel('T3', ['T3.id'], 'U3', ['U3.t3_id'], { id: 'r3' }),
      rel('T4', ['T4.id'], 'U4', ['U4.t4_id'], { id: 'r4' }),
      rel('T5', ['T5.id'], 'U5', ['U5.t5_id'], { id: 'r5', ownedChildColumnIds: ['U5.other'] }),
    ],
  );
}

/** (나) 그 밖의 검사 항목이 없는 스키마에 참조 이상 넷과 테이블 ID 중복을 더한 스키마 */
function caseB(): Schema {
  return {
    ...schema([
      table('ta', [column('ta', 'id', 'INT', pk), column('ta', 'name', 'VARCHAR')]),
      table('tg', [column('tg', 'id', 'INT', pk)], { groupId: 'g_none' }),
      table('tix', [column('tix', 'id', 'INT', pk)], {
        indexes: [
          { id: 'ix1', name: 'ix1', columnIds: ['ta.name'] },
          { id: 'ix2', name: 'ix2', columnIds: ['tix.id', 'nowhere.col'] },
          { id: 'ix_ok', name: 'ix_ok', columnIds: ['tix.id'] },
        ],
      }),
      table('t_dup', [column('t_dup', 'id', 'INT', pk)], { physicalName: 'dup_a' }),
      table('t_dup', [column('t_dup', 'id', 'INT', pk)], { physicalName: 'dup_b' }),
    ]),
    groups: [{ id: 'g1', name: 'G' }],
    subjectAreas: [
      { id: 'a1', name: 'A', tableIds: ['ta', 't_none'] },
      { id: 'a_ok', name: 'OK', tableIds: ['ta', 'tg'] },
    ],
  };
}

function summary(findings: readonly LoadFinding[]): string[] {
  return findings.map((f) => `${f.code}:${f.severity}:${f.elementId}`);
}

describe('AC-CORE-019 불러올 때 검사 (REQ-CORE-020)', () => {
  it('(가) 불러오기는 성공하고 일곱 가지 항목이 문제 요소의 ID·분류와 함께 나온다', () => {
    const loaded = loadSchema(serializeJsonSchema(caseA()));
    expect(loaded.schema.tables).toHaveLength(12);
    expect(loaded.errors).toEqual([]);
    const f = loaded.findings;
    const byCode = (code: string) => f.filter((x) => x.code === code);

    expect(byCode('REL_MISSING_REF').map((x) => x.elementId)).toEqual(['r1', 'r2']);
    expect(byCode('FK_TYPE_MISMATCH').map((x) => x.elementId)).toEqual(['r3']);
    expect(byCode('FK_NULL_RULE').map((x) => x.elementId)).toEqual(['r4']);
    const cycles = byCode('IDENTIFYING_CYCLE');
    expect(cycles).toHaveLength(1);
    expect([...(cycles[0]?.relatedIds ?? [])].sort()).toEqual(['P', 'Q']);
    const dup = byCode('DUPLICATE_NAME');
    expect(dup).toHaveLength(1);
    expect(dup[0]?.relatedIds).toEqual(['dup_1', 'dup_2']);
    expect(byCode('OWNED_NOT_CHILD').map((x) => x.elementId)).toEqual(['r5']);
    expect(f).toHaveLength(7);

    for (const x of f) {
      const invalid = x.code === 'REL_MISSING_REF' || x.code === 'OWNED_NOT_CHILD';
      expect(x.severity).toBe(invalid ? 'invalid' : 'warning');
      expect(x.elementId.length).toBeGreaterThan(0);
      expect(x.message.length).toBeGreaterThan(0);
    }
  });

  it('(가) 이어서 P의 PK 타입 변경: 1초 안, 컬럼 타입 기본 변경은 컬럼마다 최대 한 번, Q의 FK가 새 타입', () => {
    const loaded = loadSchema(serializeJsonSchema(caseA()));
    // 트랜잭션의 기본 변경을 직접 보려고 저장소 내부의 명령 문맥으로 실행한다.
    const positions = new IdPositions();
    const ctx = new CommandContext(
      new Draft(loaded.schema, positions),
      positions,
      new IndexCache(),
    );
    const started = performance.now();
    runCommand(ctx, {
      type: 'updateColumn',
      tableId: 'P',
      columnId: 'P.k',
      set: { dataType: 'BIGINT' },
    });
    expect(performance.now() - started).toBeLessThan(1000);
    const typeOps = ctx.ops.filter((op) => op.type === 'set' && op.field === 'dataType');
    const perColumn = new Map<string, number>();
    for (const op of typeOps) {
      if (op.type !== 'set' || op.target.kind !== 'column') continue;
      perColumn.set(op.target.id, (perColumn.get(op.target.id) ?? 0) + 1);
    }
    expect([...perColumn.values()].every((n) => n <= 1)).toBe(true);
    expect(perColumn.get('Q.k')).toBe(1);
    expect(ctx.schema.tables.find((t) => t.id === 'Q')?.columns[0]?.dataType).toBe('BIGINT');

    // 저장소 경로로도 같은 결과이고 실행 취소 한 번에 돌아온다.
    const store = createStore(loaded.schema);
    expect(
      store.execute({
        type: 'updateColumn',
        tableId: 'P',
        columnId: 'P.k',
        set: { dataType: 'BIGINT' },
      }).ok,
    ).toBe(true);
    store.undo();
    expect(deepDiff(store.getSchema(), loaded.schema)).toEqual([]);
  });

  it('(나) 불러오기는 성공하고 정확히 5건, 모두 무효이며 문제 요소 ID를 담는다', () => {
    const loaded = loadSchema(serializeJsonSchema(caseB()));
    expect(loaded.schema.tables).toHaveLength(5);
    expect(summary(loaded.findings)).toEqual([
      'GROUP_MISSING_REF:invalid:tg',
      'AREA_MISSING_REF:invalid:a1',
      'INDEX_MISSING_REF:invalid:ix1',
      'INDEX_MISSING_REF:invalid:ix2',
      'DUPLICATE_TABLE_ID:invalid:t_dup',
    ]);
    const [group, area, ix1, ix2] = loaded.findings;
    expect(group?.relatedIds).toEqual(['g_none']);
    expect(area?.relatedIds).toEqual(['t_none']);
    expect(ix1?.tableId).toBe('tix');
    expect(ix1?.relatedIds).toEqual(['ta.name']);
    expect(ix2?.relatedIds).toEqual(['nowhere.col']);
  });

  it('검사 함수는 형식과 무관하다: 같은 스키마를 validateSchema로 직접 검사해도 같은 결과', () => {
    expect(summary(validateSchema(caseB()))).toEqual(
      summary(loadSchema(serializeJsonSchema(caseB())).findings),
    );
    expect(summary(validateSchema(caseA()))).toEqual(
      summary(loadSchema(serializeJsonSchema(caseA()), jsonAdapter).findings),
    );
  });

  it('erd 텍스트 불러오기: 문법 오류와 부분 결과, 그리고 검사 결과를 함께 돌려준다', () => {
    const text = [
      'erd 1',
      'table a {',
      '  id INT [pk]',
      '}',
      'table b {',
      '  id INT [pk]',
      '  a_id BIGINT [nn]',
      '  ??? broken',
      '}',
      'rel a(id) ||..o{ b(a_id)',
      '---',
      '',
    ].join('\n');
    const loaded = loadSchema(text, erdAdapter);
    expect(loaded.errors).toHaveLength(1);
    expect(loaded.errors[0]?.line).toBe(8);
    expect(loaded.schema.tables.map((t) => t.id)).toEqual(['a', 'b']);
    expect(summary(loaded.findings)).toEqual(['FK_TYPE_MISMATCH:warning:a(a.id)-b(b.a_id)']);
  });

  it('그 밖의 경우: 컬럼 물리명 중복은 무효, 식별 자기 참조는 고리, 같은 컬럼을 함께 쓰는 선택·필수 관계는 경고 없음', () => {
    const s = schema(
      [
        table('a', [
          column('a', 'id', 'INT', pk),
          { ...column('a', 'x', 'INT'), id: 'a.x1' },
          { ...column('a', 'x', 'INT'), id: 'a.x2' },
        ]),
        table('m', [column('m', 'id', 'INT', pk)]),
        table('o', [column('o', 'id', 'INT', pk)]),
        table('c', [column('c', 'id', 'INT', pk), column('c', 'k', 'INT', { nullable: false })]),
        table('n', [column('n', 'id', 'INT', pk), column('n', 'k', 'INT', { nullable: false })]),
      ],
      [
        rel('a', ['a.id'], 'a', ['a.id'], { id: 'self', identifying: true }),
        rel('m', ['m.id'], 'c', ['c.k'], { id: 'mand' }),
        rel('o', ['o.id'], 'c', ['c.k'], { id: 'opt', parentCardinality: 'zeroOrOne' }),
        // 선택 관계인데 NOT NULL이고 이를 설명하는 다른 관계가 없음
        rel('o', ['o.id'], 'n', ['n.k'], { id: 'opt2', parentCardinality: 'zeroOrOne' }),
      ],
    );
    expect(summary(validateSchema(s))).toEqual([
      'FK_NULL_RULE:warning:opt2',
      'IDENTIFYING_CYCLE:warning:a',
      'DUPLICATE_NAME:invalid:a.x1',
    ]);
    const dupColumn = validateSchema(s).find((f) => f.code === 'DUPLICATE_NAME');
    expect(dupColumn?.tableId).toBe('a');
    expect(dupColumn?.relatedIds).toEqual(['a.x1', 'a.x2']);
  });

  it('무작위 스키마 200개에서 검사는 던지지 않고 결과가 결정적이다', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = randomSchema(0x5a5a0000 + seed, { duplicateTableNames: true });
      const first = validateSchema(s);
      expect(validateSchema(s)).toEqual(first);
    }
  });
});

describe('테이블 ID 중복이 있는 스키마 (AC-CORE-019 (나) 후속)', () => {
  it('불러온 뒤 저장소를 만들고 편집·실행 취소·교체·직렬화가 상태를 깨뜨리지 않는다(앞의 테이블이 조회 대상)', () => {
    const loaded = loadSchema(serializeJsonSchema(caseB()));
    const store = createStore(loaded.schema);
    const result = store.execute({ type: 'updateTable', tableId: 't_dup', set: { color: 'red' } });
    expect(result.ok).toBe(true);
    const dups = store.getSchema().tables.filter((t) => t.id === 't_dup');
    expect(dups.map((t) => [t.physicalName, t.color])).toEqual([
      ['dup_a', 'red'],
      ['dup_b', undefined],
    ]);
    // 두 테이블 모두 JSON 왕복으로 보존된다.
    const again = loadSchema(serializeJsonSchema(store.getSchema()));
    expect(deepDiff(again.schema, store.getSchema())).toEqual([]);
    expect(summary(again.findings)).toContain('DUPLICATE_TABLE_ID:invalid:t_dup');
    expect(() => serializeErd(store.getSchema())).not.toThrow();

    // 지우면 앞의 테이블이 지워지고, 남은 테이블이 다음 조회 대상이 된다. 실행 취소로 둘 다 돌아온다.
    expect(store.execute({ type: 'removeTable', tableId: 't_dup' }).ok).toBe(true);
    expect(
      store
        .getSchema()
        .tables.filter((t) => t.id === 't_dup')
        .map((t) => t.physicalName),
    ).toEqual(['dup_b']);
    store.undo();
    store.undo();
    expect(deepDiff(store.getSchema(), loaded.schema)).toEqual([]);

    // 같은 스키마로 교체하면 아무것도 하지 않는다.
    expect(store.setSchema(loaded.schema)).toBeNull();
    // 같은 ID로 테이블을 더하는 명령은 거부된다.
    const add = store.execute({ type: 'addTable', table: table('t_dup', []) });
    expect(add.ok ? '' : add.reason.code).toBe('DUPLICATE_ID');
  });
});

describe('AC-CORE-001 경계 사례 — 유효하지 않은 스키마의 JSON·YAML 왕복 (acceptance.md §2, spec.md §5)', () => {
  it('(가)·(나) 입력 전체는 JSON → JSON, JSON → YAML → JSON 두 경로에서 원본과 깊은 비교로 같고, YAML로 불러온 검사 결과도 같다', () => {
    for (const original of [caseA(), caseB()]) {
      const viaJson = jsonAdapter.parse(serializeJsonSchema(original));
      expect(deepDiff(viaJson, original)).toEqual([]);
      const viaYaml = jsonAdapter.parse(
        serializeJsonSchema(yamlAdapter.parse(yamlAdapter.serialize(viaJson))),
      );
      expect(deepDiff(viaYaml, original)).toEqual([]);
      const loaded = loadSchema(yamlAdapter.serialize(original), yamlAdapter);
      expect(loaded.errors).toEqual([]);
      expect(summary(loaded.findings)).toEqual(summary(validateSchema(original)));
    }
  });
});

describe('관계 ID 중복과 컬럼 수 불일치 (E4)', () => {
  const tables = [
    table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT', pk)]),
    table('c', [
      column('c', 'id', 'INT', pk),
      column('c', 'a', 'INT', { nullable: false }),
      column('c', 'b', 'INT', { nullable: false }),
    ]),
  ];

  it('같은 ID의 관계가 둘 이상이면 REL_ID_DUPLICATE(무효) 한 건, 불러오기는 막지 않는다(쌍까지 같아 SPEC-REL-001 REL_DUPLICATE 경고도 한 건)', () => {
    const s = schema(tables, [
      rel('p', ['p.a', 'p.b'], 'c', ['c.a', 'c.b'], { id: 'r' }),
      rel('p', ['p.a', 'p.b'], 'c', ['c.a', 'c.b'], { id: 'r', ownedChildColumnIds: [] }),
      rel('p', ['p.a', 'p.b'], 'c', ['c.a', 'c.b'], { id: 'r', ownedChildColumnIds: [] }),
    ]);
    const loaded = loadSchema(serializeJsonSchema(s));
    expect(loaded.errors).toEqual([]);
    expect(loaded.schema.relationships).toHaveLength(3);
    expect(summary(loaded.findings)).toEqual([
      'REL_ID_DUPLICATE:invalid:r',
      'REL_DUPLICATE:warning:r',
    ]);
    expect(loaded.findings[0]).toMatchObject({ elementKind: 'relationship', relatedIds: ['r'] });
  });

  it('부모·자식 컬럼 수가 다르면 REL_COLUMN_COUNT(무효), 짝이 없는 컬럼 ID를 담는다', () => {
    const s = schema(tables, [
      rel('p', ['p.a', 'p.b'], 'c', ['c.a'], { id: 'short_child' }),
      rel('p', ['p.a'], 'c', ['c.a', 'c.b'], { id: 'short_parent' }),
    ]);
    const findings = loadSchema(serializeJsonSchema(s)).findings;
    expect(summary(findings)).toEqual([
      'REL_COLUMN_COUNT:invalid:short_child',
      'REL_COLUMN_COUNT:invalid:short_parent',
    ]);
    expect(findings.map((f) => f.relatedIds)).toEqual([['p.b'], ['c.b']]);
  });
});
