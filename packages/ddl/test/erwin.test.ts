// AC-DB-022 가져오기 범위와 건너뛴 문 보고 (SPEC-DB-001 REQ-DB-022, design.md §8.2·§8.6).
// (a) DB별 골든 파일, (b) 합성 ERwin식 표본 test/fixtures/<db>-erwin.sql(결정 13: 실제 ERwin 출력이 아니다),
// Z(CREATE TABLE이 없는 텍스트)를 그 DB 어댑터의 read·parse로 읽는다. 메뉴 가져오기 Z는 e2e/db-ddl-menu.spec.ts가 본다.
import { readFileSync } from 'node:fs';
import { ErdError } from '@erd-js/core/model';
import type { DatabaseId, ErdSyntaxIssue, FormatAdapter, Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as adapters from '../src/index.js';

const DBS: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];
const Z = 'CREATE VIEW v_all AS SELECT 1;\nGRANT SELECT ON v_all TO reporting;\n';

const here = (path: string): URL => new URL(path, import.meta.url);
const adapterOf = (db: DatabaseId): FormatAdapter => {
  const adapter = Object.values(adapters).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(`no adapter for ${db}`);
  return adapter;
};

interface Expected {
  readonly schema: Schema;
  readonly reports: readonly ErdSyntaxIssue[];
}

describe.each(DBS)('AC-DB-022 %s', (db) => {
  const adapter = adapterOf(db);

  it('(a) 골든 파일을 read·parse가 예외 없이 읽고 대상이 그 DB이며 보고가 0건이다', () => {
    const text = readFileSync(here(`./golden/${db}.sql`), 'utf8');
    const result = adapter.read?.(text);
    expect(result?.errors).toEqual([]);
    expect(result?.schema.target).toBe(db);
    expect(result?.schema.tables.map((t) => t.physicalName)).toEqual([
      'member',
      'order',
      'order_item',
      '상품',
    ]);
    expect(adapter.parse(text)).toEqual(result?.schema);
  });

  it('(b) 합성 ERwin식 표본이 기대 스키마와 깊은 비교로 같고, 모르는 문·식 색인·깨진 문마다 보고가 하나씩이다', () => {
    const text = readFileSync(here(`./fixtures/${db}-erwin.sql`), 'utf8');
    const expected = JSON.parse(
      readFileSync(here(`./fixtures/${db}-erwin.expected.json`), 'utf8'),
    ) as Expected;
    const result = adapter.read?.(text);
    expect(result?.schema).toEqual(expected.schema);
    expect(result?.errors).toEqual(expected.reports);
    expect(adapter.parse(text)).toEqual(expected.schema);
    // 표본 구성 확인: 모르는 문 셋 이상, 식 색인 하나, 깨진 문 하나, 그 밖의 보고 0건
    const kinds = expected.reports.map((r) => r.message.replace(/ ".*$/, ''));
    expect(kinds.filter((k) => k === 'skipped statement').length).toBeGreaterThanOrEqual(3);
    expect(kinds.filter((k) => k === 'skipped expression index')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'invalid statement')).toHaveLength(1);
    expect(kinds).toHaveLength(kinds.filter((k) => k === 'skipped statement').length + 2);
  });

  it('Z(CREATE TABLE 없음): read와 parse가 둘 다 ErdError를 던진다', () => {
    expect(() => adapter.read?.(Z)).toThrow(ErdError);
    expect(() => adapter.parse(Z)).toThrow(ErdError);
  });
});
