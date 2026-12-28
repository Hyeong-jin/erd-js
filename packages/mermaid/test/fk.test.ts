// AC-MMD-008 FK 컬럼 대응과 보장 (REQ-MMD-008, design.md §6.2~§6.5). M1은 메타데이터 없이 2단계(맞춤·짓기)만 돈다.
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd, validateSchema } from '@erd-js/core/model';
import type { Schema } from '@erd-js/core/model';
import { read, must } from './support.js';

const mmd = (...lines: string[]): string =>
  ['erDiagram', ...lines.map((l) => '    ' + l)].join('\n') + '\n';
const table = (s: Schema, id: string) => must(s.tables.find((t) => t.id === id));
const column = (s: Schema, id: string) =>
  s.tables.flatMap((t) => t.columns).find((c) => c.id === id);
const codes = (s: Schema) => validateSchema(s).map((f) => f.code);
const pair = (s: Schema, i: number) => [
  s.relationships[i]?.parentColumnIds,
  s.relationships[i]?.childColumnIds,
];
const SYNTHETIC = { 'erd-js:mermaid': { synthetic: true } };

/** (마) 보장: 짝, 검증, .erd 왕복 */
function expectGuarantees(s: Schema): void {
  expect(codes(s)).not.toContain('REL_MISSING_REF');
  expect(codes(s)).not.toContain('REL_COLUMN_COUNT');
  for (const r of s.relationships) {
    expect(r.parentColumnIds.length).toBeGreaterThanOrEqual(1);
    expect(r.childColumnIds.length).toBe(r.parentColumnIds.length);
  }
  const back = parseErd(serializeErd(s));
  expect(back.errors).toEqual([]);
  expect(back.schema.tables).toHaveLength(s.tables.length);
  expect(back.schema.relationships).toHaveLength(s.relationships.length);
}

