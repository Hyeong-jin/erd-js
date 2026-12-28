// SPEC-REL-001 M1b 작업 8 — FK 제약 이름 쓰기·읽기 (REQ-REL-024 첫째·둘째 문장, design.md §8.1, AC-REL-024 DDL 부분).
// 이름 있는 관계만 그 DB 문법의 `CONSTRAINT <이름>`으로 쓰고, 이름 없는 관계는 지금 출력과 바이트 단위로 같다.
// 가져오기는 이름 있는 FK 제약의 이름을 관계의 constraintName으로 넣는다. 골든 파일 불변은 golden.test.ts, ERwin 표본은 erwin.test.ts.
import type { DatabaseId, FormatAdapter, Schema } from '@erd-js/core/model';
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

/** 부모 p, 자식 c. 관계 셋: 이름 fk_a, 이름 없음, 이름 fk_b */
function mixed(names: readonly (string | undefined)[] = ['fk_a', undefined, 'fk_b']): Schema {
  const cols = ['a', 'b', 'x'];
  return schema(
    [
      table('p', [pk('id', 'INTEGER')]),
      table('c', [pk('id', 'INTEGER'), ...cols.map((n) => col(n, 'INTEGER'))]),
    ],
    cols.map((n, i) =>
      rel('p', ['id'], 'c', [n], {
        parentCardinality: 'zeroOrOne',
        ...(names[i] === undefined ? {} : { constraintName: names[i] }),
      }),
    ),
  );
}

describe('AC-REL-024 내보내기: 이름 있는 관계만 CONSTRAINT <이름>', () => {
  it('postgresql·oracle·mssql·mysql은 ALTER TABLE … ADD CONSTRAINT <이름> FOREIGN KEY, 이름 없음은 지금처럼 ADD FOREIGN KEY', () => {
    for (const db of ['postgresql', 'oracle', 'mssql', 'mysql'] as const) {
      const lines = adapterOf(db)
        .serialize(mixed())
        .split('\n')
        .filter((l) => l.startsWith('ALTER TABLE'));
      expect([db, lines]).toEqual([
        db,
        [
          'ALTER TABLE c ADD CONSTRAINT fk_a FOREIGN KEY (a) REFERENCES p (id);',
          'ALTER TABLE c ADD FOREIGN KEY (b) REFERENCES p (id);',
          'ALTER TABLE c ADD CONSTRAINT fk_b FOREIGN KEY (x) REFERENCES p (id);',
        ],
      ]);
    }
  });

  it('sqlite는 CREATE TABLE 안 CONSTRAINT <이름> FOREIGN KEY', () => {
    const text = adapterOf('sqlite').serialize(mixed());
    expect(text).toContain(
      [
        '  CONSTRAINT fk_a FOREIGN KEY (a) REFERENCES p (id),',
        '  FOREIGN KEY (b) REFERENCES p (id),',
        '  CONSTRAINT fk_b FOREIGN KEY (x) REFERENCES p (id)',
      ].join('\n'),
    );
  });

  it('이름이 하나도 없는 스키마는 이름을 지운 스키마의 출력과 바이트 단위로 같다', () => {
    for (const db of DBS) {
      const none = mixed([undefined, undefined, undefined]);
      expect(adapterOf(db).serialize(none)).not.toContain('CONSTRAINT');
    }
  });

  it('이름은 그 DB 식별자 규칙으로 쓴다(따옴표·예약어). Oracle의 "는 빼고 W11 경고', () => {
    const s = mixed(['제약', 'check', 'fk"x']);
    const pg = adapterOf('postgresql').serialize(s);
    expect(pg).toContain('ADD CONSTRAINT "제약" FOREIGN KEY (a)');
    expect(pg).toContain('ADD CONSTRAINT "check" FOREIGN KEY (b)');
    expect(pg).toContain('ADD CONSTRAINT "fk""x" FOREIGN KEY (x)');
    expect(adapterOf('mssql').serialize(s)).toContain('ADD CONSTRAINT [제약] FOREIGN KEY (a)');
    expect(adapterOf('mysql').serialize(s)).toContain('ADD CONSTRAINT `check` FOREIGN KEY (b)');
    const ora = adapterOf('oracle').serialize(s).split('\n');
    const at = ora.indexOf('ALTER TABLE c ADD CONSTRAINT fkx FOREIGN KEY (x) REFERENCES p (id);');
    expect(at).toBeGreaterThan(0);
    expect(ora[at - 1]).toBe(
      `-- erd-js: foreign key c(x) -> p(id) — Oracle identifiers cannot contain '"'; removed`,
    );
  });
});

describe('AC-REL-024 가져오기: 이름 있는 FK 제약의 이름이 constraintName', () => {
  it.each(DBS)(
    '%s: 내보내기 → 가져오기에서 이름이 같고, 이름 없는 관계는 constraintName이 없다',
    (db) => {
      const parsed = adapterOf(db).parse(adapterOf(db).serialize(mixed()));
      expect(parsed.relationships.map((r) => r.constraintName)).toEqual([
        'fk_a',
        undefined,
        'fk_b',
      ]);
      expect(parsed.relationships[1]).not.toHaveProperty('constraintName');
    },
  );

  it.each(DBS)('%s: 두 번째 내보내기가 첫 내보내기와 같다(경고 줄 제외)', (db) => {
    const s = mixed(['fk_a', undefined, '제약']);
    const e1 = adapterOf(db).serialize(s);
    const e2 = adapterOf(db).serialize(adapterOf(db).parse(e1));
    expect(strip(e2)).toBe(strip(e1));
  });

  it('테이블 수준·ALTER TABLE·컬럼 수준 CONSTRAINT 이름을 모두 읽는다', () => {
    const { schema: s, errors } = adapterOf('postgresql').read?.(
      [
        'CREATE TABLE p (id integer PRIMARY KEY);',
        'CREATE TABLE c (id integer PRIMARY KEY, a integer CONSTRAINT fk_col REFERENCES p (id), b integer, x integer,',
        '  CONSTRAINT fk_tab FOREIGN KEY (b) REFERENCES p (id));',
        'ALTER TABLE c ADD CONSTRAINT "Fk Alter" FOREIGN KEY (x) REFERENCES p (id);',
        'ALTER TABLE c ADD FOREIGN KEY (id) REFERENCES p (id);',
      ].join('\n'),
    ) ?? { schema: undefined, errors: [] };
    expect(errors).toEqual([]);
    expect(s?.relationships.map((r) => [r.childColumnIds[0], r.constraintName])).toEqual([
      ['c.a', 'fk_col'],
      ['c.b', 'fk_tab'],
      ['c.x', 'Fk Alter'],
      ['c.id', undefined],
    ]);
  });
});
