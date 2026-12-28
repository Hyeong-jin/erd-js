// SPEC-REL-001 M1a 작업 6 — 새 검증 경고 (REQ-REL-003, design.md §5, AC-REL-003, AC-REL-001 (바) 경고 부분).
// REL_ACTION_UNSUPPORTED(⑤)는 참조 동작 표를 core로 옮긴 M1b 작업 7에서 더했다(세부는 actions.test.ts).
import { describe, expect, it } from 'vitest';
import {
  createStore,
  loadSchema,
  serializeJsonSchema,
  validateSchema,
} from '../../src/model/index.js';
import type { Command, Relationship, Schema } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 이 SPEC이 더한 경고 코드 */
const NEW_CODES = [
  'REL_DUPLICATE',
  'REL_SET_NULL_NOT_NULL',
  'REL_CONSTRAINT_DUPLICATE',
  'REL_CONSTRAINT_LENGTH',
  'REL_ACTION_UNSUPPORTED',
  'REL_ROUTE_INVALID',
  'FK_LINKED_NULL_MISMATCH',
];

function newFindings(s: Schema): [string, string][] {
  return validateSchema(s)
    .filter((f) => NEW_CODES.includes(f.code))
    .map((f) => [f.code, f.elementId]);
}

/** 부모 p, 자식 c·d·e. 관계마다 자식 테이블의 NOT NULL 컬럼 하나를 소유한다 */
function base(rels: Relationship[], target?: string): Schema {
  const s = schema(
    [
      table('p', [column('p', 'id', 'INT', pk)]),
      ...['c', 'd', 'e'].map((t) =>
        table(t, [
          column(t, 'cid', 'INT', pk),
          column(t, 'a', 'INT', { nullable: false }),
          column(t, 'b', 'INT', { nullable: false }),
        ]),
      ),
    ],
    rels,
  );
  return target === undefined ? s : { ...s, target };
}

const r = (
  id: string,
  child: string,
  col: string,
  extra: Partial<Relationship> = {},
): Relationship => rel('p', ['p.id'], child, [`${child}.${col}`], { id, ...extra });

describe('AC-REL-003 검증 경고 — 스키마마다 괄호 안 코드가 정확히 한 건, 다른 새 코드 0건, 불러오기 성공', () => {
  const cases: [string, Schema, string, string][] = [
    [
      '① 같은 쌍의 관계 두 개',
      base([r('r1', 'c', 'a'), r('r2', 'c', 'a', { ownedChildColumnIds: [] })]),
      'REL_DUPLICATE',
      'r1',
    ],
    [
      '② set null + NOT NULL FK',
      base([r('r1', 'c', 'a', { onDelete: 'set null' })]),
      'REL_SET_NULL_NOT_NULL',
      'r1',
    ],
    [
      '③ postgresql: 같은 자식 테이블의 fk_x 둘(경고), 다른 자식 테이블의 fk_y 둘(문제 아님)',
      base(
        [
          r('r1', 'c', 'a', { constraintName: 'fk_x' }),
          r('r2', 'c', 'b', { constraintName: 'FK_X' }),
          r('r3', 'd', 'a', { constraintName: 'fk_y' }),
          r('r4', 'e', 'a', { constraintName: 'fk_y' }),
        ],
        'postgresql',
      ),
      'REL_CONSTRAINT_DUPLICATE',
      'r1',
    ],
    [
      '④ postgresql 64바이트 이름',
      base([r('r1', 'c', 'a', { constraintName: 'k'.repeat(64) })], 'postgresql'),
      'REL_CONSTRAINT_LENGTH',
      'r1',
    ],
    [
      '⑤ mssql + onDelete RESTRICT',
      base([r('r1', 'c', 'a', { onDelete: 'RESTRICT' })], 'mssql'),
      'REL_ACTION_UNSUPPORTED',
      'r1',
    ],
    [
      '⑥ parentSide top',
      base([r('r1', 'c', 'a', { route: { parentSide: 'top' } })]),
      'REL_ROUTE_INVALID',
      'r1',
    ],
    [
      '⑦ laneOffset -3',
      base([r('r1', 'c', 'a', { route: { laneOffset: -3 } })]),
      'REL_ROUTE_INVALID',
      'r1',
    ],
  ];
  for (const [label, s, code, id] of cases) {
    it(label, () => {
      expect(newFindings(s)).toEqual([[code, id]]);
      const finding = validateSchema(s).find((f) => f.code === code);
      expect(finding?.severity).toBe('warning');
      const loaded = loadSchema(serializeJsonSchema(s));
      expect(loaded.findings.filter((f) => f.code === code)).toHaveLength(1);
    });
  }

  it('⑨ 조건이 하나도 없는 스키마는 새 코드 0건', () => {
    const s = base(
      [
        r('r1', 'c', 'a', {
          onDelete: 'CASCADE',
          constraintName: 'fk_c_p',
          route: { parentSide: 'left', childSide: 'right', laneOffset: 1e6 },
        }),
        r('r2', 'd', 'a', { constraintName: 'fk_d_p' }),
      ],
      'postgresql',
    );
    expect(newFindings(s)).toEqual([]);
  });
});

