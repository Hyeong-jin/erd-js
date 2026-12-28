// AC-MMD-012 메타데이터 (REQ-MMD-012, design.md §6.1, §8).
import { describe, expect, it } from 'vitest';
import type { Column, Schema, Table } from '@erd-js/core/model';
import { read, write, mmd, must } from './support.js';

const table = (s: Schema, id: string): Table => must(s.tables.find((t) => t.id === id));
const column = (t: Table, name: string): Column =>
  must(t.columns.find((c) => c.physicalName === name));
const kinds = (errors: readonly { detail?: readonly string[] }[]): string[] =>
  errors.map((e) => e.detail?.[0] ?? '');
/** 관계마다 [부모.컬럼…] → [자식.컬럼…] (컬럼은 이름으로) */
const pairs = (s: Schema): string[] =>
  s.relationships.map((r) => {
    const p = table(s, r.parentTableId);
    const c = table(s, r.childTableId);
    const name = (t: Table, id: string): string =>
      `${t.id}.${must(t.columns.find((x) => x.id === id)).physicalName}`;
    return `${r.parentColumnIds.map((id) => name(p, id)).join(',')} -> ${r.childColumnIds
      .map((id) => name(c, id))
      .join(',')}`;
  });
const synthetic = (c: Column): boolean => c.extra?.['erd-js:mermaid'] !== undefined;

describe('AC-MMD-012 (가) 위치·rel 줄 쓰기와 다시 읽기', () => {
  const base = read(
    mmd(
      'CUSTOMER {',
      '    int id PK',
      '}',
      'ORDER {',
      '    int CUSTOMER_id FK',
      '}',
      'ITEM',
      'TAG',
      'CUSTOMER ||--o{ ORDER : places',
      'ITEM ||--o{ TAG : has',
    ),
  ).schema;
  const positions = [
    { x: 120, y: 12.5 },
    { x: -30, y: 0 },
    { x: 1e21, y: 1 },
    { x: 1e-7, y: 2 },
  ];
  const s: Schema = {
    ...base,
    tables: base.tables.map((t, i) => ({ ...t, position: must(positions[i]) })),
  };
  const text = write(s);

  it('끝에 머리 줄, pos 넷, rel 둘(지은 컬럼은 +)', () => {
    expect(
      text.endsWith(
        [
          '    %% erd-js:meta 1',
          '    %% erd-js:pos "CUSTOMER" 120 12.5',
          '    %% erd-js:pos "ORDER" -30 0',
          '    %% erd-js:pos "ITEM" 1e+21 1',
          '    %% erd-js:pos "TAG" 1e-7 2',
          '    %% erd-js:rel 1 "CUSTOMER"("id") "ORDER"("CUSTOMER_id")',
          '    %% erd-js:rel 2 "ITEM"(+"id") "TAG"(+"ITEM_id")',
          '',
        ].join('\n'),
      ),
    ).toBe(true);
  });

  it('다시 읽으면 위치가 ===로 같고 짝과 지은 컬럼이 그대로다', () => {
    const back = read(text);
    expect(back.errors).toEqual([]);
    back.schema.tables.forEach((t, i) => {
      expect(Object.is(t.position?.x, positions[i]?.x)).toBe(true);
      expect(Object.is(t.position?.y, positions[i]?.y)).toBe(true);
    });
    expect(pairs(back.schema)).toEqual(pairs(s));
    expect(pairs(back.schema)).toEqual([
      'CUSTOMER.id -> ORDER.CUSTOMER_id',
      'ITEM.id -> TAG.ITEM_id',
    ]);
    expect(synthetic(column(table(back.schema, 'ITEM'), 'id'))).toBe(true);
    expect(synthetic(column(table(back.schema, 'TAG'), 'ITEM_id'))).toBe(true);
    expect(synthetic(column(table(back.schema, 'ORDER'), 'CUSTOMER_id'))).toBe(false);
    expect(back.schema.tables.map((t) => t.columns)).toEqual(s.tables.map((t) => t.columns));
  });
});

