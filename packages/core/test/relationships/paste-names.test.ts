// SPEC-REL-001 M1b 작업 8 — 붙여넣기의 제약 이름 바꾸기 (REQ-REL-024 셋째 문장, design.md §8.1, AC-REL-024 붙여넣기 부분).
// 붙여 넣는 관계의 constraintName이 받는 쪽 범위(design.md §5: postgresql·sqlite는 자식 테이블, 그 밖과 지정 안 함은 스키마 전체)에서
// 이미 있으면(대소문자 무시) 비어 있는 가장 작은 _N(N ≥ 2)을 붙인다. 붙여넣기는 지금처럼 명령 하나(되돌리기 한 번)다.
import { describe, expect, it } from 'vitest';
import {
  createClipboardFragment,
  createStore,
  pasteClipboard,
  serializeJsonSchema,
  validateSchema,
} from '../../src/model/index.js';
import type { Relationship, Schema } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 부모 p, 자식 c·d. c → fk_a, d → 이름 없음 */
function source(target?: string, names: (string | undefined)[] = ['fk_a', undefined]): Schema {
  const s = schema(
    [
      table('p', [column('p', 'id', 'INT', pk)]),
      table('c', [column('c', 'cid', 'INT', pk), column('c', 'pid', 'INT', { nullable: false })]),
      table('d', [column('d', 'did', 'INT', pk), column('d', 'pid', 'INT', { nullable: false })]),
    ],
    ['c', 'd'].map((child, i) =>
      rel('p', ['p.id'], child, [child + '.pid'], {
        ...(names[i] === undefined ? {} : { constraintName: names[i] }),
      }),
    ),
  );
  return target === undefined ? s : { ...s, target };
}
const constraintNames = (s: Schema): (string | undefined)[] =>
  s.relationships.map((r: Relationship) => r.constraintName);

describe('AC-REL-024 붙여넣기 제약 이름', () => {
  it('같은 문서에 붙이면 fk_a_2, 다시 붙이면 fk_a_3. 이름 없는 관계는 그대로 없음. 되돌리기 한 번', () => {
    const store = createStore(source());
    const fragment = createClipboardFragment(store.getSchema(), ['p', 'c', 'd']);
    const before = serializeJsonSchema(store.getSchema());
    expect(pasteClipboard(store, fragment.text).ok).toBe(true);
    expect(constraintNames(store.getSchema())).toEqual(['fk_a', undefined, 'fk_a_2', undefined]);
    expect(pasteClipboard(store, { json: fragment.json, text: fragment.text }).ok).toBe(true);
    expect(constraintNames(store.getSchema()).slice(4)).toEqual(['fk_a_3', undefined]);
    expect(
      validateSchema(store.getSchema()).filter((f) => f.code === 'REL_CONSTRAINT_DUPLICATE'),
    ).toEqual([]);
    store.undo();
    store.undo();
    expect(serializeJsonSchema(store.getSchema())).toBe(before);
  });

  it('이름이 겹치지 않는 다른 문서에서는 그대로다', () => {
    const fragment = createClipboardFragment(source(), ['p', 'c']);
    const other = createStore(source(undefined, ['fk_b', undefined]));
    expect(pasteClipboard(other, fragment.text).ok).toBe(true);
    expect(constraintNames(other.getSchema()).slice(2)).toEqual(['fk_a']);
  });

  it('겹침은 대소문자를 무시하고, 비어 있는 가장 작은 번호를 쓴다', () => {
    const fragment = createClipboardFragment(source(), ['p', 'c']);
    const other = createStore(source(undefined, ['FK_A', 'fk_a_2']));
    expect(pasteClipboard(other, fragment.text).ok).toBe(true);
    expect(constraintNames(other.getSchema()).slice(2)).toEqual(['fk_a_3']);
  });

  it('조각 안에서도 겹치면 뒤 관계의 이름을 바꾼다(스키마 전체 범위)', () => {
    const fragment = createClipboardFragment(source(undefined, ['fk_x', 'fk_x']), ['p', 'c', 'd']);
    const empty = createStore(schema([]));
    expect(pasteClipboard(empty, fragment.text).ok).toBe(true);
    expect(constraintNames(empty.getSchema())).toEqual(['fk_x', 'fk_x_2']);
  });

  it('postgresql·sqlite는 자식 테이블 범위라 새 자식 테이블에 붙인 관계는 이름이 그대로다', () => {
    for (const target of ['postgresql', 'sqlite']) {
      const store = createStore(source(target));
      const fragment = createClipboardFragment(store.getSchema(), ['p', 'c']);
      expect(pasteClipboard(store, fragment.text).ok).toBe(true);
      expect([target, constraintNames(store.getSchema())]).toEqual([
        target,
        ['fk_a', undefined, 'fk_a'],
      ]);
    }
    for (const target of ['mysql', 'oracle', 'mssql', 'mariadb']) {
      const store = createStore(source(target));
      const fragment = createClipboardFragment(store.getSchema(), ['p', 'c']);
      expect(pasteClipboard(store, fragment.text).ok).toBe(true);
      expect([target, constraintNames(store.getSchema())[2]]).toEqual([target, 'fk_a_2']);
    }
  });
});