describe('경고 세부 (design.md §5)', () => {
  it('제약 이름 범위: mysql·oracle·mssql·지정 안 함은 스키마 전체, postgresql·sqlite는 자식 테이블(대소문자 무시)', () => {
    const rels = [
      r('r1', 'd', 'a', { constraintName: 'fk_y' }),
      r('r2', 'e', 'a', { constraintName: 'FK_Y' }),
    ];
    for (const target of ['mysql', 'oracle', 'mssql', undefined, 'mariadb']) {
      const found = validateSchema(base(rels, target)).filter(
        (f) => f.code === 'REL_CONSTRAINT_DUPLICATE',
      );
      expect([String(target), found.map((f) => [f.elementId, f.relatedIds])]).toEqual([
        String(target),
        [['r1', ['r1', 'r2']]],
      ]);
    }
    for (const target of ['postgresql', 'sqlite']) {
      expect(newFindings(base(rels, target))).toEqual([]);
    }
  });

  it('제약 이름 길이: oracle 128바이트, postgresql 63바이트, mysql 64자, mssql 128자, sqlite·지정 안 함은 검사 안 함', () => {
    const at = (name: string, target?: string): number =>
      validateSchema(base([r('r1', 'c', 'a', { constraintName: name })], target)).filter(
        (f) => f.code === 'REL_CONSTRAINT_LENGTH',
      ).length;
    expect([at('k'.repeat(63), 'postgresql'), at('가'.repeat(21), 'postgresql')]).toEqual([0, 0]);
    expect(at('가'.repeat(22), 'postgresql')).toBe(1); // 66바이트
    expect([at('k'.repeat(128), 'oracle'), at('가'.repeat(43), 'oracle')]).toEqual([0, 1]);
    expect([at('가'.repeat(64), 'mysql'), at('가'.repeat(65), 'mysql')]).toEqual([0, 1]);
    expect([at('가'.repeat(128), 'mssql'), at('k'.repeat(129), 'mssql')]).toEqual([0, 1]);
    expect([at('k'.repeat(500), 'sqlite'), at('k'.repeat(500))]).toEqual([0, 0]);
  });

  it('SET NULL 판정은 공백·대소문자를 무시하고 onUpdate도 본다. NULL 허용 FK면 경고 없음', () => {
    expect(newFindings(base([r('r1', 'c', 'a', { onUpdate: ' Set   Null ' })]))).toEqual([
      ['REL_SET_NULL_NOT_NULL', 'r1'],
    ]);
    const s = base([r('r1', 'c', 'a', { onDelete: 'SET NULL', parentCardinality: 'zeroOrOne' })]);
    ((s.tables[1] as Schema['tables'][number]).columns[1] as { nullable: boolean }).nullable = true;
    expect(newFindings(s)).toEqual([]);
  });

  it('경로 값: 옆면이 left·right가 아니거나 laneOffset이 0 이하·유한수 아님이면 한 관계에 한 건', () => {
    const s = base([
      r('r1', 'c', 'a', { route: { parentSide: 'top', childSide: 'bottom', laneOffset: 0 } }),
      r('r2', 'd', 'a', { route: { childSide: 'left', laneOffset: 0.5 } }),
    ]);
    expect(newFindings(s)).toEqual([['REL_ROUTE_INVALID', 'r1']]);
  });

  it('경로 값: 꺾임이 넷인 고정값은 자식 쪽 거리가 0보다 크고, 가운데 줄은 음수도 된다', () => {
    const route = { parentSide: 'left', childSide: 'right', laneOffset: 9 };
    const s = base([
      r('r1', 'c', 'a', { route: { ...route, crossOffset: -40, childLaneOffset: 5 } }),
      r('r2', 'd', 'a', { route: { ...route, crossOffset: 40, childLaneOffset: -5 } }),
    ]);
    expect(newFindings(s)).toEqual([['REL_ROUTE_INVALID', 'r2']]);
  });

  // 사례 4 개정(사용자 결정 2026-11-18): 규칙으로 만든 두 번째 관계는 새 소유 컬럼 c.p1_id_2를 가져 쌍이 달라 경고가 없다.
  // 같은 쌍은 자식 컬럼을 c.p1_id로 골라 만들 때 생기고 REL_DUPLICATE 한 건이다
  it('AC-REL-001 (바): 규칙으로 만든 두 번째 관계는 REL_DUPLICATE가 없고, 같은 자식 컬럼을 고르면 한 건', () => {
    const store = createStore(
      schema([
        table('p1', [column('p1', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk)]),
      ]),
    );
    const add: Command = {
      type: 'addRelationship',
      relationship: {
        parentTableId: 'p1',
        childTableId: 'c',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    };
    const duplicates = (): string[][] =>
      validateSchema(store.getSchema())
        .filter((f) => f.code === 'REL_DUPLICATE')
        .map((f) => [...(f.relatedIds ?? [])]);
    expect(store.execute(add).ok).toBe(true);
    expect(store.execute(add).ok).toBe(true);
    expect(store.getSchema().relationships.map((x) => x.childColumnIds)).toEqual([
      ['c.p1_id'],
      ['c.p1_id_2'],
    ]);
    expect(duplicates()).toEqual([]);
    const same: Command = {
      type: 'addRelationship',
      relationship: { ...add.relationship, childColumnIds: ['c.p1_id'] },
    };
    expect(store.execute(same).ok).toBe(true);
    const ids = store.getSchema().relationships.map((x) => x.id);
    expect(duplicates()).toEqual([[ids[0], ids[2]]]);
  });
});