describe('AC-MMD-012 (나) 망가진 메타데이터 줄', () => {
  const doc = (...meta: string[]): string =>
    mmd('B {', '    int id PK', '}', 'C', 'B ||--o{ C : r', ...meta);

  it('머리 버전 2: meta-version 1건, 위치 없음', () => {
    const { schema, errors } = read(doc('%% erd-js:meta 2', '%% erd-js:pos "B" 1 2'));
    expect(kinds(errors)).toEqual(['mermaid.synthesized-column', 'mermaid.meta-version']);
    expect(must(errors[1]).detail).toEqual(['mermaid.meta-version', '2']);
    expect(schema.tables.every((t) => t.position === undefined)).toBe(true);
  });

  it('숫자 아닌 좌표와 모르는 종류: meta-syntax, 그 줄만 무시', () => {
    for (const bad of ['%% erd-js:pos "B" x 2', '%% erd-js:color "B" red']) {
      const { schema, errors } = read(
        doc(
          '%% erd-js:meta 1',
          bad,
          '%% erd-js:pos "C" 3 4',
          '%% erd-js:rel 1 "B"("id") "C"(+"B_id")',
        ),
      );
      expect(kinds(errors)).toEqual(['mermaid.meta-syntax']);
      expect(table(schema, 'B').position).toBeUndefined();
      expect(table(schema, 'C').position).toEqual({ x: 3, y: 4 });
    }
  });

  it('없는 엔티티, 다른 순번, 두 번째 pos, 이미 있는 이름의 + 컬럼: meta-mismatch 1건씩', () => {
    const cases: [string[], string][] = [
      [['%% erd-js:pos "Z" 1 2'], 'pos'],
      [['%% erd-js:rel 2 "B"("id") "C"(+"B_id")'], 'rel'],
      [['%% erd-js:pos "B" 1 2', '%% erd-js:pos "B" 5 6'], 'pos2'],
    ];
    for (const [lines, label] of cases) {
      const { schema, errors } = read(doc('%% erd-js:meta 1', ...lines));
      expect(
        kinds(errors).filter((k) => k.startsWith('mermaid.meta')),
        label,
      ).toEqual(['mermaid.meta-mismatch']);
      // 어긋난 rel 줄의 관계는 맞춤·짓기로 이어진다
      expect(pairs(schema)).toEqual(['B.id -> C.B_id']);
      if (label === 'pos2') expect(table(schema, 'B').position).toEqual({ x: 1, y: 2 });
    }
    const own = read(
      mmd(
        'B {',
        '    int id PK',
        '}',
        'C {',
        '    int B_id',
        '}',
        'B ||--o{ C : r',
        '%% erd-js:meta 1',
        '%% erd-js:rel 1 "B"("id") "C"(+"B_id")',
      ),
    );
    expect(kinds(own.errors)).toEqual(['mermaid.meta-mismatch']);
    // 글에 적힌 속성은 지우거나 바꾸지 않는다(core 규칙이 같은 이름·타입 컬럼에 잇는다)
    const c = table(own.schema, 'C');
    expect(c.columns.map((x) => [x.physicalName, synthetic(x)])).toEqual([['B_id', false]]);
    expect(pairs(own.schema)).toEqual(['B.id -> C.B_id']);
  });

  it('머리 줄이 없으면 이슈 0건, 위치 없음', () => {
    const { schema, errors } = read(mmd('B {', '    int id PK', '}', 'B', '%% erd-js:pos "B" 1 2'));
    expect(errors).toEqual([]);
    expect(table(schema, 'B').position).toBeUndefined();
  });

  it('고리: n=1 줄에 cyclic 1건, B.x는 int 뿌리 키, 두 줄 모두 적용', () => {
    const text = mmd(
      'B',
      'C',
      'B ||--o{ C : a',
      'C ||--o{ B : b',
      '%% erd-js:meta 1',
      '%% erd-js:rel 1 "B"(+"x") "C"(+"y")',
      '%% erd-js:rel 2 "C"(+"y") "B"(+"x")',
    );
    const first = read(text);
    const meta = first.errors.filter((e) => e.detail?.[0] === 'mermaid.meta-mismatch');
    expect(meta).toHaveLength(1);
    expect(must(meta[0]).line).toBe(7);
    expect(must(meta[0]).message).toMatch(/cyclic/);
    expect(kinds(first.errors)).toEqual(['mermaid.meta-mismatch']);
    expect(column(table(first.schema, 'B'), 'x').dataType).toBe('int');
    expect(pairs(first.schema)).toEqual(['B.x -> C.y', 'C.y -> B.x']);
    expect(read(text)).toEqual(first);
  });

  it('모순: 뒤에 오는 줄이 contradicting 1건, 그 관계는 짓기로 이어진다', () => {
    const { schema, errors } = read(
      mmd(
        'P {',
        '    int id PK',
        '}',
        'Q {',
        '    string id PK',
        '}',
        'D',
        'P ||--o{ D : a',
        'Q ||--o{ D : b',
        '%% erd-js:meta 1',
        '%% erd-js:rel 1 "P"("id") "D"(+"k")',
        '%% erd-js:rel 2 "Q"("id") "D"(+"k")',
      ),
    );
    const meta = errors.filter((e) => e.detail?.[0] === 'mermaid.meta-mismatch');
    expect(meta).toHaveLength(1);
    expect(must(meta[0]).line).toBe(13);
    expect(must(meta[0]).message).toMatch(/contradicting/);
    expect(pairs(schema)).toEqual(['P.id -> D.k', 'Q.id -> D.Q_id']);
    expect(column(table(schema, 'D'), 'k').dataType).toBe('int');
    expect(column(table(schema, 'P'), 'id').dataType).toBe('int');
  });

  it('모순 줄 뒤에 맞는 줄이 더 있어도 모순 줄만 무시하고 뒤 줄은 적용한다', () => {
    const { schema, errors } = read(
      mmd(
        'P {',
        '    int id PK',
        '}',
        'Q {',
        '    string id PK',
        '}',
        'D',
        'E',
        'P ||--o{ D : a',
        'Q ||--o{ D : b',
        'P ||--o{ E : c',
        '%% erd-js:meta 1',
        '%% erd-js:rel 1 "P"("id") "D"(+"k")',
        '%% erd-js:rel 2 "Q"("id") "D"(+"k")',
        '%% erd-js:rel 3 "P"("id") "E"(+"q")',
      ),
    );
    const meta = errors.filter((e) => e.detail?.[0] === 'mermaid.meta-mismatch');
    expect(meta).toHaveLength(1);
    expect(must(meta[0]).line).toBe(15);
    expect(must(meta[0]).message).toMatch(/contradicting/);
    expect(table(schema, 'E').columns.map((c) => c.physicalName)).toEqual(['q']);
    expect(pairs(schema)).toEqual(['P.id -> D.k', 'Q.id -> D.Q_id', 'P.id -> E.q']);
  });
});

