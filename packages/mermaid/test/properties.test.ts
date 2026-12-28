// 고정 데이터 모음의 성질 (design.md §13, acceptance.md 공통 조건, AC-MMD-008 (마)).
// 모든 고정 데이터에서 (1) read가 던지지 않음, (2) validateSchema에 invalid 0건, (3) serializeErd → parseErd 이슈 0건·같은 수,
// 그리고 짝 보장(REL_MISSING_REF·REL_COLUMN_COUNT 0건, 지은 컬럼의 FK_NULL_RULE 0건). (4) serialize 고정점은 M2가 더한다.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd, validateSchema } from '@erd-js/core/model';
import { read, must } from './support.js';

const dir = new URL('./fixtures/', import.meta.url);
const FIXTURES = readdirSync(dir)
  .filter((f) => f.endsWith('.mmd'))
  .sort();

describe('고정 데이터 모음', () => {
  it('12개 이상이고 공통 조건의 범주를 담는다', () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(12);
    for (const name of [
      'docs-example.mmd',
      'docs-attributes.mmd',
      'alias-unicode.mmd',
      'one-side-many.mmd',
      'one-to-one.mmd',
      'self-reference.mmd',
      'many-to-many.mmd',
      'composite-pk.mmd',
      'fk-marked.mmd',
      'unsupported.mmd',
      'metadata.mmd',
      'errors-mixed.mmd',
    ])
      expect(FIXTURES).toContain(name);
  });

  it.each(FIXTURES)('%s: 던지지 않음, invalid 0건, 짝 보장, .erd 왕복', (name) => {
    const text = readFileSync(new URL(name, dir), 'utf8');
    const { schema } = read(text);
    const findings = validateSchema(schema);
    expect(findings.filter((f) => f.severity === 'invalid')).toEqual([]);
    expect(findings.map((f) => f.code)).not.toContain('REL_MISSING_REF');
    expect(findings.map((f) => f.code)).not.toContain('REL_COLUMN_COUNT');
    for (const r of schema.relationships) {
      expect(r.parentColumnIds.length).toBeGreaterThanOrEqual(1);
      expect(r.childColumnIds.length).toBe(r.parentColumnIds.length);
    }
    const synthetic = new Set(
      schema.tables.flatMap((t) =>
        t.columns
          .filter((c) => c.extra?.['erd-js:mermaid'] !== undefined)
          .map((c) => `${t.id}\u0000${c.id}`),
      ),
    );
    for (const f of findings.filter((x) => x.code === 'FK_NULL_RULE')) {
      const rel = must(schema.relationships.find((r) => r.id === f.elementId));
      for (const id of rel.childColumnIds)
        expect(synthetic.has(`${rel.childTableId}\u0000${id}`)).toBe(false);
    }
    const back = parseErd(serializeErd(schema));
    expect(back.errors).toEqual([]);
    expect(back.schema.tables).toHaveLength(schema.tables.length);
    expect(back.schema.relationships).toHaveLength(schema.relationships.length);
  });

  it('오류 문장이 섞인 글도 읽을 수 있는 부분은 스키마가 된다', () => {
    const { schema, errors } = read(readFileSync(new URL('errors-mixed.mmd', dir), 'utf8'));
    expect(schema.tables.map((t) => t.id)).toEqual(['CUSTOMER', 'ORDER', 'LINE']);
    expect(errors.filter((e) => e.detail?.[0] === 'mermaid.syntax').length).toBeGreaterThanOrEqual(
      5,
    );
    expect(errors.filter((e) => e.detail?.[0] === 'mermaid.unsupported-cardinality')).toHaveLength(
      1,
    );
  });
});