describe('AC-MMD-008 FK 컬럼 대응', () => {
  it('(가) 속성 없는 그림: 부모 id와 자식 FK를 짓고 경고 1건', () => {
    const { schema: s, errors } = read(mmd('CUSTOMER ||--o{ ORDER : places'));
    const id = must(table(s, 'CUSTOMER').columns[0]);
    expect([id.physicalName, id.dataType, id.primaryKey, id.nullable, id.extra]).toEqual([
      'id',
      'int',
      true,
      false,
      SYNTHETIC,
    ]);
    const fk = must(table(s, 'ORDER').columns.find((c) => c.physicalName === 'CUSTOMER_id'));
    expect([fk.dataType, fk.extra]).toEqual(['int', SYNTHETIC]);
    expect(pair(s, 0)).toEqual([['CUSTOMER.id'], ['ORDER.CUSTOMER_id']]);
    const synth = errors.filter((e) => e.detail?.[0] === 'mermaid.synthesized-column');
    expect(synth).toHaveLength(1);
    expect(synth[0]?.detail).toEqual(['mermaid.synthesized-column', 'id', 'CUSTOMER_id']);
    expect([synth[0]?.line, synth[0]?.column]).toEqual([2, 5]);
    expect(validateSchema(s).filter((f) => f.code === 'FK_NULL_RULE')).toEqual([]);
    expectGuarantees(s);
  });

  it('(나) FK 표시 속성 하나: 맞춤 규칙 3, 지은 컬럼 없음', () => {
    const { schema: s, errors } = read(
      mmd(
        'ORDER {',
        '    int buyer FK',
        '}',
        'CUSTOMER {',
        '    int id PK',
        '}',
        'CUSTOMER ||--o{ ORDER : places',
      ),
    );
    expect(pair(s, 0)).toEqual([['CUSTOMER.id'], ['ORDER.buyer']]);
    expect(s.tables.flatMap((t) => t.columns).some((c) => c.extra !== undefined)).toBe(false);
    expect(errors.filter((e) => e.detail?.[0] === 'mermaid.synthesized-column')).toEqual([]);
    // 연결한 기존 컬럼은 소유하지 않는다
    expect(s.relationships[0]?.ownedChildColumnIds).toEqual([]);
    expectGuarantees(s);
  });

  it('(다) 복합 PK: 맞춤 규칙 2(<부모>_<컬럼>)', () => {
    const s = read(
      mmd(
        'ORDER {',
        '    int no PK',
        '    string region PK',
        '}',
        'LINE {',
        '    int ORDER_no FK',
        '    string ORDER_region FK',
        '}',
        'ORDER ||--|{ LINE : has',
      ),
    ).schema;
    expect(pair(s, 0)).toEqual([
      ['ORDER.no', 'ORDER.region'],
      ['LINE.ORDER_no', 'LINE.ORDER_region'],
    ]);
    expectGuarantees(s);
  });

  it('맞춤 규칙 1(부모 컬럼과 같은 이름, 대소문자 무시)', () => {
    const s = read(
      mmd(
        'C {',
        '    int id PK',
        '}',
        'O {',
        '    int ID FK',
        '    int other FK',
        '}',
        'C ||..o{ O : x',
      ),
    ).schema;
    expect(pair(s, 0)).toEqual([['C.id'], ['O.ID']]);
  });

  it('(라) 식별 관계: 지은 자식 FK가 PK·NOT NULL', () => {
    const s = read(mmd('ORDER ||--|{ ITEM : contains')).schema;
    const c = must(table(s, 'ITEM').columns.find((x) => x.physicalName === 'ORDER_id'));
    expect([c.primaryKey, c.nullable]).toEqual([true, false]);
    expectGuarantees(s);
  });

  it('비식별·선택 관계: 지은 자식 FK는 NULL 허용, PK 아님, 끝에 붙는다', () => {
    const s = read(
      mmd('P {', '    int id PK', '}', 'C {', '    int a', '}', 'P |o..o{ C : x'),
    ).schema;
    expect(table(s, 'C').columns.map((c) => [c.physicalName, c.primaryKey, c.nullable])).toEqual([
      ['a', false, true],
      ['P_id', false, true],
    ]);
  });

  it('(바) 타입이 다른 FK 표시 속성은 고르지 않고 새 컬럼을 짓는다', () => {
    const s = read(
      mmd(
        'ORDER {',
        '    string buyer FK',
        '}',
        'CUSTOMER {',
        '    int id PK',
        '}',
        'CUSTOMER ||--o{ ORDER : places',
      ),
    ).schema;
    expect(pair(s, 0)).toEqual([['CUSTOMER.id'], ['ORDER.CUSTOMER_id']]);
    expect(column(s, 'ORDER.buyer')).toMatchObject({ dataType: 'string' });
    expect(codes(s)).not.toContain('FK_TYPE_MISMATCH');
    expectGuarantees(s);
  });

  it('(사) 같은 부모를 두 번 참조: 둘째 관계는 새 컬럼(_2)', () => {
    const s = read(
      mmd(
        'CUSTOMER {',
        '    int id PK',
        '}',
        'ORDER {',
        '    int CUSTOMER_id FK',
        '}',
        'CUSTOMER ||--o{ ORDER : buys',
        'CUSTOMER ||--o{ ORDER : ships',
      ),
    ).schema;
    expect(s.relationships[0]?.childColumnIds).toEqual(['ORDER.CUSTOMER_id']);
    expect(s.relationships[1]?.childColumnIds).toEqual(['ORDER.CUSTOMER_id_2']);
    expect(column(s, 'ORDER.CUSTOMER_id_2')?.extra).toEqual(SYNTHETIC);
    expectGuarantees(s);
  });

  it('(아) plan-audit 2회차 N1 반례: 관계 순서와 상관없이 같은 결과', () => {
    const head = [
      'CUSTOMER {',
      '    int id PK',
      '}',
      'P2 {',
      '    int id PK',
      '}',
      'ORDER {',
      '    int P2_id FK',
      '    int y FK',
      '}',
    ];
    for (const rels of [
      ['CUSTOMER ||--o{ ORDER : a', 'P2 ||--o{ ORDER : b'],
      ['P2 ||--o{ ORDER : b', 'CUSTOMER ||--o{ ORDER : a'],
    ]) {
      const s = read(mmd(...head, ...rels)).schema;
      const byParent = (p: string) => must(s.relationships.find((r) => r.parentTableId === p));
      expect(byParent('CUSTOMER').childColumnIds).toEqual(['ORDER.CUSTOMER_id']);
      expect(column(s, 'ORDER.CUSTOMER_id')?.extra).toEqual(SYNTHETIC);
      expect(byParent('P2').childColumnIds).toEqual(['ORDER.P2_id']);
      expect(column(s, 'ORDER.y')?.extra).toBeUndefined();
      expectGuarantees(s);
    }
  });

  it('비식별 관계는 자식 PK 컬럼을 고르지 않는다(childKey)', () => {
    const s = read(
      mmd('P {', '    int id PK', '}', 'C {', '    int P_id PK, FK', '}', 'P ||..o{ C : x'),
    ).schema;
    expect(s.relationships[0]?.childColumnIds).toEqual(['C.P_id_2']);
  });

  it('자기 참조는 부모 컬럼 자신을 고르지 않는다(self)', () => {
    const s = read(mmd('E {', '    int id PK, FK', '}', 'E |o..o{ E : boss')).schema;
    expect(s.relationships[0]?.childColumnIds).toEqual(['E.parent_id']);
    expectGuarantees(s);
  });

  it('부모에 PK가 없으면 id를 한 번만 짓고 뒤의 관계가 함께 쓴다(이름 겹침은 id_2)', () => {
    const s = read(mmd('P {', '    string id', '}', 'P ||--o{ A : x', 'P ||--o{ B : y')).schema;
    expect(table(s, 'P').columns.map((c) => c.physicalName)).toEqual(['id_2', 'id']);
    expect(s.relationships.map((r) => r.parentColumnIds)).toEqual([['P.id_2'], ['P.id_2']]);
    expectGuarantees(s);
  });

  it('모든 관계의 ownedChildColumnIds는 정규형이다(전부 소유면 키 없음)', () => {
    const s = read(mmd('CUSTOMER ||--o{ ORDER : places')).schema;
    expect('ownedChildColumnIds' in must(s.relationships[0])).toBe(false);
  });
});
