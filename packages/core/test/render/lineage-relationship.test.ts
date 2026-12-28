// SPEC-REL-001 M4 작업 5 — 관계 선택 계보 (REQ-REL-022, design.md §10.5, AC-REL-022, 개정 A12).
// 선택에 관계가 있으면 그 관계와 부모 키 행·자식 FK 행을 계보에 더하고 더 따라가지 않는다. 테이블·컬럼과 함께 고르면 두 계보의 합집합.
// 테이블·컬럼·관계가 하나도 없을 때만 null(흐림 없음).
import { describe, expect, it } from 'vitest';
import type { Column, Relationship, Schema } from '../../src/model/types.js';
import { computeLineage } from '../../src/render/lineage.js';
import {
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_DIM,
  EDGE_STYLE_LINKED,
} from '../../src/render/render-data/edges.js';
import { createRenderData } from '../../src/render/render-data/index.js';

const col = (t: string, n: string, pk = false): Column => ({
  id: `${t}.${n}`,
  physicalName: n,
  dataType: 'INT',
  nullable: !pk,
  primaryKey: pk,
});
const rel = (
  id: string,
  p: string,
  pc: string,
  c: string,
  cc: string,
  identifying: boolean,
): Relationship => ({
  id,
  parentTableId: p,
  parentColumnIds: [`${p}.${pc}`],
  childTableId: c,
  childColumnIds: [`${c}.${cc}`],
  identifying,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

/** AC-REL-022 Given: 식별 사슬 a → b → gc, a와 무관한 u와 비식별 u → v */
const scene = (): Schema => ({
  version: 1,
  tables: [
    { id: 'a', physicalName: 'a', position: { x: 0, y: 0 }, columns: [col('a', 'id', true)] },
    {
      id: 'b',
      physicalName: 'b',
      position: { x: 300, y: 0 },
      columns: [col('b', 'id', true), col('b', 'a_id', true)],
    },
    {
      id: 'gc',
      physicalName: 'gc',
      position: { x: 600, y: 0 },
      columns: [col('gc', 'id', true), col('gc', 'b_id', true)],
    },
    { id: 'u', physicalName: 'u', position: { x: 0, y: 300 }, columns: [col('u', 'id', true)] },
    {
      id: 'v',
      physicalName: 'v',
      position: { x: 300, y: 300 },
      columns: [col('v', 'id', true), col('v', 'u_id')],
    },
  ],
  relationships: [
    rel('ab', 'a', 'id', 'b', 'a_id', true),
    rel('bgc', 'b', 'id', 'gc', 'b_id', true),
    rel('uv', 'u', 'id', 'v', 'u_id', false),
  ],
  groups: [],
  subjectAreas: [],
});

const bitsOf = (data: ReturnType<typeof createRenderData>, id: string): number =>
  (data.edges.style.array[data.edges.slotOf(id) * 5] as number) &
  (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM);

describe('AC-REL-022 관계 계보 (REQ-REL-022)', () => {
  it('(1) a → b를 고르면 그 관계와 a의 부모 키 행·b의 FK 행만 계보이고, b → gc를 포함한 다른 관계는 흐림이다', () => {
    const s = scene();
    const lineage = computeLineage(s, [{ kind: 'relationship', id: 'ab' }]);
    expect(lineage && [...lineage.relationships]).toEqual(['ab']);
    expect(lineage && [...lineage.rows].sort()).toEqual(['a#a.id', 'b#b.a_id']);
    const data = createRenderData(s);
    data.setLineage(lineage);
    expect(bitsOf(data, 'ab')).toBe(EDGE_STYLE_ACTIVE);
    expect(bitsOf(data, 'bgc')).toBe(EDGE_STYLE_DIM);
    expect(bitsOf(data, 'uv')).toBe(EDGE_STYLE_DIM);
  });

  it('(2) u를 고르고 a → b를 더하면 강조 관계는 {u → v, a → b}(합집합)이고 b → gc는 흐림이다', () => {
    const s = scene();
    const lineage = computeLineage(s, [
      { kind: 'table', id: 'u' },
      { kind: 'relationship', id: 'ab' },
    ]);
    expect(lineage && [...lineage.relationships].sort()).toEqual(['ab', 'uv']);
    expect(lineage && [...lineage.rows].sort()).toEqual([
      'a#a.id',
      'b#b.a_id',
      'u#u.id',
      'v#v.u_id',
    ]);
    const data = createRenderData(s);
    data.setLineage(lineage);
    expect(bitsOf(data, 'bgc')).toBe(EDGE_STYLE_DIM);
    expect(bitsOf(data, 'uv')).toBe(EDGE_STYLE_ACTIVE);
  });

  it('(3) 선택을 모두 풀면 계보가 없다(null, 비트 모두 꺼짐). 그룹만 고르면 지금처럼 null', () => {
    const s = scene();
    expect(computeLineage(s, [])).toBeNull();
    expect(computeLineage(s, [{ kind: 'group', id: 'g' }])).toBeNull();
    const data = createRenderData(s);
    data.setLineage(computeLineage(s, [{ kind: 'relationship', id: 'ab' }]));
    data.setLineage(computeLineage(s, []));
    for (const id of ['ab', 'bgc', 'uv']) expect(bitsOf(data, id)).toBe(0);
  });

  it('고른 테이블이 자식인 관계는 흐리지 않고(연결 비트), 상관없는 관계만 흐리다', () => {
    const s = scene();
    const data = createRenderData(s);
    const bits = (id: string): number =>
      (data.edges.style.array[data.edges.slotOf(id) * 5] as number) &
      (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM | EDGE_STYLE_LINKED);
    data.setLineage(computeLineage(s, [{ kind: 'table', id: 'b' }]));
    expect([bits('bgc'), bits('ab'), bits('uv')]).toEqual([
      EDGE_STYLE_ACTIVE,
      EDGE_STYLE_LINKED,
      EDGE_STYLE_DIM,
    ]);
    // 계보와 행이 같아도 연결된 관계가 달라지면 다시 칠한다
    data.setLineage(computeLineage(s, [{ kind: 'table', id: 'v' }]));
    expect(bits('uv')).toBe(EDGE_STYLE_LINKED);
    data.setLineage(null);
    expect([bits('bgc'), bits('ab'), bits('uv')]).toEqual([0, 0, 0]);
  });
});
