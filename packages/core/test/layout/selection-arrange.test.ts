// SPEC-LAYOUT-001 M7 선택 배치 (REQ-LAY-027·028, design.md §12, D-17·D-24).
// AC-LAY-027: 선택 배치를 두 번 해도 같음. 재현 스키마 셋 × (전체 탭, 영역 탭)을 루트 layoutSelection으로 두 번씩 돌린다.
// 영역 탭은 그 영역 소속만 입력으로 넣고 영역 자리를 위치로 쓴다(편집기 영역 탭 다시 배치와 같은 입력, SPEC-AREA-001 §3.3).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import { baselineGridLayout } from '../../src/layout/grid.js';
import { buildLayoutInput } from '../../src/layout/input.js';
import type { LayoutInput } from '../../src/layout/input.js';
import { layoutSchema, layoutSelection } from '../../src/layout/layout.js';
import { arrangeSelection } from '../../src/layout/overlap.js';
import { areaRelayoutCommand } from '../../src/layout/store.js';
import { createStore } from '../../src/model/store.js';
import type { Group, Relationship, Schema, Table } from '../../src/model/types.js';
import {
  breadthFirstSelection,
  connectedComponents,
  meanRelationshipLength,
  relationshipEnds,
} from '../support/layout-metrics.js';

const UNLIMITED = {
  layer: Infinity,
  crossing: Infinity,
  coordinate: Infinity,
  total: Infinity,
} as const;

interface Spec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly cols?: number;
  readonly group?: string;
}

function table(s: Spec): Table {
  return {
    id: s.id,
    physicalName: s.id,
    columns: Array.from({ length: s.cols ?? 2 }, (_, c) => ({
      id: `${s.id}.c${c}`,
      physicalName: `c${c}`,
      dataType: 'INT',
      nullable: c > 0,
      primaryKey: c === 0,
    })),
    position: { x: s.x, y: s.y },
    ...(s.group ? { groupId: s.group } : {}),
  };
}

function rel(parent: string, child: string): Relationship {
  return {
    id: `${parent}-${child}`,
    parentTableId: parent,
    parentColumnIds: [`${parent}.c0`],
    childTableId: child,
    childColumnIds: [`${child}.c1`],
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
  };
}

function schemaOf(specs: readonly Spec[], rels: [string, string][], groups: string[]): Schema {
  const g: Group[] = groups.map((id) => ({ id, name: id }));
  return {
    version: 1,
    tables: specs.map(table),
    relationships: rels.map(([a, b]) => rel(a, b)),
    groups: g,
    subjectAreas: [],
  };
}

/** 영역 탭 보기: 소속만, 위치는 영역 자리(전체 자리와 다르게 옮겨 둠) */
function areaView(schema: Schema, members: readonly string[], dx: number, dy: number): Schema {
  const keep = new Set(members);
  return {
    ...schema,
    tables: schema.tables
      .filter((t) => keep.has(t.id))
      .map((t) => ({
        ...t,
        position: { x: (t.position?.x ?? 0) + dx, y: (t.position?.y ?? 0) + dy },
      })),
    relationships: schema.relationships.filter(
      (r) => keep.has(r.parentTableId) && keep.has(r.childTableId),
    ),
  };
}

interface Case {
  readonly name: string;
  readonly schema: Schema;
  readonly selected: readonly string[];
}

// (a) 그룹 하나에 든 표 셋을 모두 선택(선택 밖 표 둘은 멀리)
const caseA = schemaOf(
  [
    { id: 'a1', x: 100, y: 100, group: 'G1' },
    { id: 'a2', x: 400, y: 130, group: 'G1', cols: 3 },
    { id: 'a3', x: 120, y: 320, group: 'G1' },
    { id: 'o1', x: 1400, y: 100 },
    { id: 'o2', x: 1400, y: 600, cols: 4 },
  ],
  [
    ['a1', 'a2'],
    ['a1', 'a3'],
    ['o1', 'o2'],
  ],
  ['G1'],
);
// (b) 그룹 없는 표 넷 선택(하나는 선택 밖 표와 가까움)
const caseB = schemaOf(
  [
    { id: 'b1', x: 37, y: 53 },
    { id: 'b2', x: 600, y: 40, cols: 4 },
    { id: 'b3', x: 300, y: 400 },
    { id: 'b4', x: 700, y: 500, cols: 1 },
    { id: 'o1', x: 60, y: 420, cols: 3 },
  ],
  [
    ['b1', 'b2'],
    ['b2', 'b3'],
    ['b1', 'b4'],
  ],
  [],
);
// (c) 그룹 둘에 걸친 표 다섯 선택(G1 전부 셋, G2 셋 가운데 둘)
const caseC = schemaOf(
  [
    { id: 'c1', x: 0, y: 0, group: 'G1' },
    { id: 'c2', x: 300, y: 10, group: 'G1', cols: 3 },
    { id: 'c3', x: 10, y: 260, group: 'G1' },
    { id: 'd1', x: 900, y: 0, group: 'G2' },
    { id: 'd2', x: 1200, y: 40, group: 'G2', cols: 1 },
    { id: 'd3', x: 900, y: 300, group: 'G2' },
    { id: 'o1', x: 500, y: 900 },
  ],
  [
    ['c1', 'c2'],
    ['c1', 'c3'],
    ['d1', 'd2'],
    ['c2', 'd1'],
    ['d1', 'd3'],
  ],
  ['G1', 'G2'],
);

