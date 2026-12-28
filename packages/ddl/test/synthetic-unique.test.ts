// SPEC-REL-001 M1b 작업 8 — 1:1 합성 UNIQUE, 가져오기 흡수, FK = 자식 PK 추론 (REQ-REL-025, 결정 D2·D5·D6, design.md §8.2, AC-REL-025).
// 묶음 = (자식 테이블, FK 컬럼 집합). 이름 = uq_<자식>_<정렬한 FK 이름>, 한도·겹침이면 잘라서 _ + FNV-1a 32비트 8자.
// 이름은 그 DB 식별자 쓰기 규칙을 거친 이름(Oracle은 큰따옴표를 뺀 이름)으로 계산한다(S7).
import type { DatabaseId, FormatAdapter, Relationship, Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as adapters from '../src/index.js';
import { col, pk, rel, schema, table } from './support/build.js';

const DBS: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];
const WARN = '-- erd-js: ';
const adapterOf = (db: DatabaseId): FormatAdapter => {
  const adapter = Object.values(adapters).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(`no adapter for ${db}`);
  return adapter;
};
const strip = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !line.startsWith(WARN))
    .join('\n');
function roundTrip(s: Schema, db: DatabaseId): { e1: string; e2: string; parsed: Schema } {
  const adapter = adapterOf(db);
  const e1 = adapter.serialize(s);
  const parsed = adapter.parse(e1);
  return { e1, e2: adapter.serialize(parsed), parsed };
}
/** 시험 쪽 FNV-1a 32비트(UTF-8 바이트), 16진 소문자 8자 */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of Buffer.from(text, 'utf8')) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
/** 합성 UNIQUE 이름(uq_로 시작하는 UNIQUE 제약·고유 인덱스 이름, 따옴표를 뗀 이름) 목록 */
function uniqueNames(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const m = /(?:CONSTRAINT|INDEX) (\S+) (?:UNIQUE|ON) /.exec(line);
    const name = m?.[1]?.replace(/^[[`"]|[\]`"]$/g, '');
    if (name !== undefined && name.toLowerCase().startsWith('uq_')) out.push(name);
  }
  return out;
}
/** 줄 목록에서 target의 바로 앞 줄 */
function lineBefore(text: string, target: string): string | undefined {
  const lines = text.split('\n');
  const at = lines.indexOf(target);
  return at > 0 ? lines[at - 1] : undefined;
}
const relOf = (s: Schema, child: string): Relationship[] =>
  s.relationships.filter((r) => r.childTableId === child);
const tableOf = (s: Schema, name: string) => s.tables.find((t) => t.physicalName === name);
/** 흡수된 UNIQUE가 남긴 것이 없는지: 자식 테이블의 unique 플래그·고유 인덱스 수 */
const leftovers = (s: Schema, name: string): number => {
  const t = tableOf(s, name);
  return (
    (t?.columns.filter((c) => c.unique === true).length ?? 0) +
    (t?.indexes?.filter((ix) => ix.unique === true).length ?? 0)
  );
};

/** S1: ① one·NOT NULL, ② zeroOrOne·NULL 허용, ③ 식별 FK = 자식 PK(zeroOrMany), ④ 사용자 고유 인덱스 ix_k4 */
function s1(): Schema {
  return schema(
    [
      table('p', [pk('id', 'INTEGER')]),
      table('k1', [pk('id', 'INTEGER'), col('p_id', 'INTEGER', { nullable: false })]),
      table('k2', [pk('id', 'INTEGER'), col('p_id', 'INTEGER')]),
      table('sub', [pk('p_id', 'INTEGER')]),
      table('k4', [pk('id', 'INTEGER'), col('p_id', 'INTEGER', { nullable: false })], {
        indexes: [{ name: 'ix_k4', columnIds: ['p_id'], unique: true }],
      }),
    ],
    [
      rel('p', ['id'], 'k1', ['p_id'], { childCardinality: 'one' }),
      rel('p', ['id'], 'k2', ['p_id'], {
        childCardinality: 'zeroOrOne',
        parentCardinality: 'zeroOrOne',
      }),
      rel('p', ['id'], 'sub', ['p_id'], { identifying: true }),
      rel('p', ['id'], 'k4', ['p_id'], { childCardinality: 'zeroOrOne' }),
    ],
  );
}

type Card = Relationship['childCardinality'];

/** 부모 m(x, y PK), 자식 child(id PK + NOT NULL 컬럼들)과 2컬럼 관계들 */
function twoColumn(
  child: string,
  columns: readonly string[],
  pairs: readonly [string, string][],
  cards: readonly Card[],
): Schema {
  return schema(
    [
      table('m', [pk('x', 'INTEGER'), pk('y', 'INTEGER')]),
      table(child, [
        pk('id', 'INTEGER'),
        ...columns.map((c) => col(c, 'INTEGER', { nullable: false })),
      ]),
    ],
    pairs.map(([a, b], i) =>
      rel('m', ['x', 'y'], child, [a, b], { childCardinality: cards[i] ?? 'one' }),
    ),
  );
}

/** 부모 p와 1:1 자식 테이블들(자식마다 NOT NULL FK 컬럼 하나) */
function oneToOne(children: readonly [string, string][]): Schema {
  return schema(
    [
      table('p', [pk('id', 'INTEGER')]),
      ...children.map(([t, c]) =>
        table(t, [pk('id', 'INTEGER'), col(c, 'INTEGER', { nullable: false })]),
      ),
    ],
    children.map(([t, c]) => rel('p', ['id'], t, [c], { childCardinality: 'one' })),
  );
}

/** S6: 같은 자식 t6·같은 FK 컬럼 r, R0 zeroOrMany(m1) → R1 zeroOrOne(m2). swap이면 S6′ */
function s6(swap: boolean): Schema {
  const r0 = rel('m1', ['id'], 't6', ['r']);
  const r1 = rel('m2', ['id'], 't6', ['r'], { childCardinality: 'zeroOrOne' });
  return schema(
    [
      table('m1', [pk('id', 'INTEGER')]),
      table('m2', [pk('id', 'INTEGER')]),
      table('t6', [pk('id', 'INTEGER'), col('r', 'INTEGER', { nullable: false })]),
    ],
    swap ? [r1, r0] : [r0, r1],
  );
}

const S2_CHILD = 'c'.repeat(50);
const S2_FK = 'f'.repeat(20);
const s2 = (card: Card = 'zeroOrOne'): Schema =>
  schema(
    [
      table('p', [pk('id', 'INTEGER')]),
      table(S2_CHILD, [pk('id', 'INTEGER'), col(S2_FK, 'INTEGER')]),
    ],
    [rel('p', ['id'], S2_CHILD, [S2_FK], { childCardinality: card })],
  );
const s3 = (): Schema =>
  twoColumn(
    't',
    ['a_b', 'c', 'a', 'b_c'],
    [
      ['a_b', 'c'],
      ['a', 'b_c'],
    ],
    ['one', 'one'],
  );
const s4 = (): Schema =>
  oneToOne([
    ['a_b', 'c'],
    ['a', 'b_c'],
  ]);
const s5 = (): Schema =>
  twoColumn(
    't5',
    ['a', 'b'],
    [
      ['a', 'b'],
      ['b', 'a'],
    ],
    ['one', 'one'],
  );

describe('AC-REL-025 (1) S1 모양과 기본 꼴 이름', () => {
  it.each(['postgresql', 'mysql', 'oracle'] as const)(
    '%s: ①·②는 FK 문 바로 앞 줄의 ALTER TABLE … ADD CONSTRAINT uq_<자식>_p_id UNIQUE, ③·④는 없음',
    (db) => {
      const text = adapterOf(db).serialize(s1());
      for (const k of ['k1', 'k2']) {
        const fk = `ALTER TABLE ${k} ADD FOREIGN KEY (p_id) REFERENCES p (id);`;
        expect(lineBefore(text, fk)).toBe(
          `ALTER TABLE ${k} ADD CONSTRAINT uq_${k}_p_id UNIQUE (p_id);`,
        );
      }
      expect(uniqueNames(text)).toEqual(['uq_k1_p_id', 'uq_k2_p_id']);
    },
  );

  it('mssql: ①은 UNIQUE 제약, NULL 허용 FK ②는 IS NOT NULL 필터 고유 인덱스', () => {
    const text = adapterOf('mssql').serialize(s1());
    expect(lineBefore(text, 'ALTER TABLE k1 ADD FOREIGN KEY (p_id) REFERENCES p (id);')).toBe(
      'ALTER TABLE k1 ADD CONSTRAINT uq_k1_p_id UNIQUE (p_id);',
    );
    expect(lineBefore(text, 'ALTER TABLE k2 ADD FOREIGN KEY (p_id) REFERENCES p (id);')).toBe(
      'CREATE UNIQUE INDEX uq_k2_p_id ON k2 (p_id) WHERE p_id IS NOT NULL;',
    );
    expect(uniqueNames(text)).toEqual(['uq_k1_p_id', 'uq_k2_p_id']);
  });

  it('sqlite: CREATE TABLE 안 FK 절 바로 앞에 CONSTRAINT uq_… UNIQUE (…)', () => {
    const text = adapterOf('sqlite').serialize(s1());
    for (const k of ['k1', 'k2']) {
      expect(text).toContain(
        `  CONSTRAINT uq_${k}_p_id UNIQUE (p_id),\n  FOREIGN KEY (p_id) REFERENCES p (id)\n);`,
      );
    }
    expect(uniqueNames(text)).toEqual(['uq_k1_p_id', 'uq_k2_p_id']);
  });

  it('MSSQL: 일부 FK 컬럼만 NULL 허용이어도 모든 FK 컬럼에 IS NOT NULL 필터', () => {
    const s = twoColumn('t', ['a', 'b'], [['a', 'b']], ['one']);
    (s.tables[1]?.columns[2] as { nullable: boolean }).nullable = true;
    expect(adapterOf('mssql').serialize(s)).toContain(
      'CREATE UNIQUE INDEX uq_t_a_b ON t (a, b) WHERE a IS NOT NULL AND b IS NOT NULL;',
    );
  });

  it('sqlite: 합성 UNIQUE가 든 DDL을 node:sqlite가 실행하고, 같은 FK 값의 두 번째 행을 거부한다', async () => {
    const sqlite = await import('node:sqlite').catch(() => null);
    if (sqlite === null) return;
    const db = new sqlite.DatabaseSync(':memory:');
    db.exec(adapterOf('sqlite').serialize(s1()));
    db.exec('INSERT INTO p (id) VALUES (1); INSERT INTO k1 (id, p_id) VALUES (1, 1);');
    expect(() => db.exec('INSERT INTO k1 (id, p_id) VALUES (2, 1);')).toThrow(/UNIQUE/);
    db.close();
  });
});

describe('AC-REL-025 (2) S2 한도를 넘는 이름', () => {
  const base = `uq_${S2_CHILD}_${S2_FK}`;
  const hash = (): string => fnv1a(JSON.stringify([S2_CHILD, S2_FK]));

  it('postgresql: 63바이트 이하, _ + 16진 8자로 끝나며 8자가 FNV-1a(키)이고, 두 번 내보내도 같다', () => {
    const text = adapterOf('postgresql').serialize(s2());
    const [name] = uniqueNames(text);
    expect(Buffer.byteLength(name ?? '')).toBeLessThanOrEqual(63);
    expect(name).toMatch(/_[0-9a-f]{8}$/);
    expect(name?.slice(-8)).toBe(hash());
    expect(name).toBe(`${base.slice(0, 54)}_${hash()}`);
    expect(adapterOf('postgresql').serialize(s2())).toBe(text);
  });

  it('sqlite·oracle·mssql은 기본 꼴, mysql 64자는 해시 꼴', () => {
    for (const db of ['sqlite', 'oracle', 'mssql'] as const) {
      expect([db, uniqueNames(adapterOf(db).serialize(s2()))]).toEqual([db, [base]]);
    }
    expect(uniqueNames(adapterOf('mysql').serialize(s2()))).toEqual([
      `${base.slice(0, 55)}_${hash()}`,
    ]);
  });
});

describe('AC-REL-025 (3) 겹침·정렬·자리', () => {
  it.each(DBS)('%s: S3 같은 자식의 (a_b, c)·(a, b_c)는 둘 다 해시 꼴이고 서로 다르다', (db) => {
    const names = uniqueNames(adapterOf(db).serialize(s3()));
    expect(names).toEqual([
      `uq_t_a_b_c_${fnv1a(JSON.stringify(['t', 'a_b', 'c']))}`,
      `uq_t_a_b_c_${fnv1a(JSON.stringify(['t', 'a', 'b_c']))}`,
    ]);
    expect(names[0]).not.toBe(names[1]);
  });

  it.each(DBS)(
    '%s: S4 다른 자식 테이블 a_b(c)·a(b_c)도 스키마 전체 겹침이라 둘 다 해시 꼴',
    (db) => {
      expect(uniqueNames(adapterOf(db).serialize(s4()))).toEqual([
        `uq_a_b_c_${fnv1a(JSON.stringify(['a_b', 'c']))}`,
        `uq_a_b_c_${fnv1a(JSON.stringify(['a', 'b_c']))}`,
      ]);
    },
  );

  it.each(DBS)('%s: S5 컬럼 순서만 다른 두 1:1은 합성 UNIQUE 하나 uq_t5_a_b (a, b)', (db) => {
    const text = adapterOf(db).serialize(s5());
    expect(uniqueNames(text)).toEqual(['uq_t5_a_b']);
    expect(text).toMatch(/uq_t5_a_b UNIQUE \(a, b\)/);
  });

  it.each(DBS)(
    '%s: S6·S6′ 합성 UNIQUE 하나 uq_t6_r, 자리는 관계 배열 첫 관계의 FK 바로 앞',
    (db) => {
      for (const swap of [false, true]) {
        const text = adapterOf(db).serialize(s6(swap));
        expect(uniqueNames(text)).toEqual(['uq_t6_r']);
        const first = swap ? 'm2' : 'm1';
        const fk =
          db === 'sqlite'
            ? `  FOREIGN KEY (r) REFERENCES ${first} (id),`
            : `ALTER TABLE t6 ADD FOREIGN KEY (r) REFERENCES ${first} (id);`;
        const uq =
          db === 'sqlite'
            ? '  CONSTRAINT uq_t6_r UNIQUE (r),'
            : 'ALTER TABLE t6 ADD CONSTRAINT uq_t6_r UNIQUE (r);';
        expect([swap, lineBefore(text, fk)]).toEqual([swap, uq]);
      }
    },
  );

  it('겹침 판정은 다른 이름(테이블 물리명·인덱스 이름·제약 이름)과 대소문자 무시로 견준다', () => {
    const named = (extra: Partial<Schema>, rename: (s: Schema) => void): string[] => {
      const s = { ...s1(), ...extra };
      rename(s);
      return uniqueNames(adapterOf('postgresql').serialize(s));
    };
    const h1 = fnv1a(JSON.stringify(['k1', 'p_id']));
    // 테이블 물리명
    expect(
      named({}, (s) =>
        s.tables.push({ id: 'x', physicalName: 'UQ_K1_P_ID', columns: [pk('id', 'INT')] }),
      ),
    ).toContain(`uq_k1_p_id_${h1}`);
    // 다른 관계의 제약 이름
    expect(
      named({}, (s) => {
        (s.relationships[3] as Relationship).constraintName = 'uq_k1_p_id';
      }),
    ).toContain(`uq_k1_p_id_${h1}`);
    // 다른 테이블의 인덱스 이름
    expect(
      named({}, (s) => {
        s.tables[4]?.indexes?.push({ id: 'k4.u', name: 'Uq_K1_p_id', columnIds: ['k4.id'] });
      }),
    ).toContain(`uq_k1_p_id_${h1}`);
  });
});

describe('AC-REL-025 (4)·(5) 가져오기 흡수와 두 번째 내보내기', () => {
  const cases: [string, () => Schema, string[]][] = [
    ['S1', s1, ['k1', 'k2', 'sub']],
    ['S2', () => s2('one'), [S2_CHILD]],
    ['S3', s3, ['t']],
    ['S4', s4, ['a_b', 'a']],
    ['S5', s5, ['t5']],
    ['S6', () => s6(false), ['t6']],
    ['S6′', () => s6(true), ['t6']],
  ];
  for (const [label, make, children] of cases) {
    it.each(DBS)(
      `${label} %s: 1:1·같은 묶음 관계가 zeroOrOne, 흡수한 UNIQUE가 남긴 플래그·인덱스 0, e2 = e1`,
      (db) => {
        const { e1, e2, parsed } = roundTrip(make(), db);
        for (const child of children) {
          const cards = relOf(parsed, child).map((r) => r.childCardinality);
          expect([child, cards]).toEqual([child, cards.map(() => 'zeroOrOne')]);
          expect(cards.length).toBeGreaterThan(0);
          expect([child, leftovers(parsed, child)]).toEqual([child, 0]);
        }
        expect(strip(e2)).toBe(strip(e1));
      },
    );
  }

  it.each(DBS)(
    'S1 %s: ④는 ix_k4가 일반 고유 인덱스로 남고, ③은 FK = 자식 PK라 zeroOrOne(결정 D6)',
    (db) => {
      const { parsed } = roundTrip(s1(), db);
      expect(tableOf(parsed, 'k4')?.indexes?.map((ix) => [ix.name, ix.unique])).toEqual([
        ['ix_k4', true],
      ]);
      expect(relOf(parsed, 'k4').map((r) => r.childCardinality)).toEqual(['zeroOrMany']);
      expect(relOf(parsed, 'sub').map((r) => [r.identifying, r.childCardinality])).toEqual([
        [true, 'zeroOrOne'],
      ]);
    },
  );
});

describe('AC-REL-025 (6) D4와 이름·컬럼 판정', () => {
  it('D4 postgresql: 이름은 기본 꼴이지만 컬럼이 다른 UNIQUE는 일반 고유 제약, k5 관계는 zeroOrMany', () => {
    const s = adapterOf('postgresql').parse(
      [
        'CREATE TABLE p (id integer PRIMARY KEY);',
        'CREATE TABLE k5 (id integer PRIMARY KEY, p_id integer NOT NULL, x integer);',
        'ALTER TABLE k5 ADD CONSTRAINT uq_k5_p_id UNIQUE (p_id, x);',
        'ALTER TABLE k5 ADD FOREIGN KEY (p_id) REFERENCES p (id);',
      ].join('\n'),
    );
    expect(tableOf(s, 'k5')?.indexes?.map((ix) => [ix.name, ix.unique, ix.columnIds])).toEqual([
      ['uq_k5_p_id', true, ['k5.p_id', 'k5.x']],
    ]);
    expect(relOf(s, 'k5').map((r) => r.childCardinality)).toEqual(['zeroOrMany']);
  });

  it('이름은 대소문자 무시로 알아보고, 이름이 다른 단일 컬럼 UNIQUE는 unique 플래그로 남는다', () => {
    const s = adapterOf('postgresql').parse(
      [
        'CREATE TABLE p (id integer PRIMARY KEY);',
        'CREATE TABLE k6 (id integer PRIMARY KEY, p_id integer, q integer);',
        'ALTER TABLE k6 ADD CONSTRAINT "UQ_K6_P_ID" UNIQUE (p_id);',
        'ALTER TABLE k6 ADD CONSTRAINT k6_q_key UNIQUE (q);',
        'ALTER TABLE k6 ADD FOREIGN KEY (p_id) REFERENCES p (id);',
        'ALTER TABLE k6 ADD FOREIGN KEY (q) REFERENCES p (id);',
      ].join('\n'),
    );
    expect(relOf(s, 'k6').map((r) => r.childCardinality)).toEqual(['zeroOrOne', 'zeroOrMany']);
    expect(tableOf(s, 'k6')?.columns.map((c) => [c.physicalName, c.unique === true])).toEqual([
      ['id', false],
      ['p_id', false],
      ['q', true],
    ]);
  });

  it('mssql 필터 고유 인덱스도 흡수하고 인덱스를 남기지 않는다', () => {
    const s = adapterOf('mssql').parse(
      [
        'CREATE TABLE p (id int NOT NULL, PRIMARY KEY (id));',
        'CREATE TABLE k2 (id int NOT NULL, p_id int, PRIMARY KEY (id));',
        'CREATE INDEX ix_k2 ON k2 (id);',
        'CREATE UNIQUE INDEX uq_k2_p_id ON k2 (p_id) WHERE p_id IS NOT NULL;',
        'ALTER TABLE k2 ADD FOREIGN KEY (p_id) REFERENCES p (id);',
      ].join('\n'),
    );
    expect(relOf(s, 'k2').map((r) => r.childCardinality)).toEqual(['zeroOrOne']);
    expect(tableOf(s, 'k2')?.indexes?.map((ix) => ix.name)).toEqual(['ix_k2']);
  });
});

describe('AC-REL-025 (7) S7 Oracle 큰따옴표 이름 왕복', () => {
  const s7 = (): Schema =>
    schema(
      [
        table('m7', [pk('x', 'INTEGER'), pk('y', 'INTEGER')]),
        table('t', [
          pk('id', 'INTEGER'),
          col('"z', 'INTEGER', { nullable: false }),
          col('a', 'INTEGER', { nullable: false }),
        ]),
      ],
      [rel('m7', ['x', 'y'], 't', ['"z', 'a'], { childCardinality: 'zeroOrOne' })],
    );

  it('첫 내보내기: 합성 UNIQUE 하나 uq_t_a_z (a, z)가 FK 문 바로 앞 줄, uq_t_z_a·큰따옴표 이름 없음', () => {
    const text = adapterOf('oracle').serialize(s7());
    expect(uniqueNames(text)).toEqual(['uq_t_a_z']);
    expect(lineBefore(text, 'ALTER TABLE t ADD FOREIGN KEY (z, a) REFERENCES m7 (x, y);')).toBe(
      'ALTER TABLE t ADD CONSTRAINT uq_t_a_z UNIQUE (a, z);',
    );
    expect(text).not.toContain('uq_t_z_a');
    expect(text).not.toContain('uq_t_"');
  });

  it('가져오면 흡수되어 zeroOrOne, 플래그·인덱스 0, 두 번째 내보내기가 같다(W11 줄 제외)', () => {
    const { e1, e2, parsed } = roundTrip(s7(), 'oracle');
    expect(relOf(parsed, 't').map((r) => r.childCardinality)).toEqual(['zeroOrOne']);
    expect(leftovers(parsed, 't')).toBe(0);
    expect(strip(e2)).toBe(strip(e1));
  });
});