describe('메타데이터 어긋남의 나머지 경우(design.md §6.1·§5.1·§8.2)', () => {
  const messages = (errors: readonly { detail?: readonly string[]; message: string }[]): string[] =>
    errors.filter((e) => e.detail?.[0] === 'mermaid.meta-mismatch').map((e) => e.message);

  it('만드는 줄이 모두 어긋나면 producer failed, 고리의 첫 줄이 모순이면 contradicting', () => {
    const { schema, errors } = read(
      mmd(
        'P {',
        '    string id PK',
        '}',
        'B',
        'C',
        'P ||--o{ C : p',
        'B ||--o{ C : b',
        'C ||--o{ B : c',
        '%% erd-js:meta 1',
        '%% erd-js:rel 1 "P"("id") "C"(+"z")',
        '%% erd-js:rel 2 "B"(+"x", +"x2") "C"(+"z", +"w")',
        '%% erd-js:rel 3 "C"(+"w") "B"(+"x")',
      ),
    );
    const found = messages(errors);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(/contradicting/);
    expect(found[1]).toMatch(/producer failed/);
    // 어긋난 두 관계도 맞춤·짓기로 짝을 가진다
    for (const r of schema.relationships) expect(r.childColumnIds.length).toBeGreaterThan(0);
    expect(column(table(schema, 'C'), 'z').dataType).toBe('string');
  });

  it('junction 줄: 다대다가 아닌 순번과 두 번째 줄은 어긋남, 처음 맞는 줄의 이름을 쓴다', () => {
    const { schema, errors } = read(
      mmd(
        'A }o--o{ B : x',
        'A ||--o{ C : y',
        '%% erd-js:meta 1',
        '%% erd-js:junction 1 "AB"',
        '%% erd-js:junction 1 "AB2"',
        '%% erd-js:junction 2 "AC"',
      ),
    );
    expect(messages(errors)).toHaveLength(2);
    expect(schema.tables.map((t) => t.id)).toContain('AB');
    expect(schema.tables.map((t) => t.id)).not.toContain('AB2');
  });

  it('두 번째 머리 줄은 어긋남, 그 뒤 줄은 그대로 읽는다', () => {
    const { schema, errors } = read(
      mmd('A', '%% erd-js:meta 1', '%% erd-js:meta 1', '%% erd-js:pos "A" 1 2'),
    );
    expect(messages(errors)).toHaveLength(1);
    expect(table(schema, 'A').position).toEqual({ x: 1, y: 2 });
  });

  it('rel 줄 모양 어긋남: 이름 다름, 컬럼 수 다름, 같은 이름 두 번, 없는 컬럼, 두 번째 줄', () => {
    for (const line of [
      '%% erd-js:rel 1 "C"("id") "B"(+"B_id")',
      '%% erd-js:rel 1 "B"("id") "C"(+"a", +"b")',
      '%% erd-js:rel 1 "B"("id", "id") "C"(+"a", +"b")',
      '%% erd-js:rel 1 "B"("nope") "C"(+"B_id")',
    ]) {
      const { schema, errors } = read(
        mmd('B {', '    int id PK', '}', 'C', 'B ||--o{ C : r', '%% erd-js:meta 1', line),
      );
      expect(messages(errors), line).toHaveLength(1);
      expect(pairs(schema)).toEqual(['B.id -> C.B_id']);
    }
    const twice = read(
      mmd(
        'B {',
        '    int id PK',
        '}',
        'C',
        'B ||--o{ C : r',
        '%% erd-js:meta 1',
        '%% erd-js:rel 1 "B"("id") "C"(+"k")',
        '%% erd-js:rel 1 "B"("id") "C"(+"j")',
      ),
    );
    expect(messages(twice.errors)).toHaveLength(1);
    expect(pairs(twice.schema)).toEqual(['B.id -> C.k']);
  });
});