const CASES: Case[] = [
  { name: '(a) 전체 탭', schema: caseA, selected: ['a1', 'a2', 'a3'] },
  {
    name: '(a) 영역 탭',
    schema: areaView(caseA, ['a1', 'a2', 'a3', 'o1'], 230, -40),
    selected: ['a1', 'a2', 'a3'],
  },
  { name: '(b) 전체 탭', schema: caseB, selected: ['b1', 'b2', 'b3', 'b4'] },
  {
    name: '(b) 영역 탭',
    schema: areaView(caseB, ['b1', 'b2', 'b3', 'b4', 'o1'], -70, 115),
    selected: ['b1', 'b2', 'b3', 'b4'],
  },
  { name: '(c) 전체 탭', schema: caseC, selected: ['c1', 'c2', 'c3', 'd1', 'd2'] },
  {
    name: '(c) 영역 탭',
    schema: areaView(caseC, ['c1', 'c2', 'c3', 'd1', 'd2', 'd3'], 55, 77),
    selected: ['c1', 'c2', 'c3', 'd1', 'd2'],
  },
];

function prepare(c: Case): { input: LayoutInput; positions: Float64Array; selected: number[] } {
  const input = buildLayoutInput(c.schema);
  const positions = new Float64Array(2 * c.schema.tables.length);
  c.schema.tables.forEach((t, i) => {
    positions[2 * i] = t.position?.x ?? NaN;
    positions[2 * i + 1] = t.position?.y ?? NaN;
  });
  const selected = c.selected.map((id) => input.ids.indexOf(id));
  return { input, positions, selected };
}

/** 자리 목록 → 표 ID: [x, y] */
function byId(input: LayoutInput, p: ArrayLike<number>): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  input.ids.forEach((id, i) => {
    out[id] = [p[2 * i] as number, p[2 * i + 1] as number];
  });
  return out;
}

describe('AC-LAY-027 선택 배치를 두 번 해도 같음', () => {
  describe('(가) 루트 layoutSelection (D-17 고침, clearance 그대로)', () => {
    for (const c of CASES) {
      it(c.name, () => {
        const { input, positions, selected } = prepare(c);
        const first = layoutSelection(input, selected, positions).positions;
        const second = layoutSelection(input, selected, first).positions;
        expect(byId(input, second)).toEqual(byId(input, first));
      });
    }
  });

  describe('(나) /layout arrangeSelection (가운데 맞춤 + 밀어내기)', () => {
    for (const c of CASES) {
      it(c.name, () => {
        const { input, positions, selected } = prepare(c);
        const first = arrangeSelection(input, selected, positions);
        const second = arrangeSelection(input, selected, first.positions);
        expect(byId(input, second.positions)).toEqual(byId(input, first.positions));
        // 두 번째 실행은 첫 실행 뒤 겹침이 없으므로 밀어내기도 아무것도 옮기지 않는다
        expect(second.overlap.moved).toEqual([]);
      });
    }
  });
});

/** 표 사각형 경계 상자 가운데(자리 없는 표 제외) */
function centerOf(
  input: LayoutInput,
  p: ArrayLike<number>,
  tables: readonly number[],
): [number, number] {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const i of tables) {
    const x = p[2 * i] as number;
    const y = p[2 * i + 1] as number;
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x + (input.width[i] as number));
    b = Math.max(b, y + (input.height[i] as number));
  }
  return [(l + r) / 2, (t + b) / 2];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const boxOf = (input: LayoutInput, p: ArrayLike<number>, i: number): Box => ({
  x: p[2 * i] as number,
  y: p[2 * i + 1] as number,
  w: input.width[i] as number,
  h: input.height[i] as number,
});
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const gapAtLeast = (a: Box, b: Box, g: number): boolean =>
  a.x >= b.x + b.w + g || b.x >= a.x + a.w + g || a.y >= b.y + b.h + g || b.y >= a.y + a.h + g;

