import { describe, expect, it } from 'vitest';
import { normalizeOwnedChildColumnIds, normalizeSchema } from '../../src/model/index.js';
import type { Relationship, Schema } from '../../src/model/index.js';

const base: Relationship = {
  id: 'r1',
  parentTableId: 'p',
  parentColumnIds: ['p.a', 'p.b', 'p.c'],
  childTableId: 'c',
  childColumnIds: ['c.a', 'c.b', 'c.c'],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
};

describe('ownedChildColumnIds 정규화 (design.md §3.3)', () => {
  it('필드가 없으면 그대로 둔다(같은 객체)', () => {
    expect(normalizeOwnedChildColumnIds(base)).toBe(base);
  });

  it('자식 컬럼 전부를 담은 목록은 필드를 생략한 모양이 된다', () => {
    const rel = { ...base, ownedChildColumnIds: ['c.c', 'c.a', 'c.b'] };
    const normalized = normalizeOwnedChildColumnIds(rel);
    expect('ownedChildColumnIds' in normalized).toBe(false);
    expect(normalized).toEqual(base);
  });

  it('진부분집합은 childColumnIds 순서로 다시 줄 세운다', () => {
    const rel = { ...base, ownedChildColumnIds: ['c.c', 'c.a'] };
    expect(normalizeOwnedChildColumnIds(rel).ownedChildColumnIds).toEqual(['c.a', 'c.c']);
  });

  it('빈 목록(전부 연결)은 빈 배열로 남는다', () => {
    const rel = { ...base, ownedChildColumnIds: [] };
    expect(normalizeOwnedChildColumnIds(rel).ownedChildColumnIds).toEqual([]);
  });

  it('이미 정규화된 진부분집합이면 같은 객체를 돌려준다', () => {
    const rel = { ...base, ownedChildColumnIds: ['c.a', 'c.c'] };
    expect(normalizeOwnedChildColumnIds(rel)).toBe(rel);
  });

  it('자식 컬럼에 없는 ID는 지우지 않고 뒤에 원래 순서대로 남긴다', () => {
    const rel = { ...base, ownedChildColumnIds: ['zz', 'c.b', 'c.a', 'c.c', 'yy'] };
    // 자식 컬럼 전부를 담았더라도 모르는 ID가 있으면 필드를 생략하지 않는다(데이터 보존).
    expect(normalizeOwnedChildColumnIds(rel).ownedChildColumnIds).toEqual([
      'c.a',
      'c.b',
      'c.c',
      'zz',
      'yy',
    ]);
  });

  it('입력 관계 객체를 바꾸지 않는다', () => {
    const owned = ['c.c', 'c.a'];
    const rel = { ...base, ownedChildColumnIds: owned };
    normalizeOwnedChildColumnIds(rel);
    expect(owned).toEqual(['c.c', 'c.a']);
    expect(rel.ownedChildColumnIds).toBe(owned);
  });

  it('스키마 정규화는 모든 관계에 규칙을 적용하고 바뀐 것이 없으면 같은 객체를 돌려준다', () => {
    const schema: Schema = {
      version: 1,
      tables: [],
      relationships: [base, { ...base, id: 'r2', ownedChildColumnIds: ['c.b', 'c.a', 'c.c'] }],
      groups: [],
      subjectAreas: [],
    };
    const normalized = normalizeSchema(schema);
    expect(normalized.relationships[0]).toBe(base);
    expect('ownedChildColumnIds' in (normalized.relationships[1] ?? {})).toBe(false);
    expect(normalizeSchema(normalized)).toBe(normalized);
  });
});