describe('AC-MMD-012 (다) 다이아몬드(통합 컬럼)', () => {
  const diamonds: [string, string][] = [
    ['① 식별', 'B ||--o{ D : c'],
    ['② 식별·비식별 섞음', 'B ||..o{ D : c'],
  ];
  it.each(diamonds)('%s: D.A_id 하나, 두 줄 모두 +"A_id", 고정점', (label, bd) => {
    const text = mmd('A ||--|{ B : a', 'A ||--|{ C : b', bd, 'C ||--o{ D : d');
    const r0 = read(text).schema;
    const d0 = table(r0, 'D');
    expect(d0.columns.filter((c) => c.physicalName === 'A_id')).toHaveLength(1);
    expect(pairs(r0).slice(2)).toEqual(['B.A_id -> D.A_id', 'C.A_id -> D.A_id']);
    const first = write(r0);
    expect(first).toContain('%% erd-js:rel 3 "B"(+"A_id") "D"(+"A_id")');
    expect(first).toContain('%% erd-js:rel 4 "C"(+"A_id") "D"(+"A_id")');
    const back = read(first);
    expect(back.errors).toEqual([]);
    const d1 = table(back.schema, 'D');
    expect(d1.columns.filter((c) => c.physicalName === 'A_id')).toHaveLength(1);
    expect(write(back.schema)).toBe(first);
    if (label.startsWith('②')) {
      for (const d of [d0, d1]) {
        expect(column(d, 'A_id').primaryKey).toBe(true);
        expect(column(d, 'A_id').nullable).toBe(false);
      }
      expect(d1.columns.map((c) => c.physicalName)).toEqual(d0.columns.map((c) => c.physicalName));
    }
  });
});