/** AC-LAY-028 공통 판정. 밀어내기 전 결과는 arrangeSelection이 돌려주는 placed */
function judge028(
  input: LayoutInput,
  before: ArrayLike<number>,
  selected: readonly number[],
  result: ReturnType<typeof arrangeSelection>,
): void {
  const p = result.positions;
  const pre = result.overlap;
  const whole = new Set(pre.wholeGroups);
  const inWhole = (i: number) => whole.has(input.cluster?.[i] ?? -1);
  // 밀어내기 전 결과: 엔진이 받은 자리 = 선택한 표는 결과와 같아야 하고(통째 옮긴 그룹 소속 제외)
  const chosen = new Set(selected);
  const prePositions = result.placed;
  for (const i of selected) {
    if (inWhole(i)) continue;
    expect([p[2 * i], p[2 * i + 1]], `선택 ${input.ids[i]} 밀어내기 전과 같음`).toEqual([
      prePositions[2 * i],
      prePositions[2 * i + 1],
    ]);
  }
  // 가운데: 밀어내기 전 결과의 선택 상자 가운데가 옛 가운데와 1 px 안
  const [ox, oy] = centerOf(input, before, selected);
  const [nx, ny] = centerOf(input, prePositions, selected);
  expect(Math.abs(nx - ox), 'x 가운데').toBeLessThanOrEqual(1);
  expect(Math.abs(ny - oy), 'y 가운데').toBeLessThanOrEqual(1);
  // 겹침 0: 선택끼리, 선택과 선택 밖, 선택 밖끼리
  const n = input.ids.length;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(p[2 * i] as number)) continue;
    for (let j = i + 1; j < n; j++) {
      if (!Number.isFinite(p[2 * j] as number)) continue;
      expect(
        overlaps(boxOf(input, p, i), boxOf(input, p, j)),
        `${input.ids[i]}~${input.ids[j]}`,
      ).toBe(false);
    }
  }
  // 밀리지 않은 선택 밖 표는 입력과 같다(통째 옮긴 그룹 소속 제외)
  const moved = new Set(pre.moved);
  for (let i = 0; i < n; i++) {
    if (chosen.has(i) || inWhole(i) || moved.has(i)) continue;
    expect([p[2 * i], p[2 * i + 1]]).toEqual([before[2 * i], before[2 * i + 1]]);
  }
}

describe('AC-LAY-028 가운데 맞춤과 밀어내기', () => {
  it('(a) 흩은 표 여섯 가운데 넷 선택, 결과 자리와 겹치는 선택 밖 표는 간격 40 이상으로 밀린다', () => {
    const schema = schemaOf(
      [
        { id: 't1', x: 0, y: 0 },
        { id: 't2', x: 900, y: 50, cols: 3 },
        { id: 't3', x: 100, y: 700 },
        { id: 't4', x: 1000, y: 800, cols: 4 },
        { id: 't5', x: 1800, y: 100 },
        { id: 't6', x: 1800, y: 900 },
        // 옛 선택 상자 가운데 근처: 결과 자리와 겹친다
        { id: 'x1', x: 480, y: 430, cols: 3 },
      ],
      [
        ['t1', 't2'],
        ['t1', 't3'],
        ['t2', 't4'],
        ['t4', 't5'],
        ['t5', 't6'],
      ],
      [],
    );
    const c: Case = { name: '(a)', schema, selected: ['t1', 't2', 't3', 't4'] };
    const { input, positions, selected } = prepare(c);
    const result = arrangeSelection(input, selected, positions);
    judge028(input, positions, selected, result);
    const x1 = input.ids.indexOf('x1');
    expect(result.overlap.moved).toContain(x1);
    expect(result.overlap.wholeGroups).toEqual([]);
    for (let j = 0; j < input.ids.length; j++) {
      if (j === x1) continue;
      expect(
        gapAtLeast(boxOf(input, result.positions, x1), boxOf(input, result.positions, j), 40),
      ).toBe(true);
    }
    // (d) 같은 입력에 루트 layoutSelection: 선택 밖 표는 하나도 움직이지 않는다
    const root = layoutSelection(input, selected, positions).positions;
    const chosen = new Set(selected);
    for (let i = 0; i < input.ids.length; i++) {
      if (chosen.has(i)) continue;
      expect([root[2 * i], root[2 * i + 1]]).toEqual([positions[2 * i], positions[2 * i + 1]]);
    }
  });

  it('(b) mixed 전체 배치 뒤 너비 우선 50개: 판정 + 사이 관계 평균 길이가 기준 격자보다 짧다, (d) 루트는 선택 밖 그대로', () => {
    const schema = generateBenchmarkSchema({ profile: 'mixed', seed: DEFAULT_SEED });
    const full = layoutSchema(schema, { budgets: UNLIMITED });
    const input = buildLayoutInput(schema);
    const largest = connectedComponents(schema).reduce((a, b) => (b.length > a.length ? b : a));
    const ids = schema.tables.map((t) => t.id);
    const start = [...largest].sort((a, b) =>
      (ids[a] as string) < (ids[b] as string) ? -1 : 1,
    )[0] as number;
    const selected = breadthFirstSelection(schema, start, 50);
    const before = Float64Array.from(full.positions);
    const result = arrangeSelection(input, selected, before, { budgets: UNLIMITED });
    judge028(input, before, selected, result);
    console.info(
      `[AC-LAY-028 (b)] 밀린 표 ${result.overlap.moved.length}개, 통째 옮긴 그룹 ${JSON.stringify(result.overlap.wholeGroups)}`,
    );
    const subset: Schema = { ...schema, tables: selected.map((i) => schema.tables[i] as Table) };
    const subsetInput = buildLayoutInput(subset);
    const ends = relationshipEnds(subset);
    const sub = new Float32Array(2 * selected.length);
    selected.forEach((t, k) => {
      sub[2 * k] = result.positions[2 * t] as number;
      sub[2 * k + 1] = result.positions[2 * t + 1] as number;
    });
    expect(meanRelationshipLength(sub, subsetInput, ends)).toBeLessThan(
      meanRelationshipLength(baselineGridLayout(subsetInput), subsetInput, ends),
    );
    // (d) 루트 layoutSelection은 선택 밖 표를 하나도 움직이지 않는다
    const root = layoutSelection(input, selected, before, { budgets: UNLIMITED }).positions;
    const chosen = new Set(selected);
    let movedOutside = 0;
    for (let i = 0; i < schema.tables.length; i++) {
      if (chosen.has(i)) continue;
      if (root[2 * i] !== before[2 * i] || root[2 * i + 1] !== before[2 * i + 1]) movedOutside++;
    }
    expect(movedOutside).toBe(0);
    // 제한은 멈춤을 잡는 용도다. GitHub 러너에서 183~324초로 크게 흔들려 넉넉히 둔다
  }, 600_000);

  it('(c) 영역 탭에서 소속 넷 선택: 영역 자리만 바뀌고 Table.position은 그대로', () => {
    const base = schemaOf(
      [
        { id: 'm1', x: 0, y: 0 },
        { id: 'm2', x: 700, y: 30, cols: 3 },
        { id: 'm3', x: 50, y: 600 },
        { id: 'm4', x: 800, y: 700 },
        { id: 'm5', x: 2000, y: 0 },
      ],
      [
        ['m1', 'm2'],
        ['m2', 'm3'],
        ['m3', 'm4'],
      ],
      [],
    );
    const members = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const area = {
      id: 'A1',
      name: 'A1',
      tableIds: members,
      positions: Object.fromEntries(
        base.tables.map((t, k) => [
          t.id,
          { x: (t.position?.x ?? 0) + 37 * k, y: (t.position?.y ?? 0) - 21 * k },
        ]),
      ),
    };
    const schema: Schema = { ...base, subjectAreas: [area] };
    // 편집기 영역 탭 입력: 소속만, 위치는 영역 자리
    const view: Schema = {
      ...schema,
      tables: schema.tables.map((t) => ({
        ...t,
        position: area.positions[t.id] ?? { x: 0, y: 0 },
      })),
    };
    const input = buildLayoutInput(view);
    const positions = new Float64Array(2 * input.ids.length);
    view.tables.forEach((t, i) => {
      positions[2 * i] = t.position?.x ?? NaN;
      positions[2 * i + 1] = t.position?.y ?? NaN;
    });
    const selected = ['m1', 'm2', 'm3', 'm4'].map((id) => input.ids.indexOf(id));
    const result = arrangeSelection(input, selected, positions);
    judge028(input, positions, selected, result);
    const store = createStore(schema);
    const ok = store.execute(
      areaRelayoutCommand(
        input,
        result.positions,
        input.ids.map((_, i) => i),
        area,
      ),
    );
    expect(ok).toBeTruthy();
    const after = store.getSchema();
    after.tables.forEach((t, i) => {
      expect(t.position).toEqual(schema.tables[i]?.position);
    });
    const placed = after.subjectAreas[0]?.positions ?? {};
    selected.forEach((i) => {
      expect(placed[input.ids[i] as string]).toEqual({
        x: result.positions[2 * i],
        y: result.positions[2 * i + 1],
      });
    });
  });
});
