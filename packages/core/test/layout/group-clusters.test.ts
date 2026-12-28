// 그룹을 아는 배치 (SPEC-LAYOUT-001 AC-LAY-012, REQ-LAY-012, design.md §4).
// 시험이 그룹마다 상자(소속 둘레 + 왼·오른·아래 16, 위 48)를 따로 셈해 테이블·그룹 상자 겹침을 잰다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createErd, type InternalCreateErdOptions } from '../../src/editor/create-erd.js';
import { parseErd } from '../../src/formats/erd/parse.js';
import { buildLayoutInput, layoutSchema, layoutTables } from '../../src/layout/index.js';
import type { LayoutInput } from '../../src/layout/index.js';
import type { Group, Relationship, Schema, Table } from '../../src/model/types.js';
import { runLayoutRequest } from '../../src/render/layout-runner.js';
import { layoutRequestTransfer } from '../../src/render/layout-worker.js';
import type { LayoutRequest } from '../../src/render/layout-worker.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { countOverlaps } from '../support/layout-metrics.js';
import { createFakeLayoutWorkers, relayoutSchema } from '../support/relayout-schema.js';

const FIXTURES = ['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'] as const;
type FixtureName = (typeof FIXTURES)[number];

/**
 * 그룹을 뺀 픽스처(그룹 목록과 groupId 모두 뺌)를 그룹 덩어리 전 코드(M2, 23ec4f9)로 배치한 위치.
 * `.local/verify/SPEC-LAYOUT-001/inv-m3.test.ts`의 GOLD 줄(`inv-m3-pre.txt`)에서 옮겼다.
 * 픽스처 다섯 모두 그룹을 가지므로(acceptance.md (g)의 "그룹이 없는 픽스처 넷"과 다름) 그룹을 뺀 사본으로 (g)를 잰다.
 * SPEC-LAYOUT-001 L11(D.2): M6에서 크기가 공유 크기 모듈로 바뀌어, M2 코드(23ec4f9)를 새 크기(지금의 buildLayoutInput 크기를
 * sizeOf로 넣음)로 다시 돌린 값이다. 같은 하네스로 옛 크기를 넣으면 옛 값이 그대로 나온다
 * (`.local/verify/SPEC-LAYOUT-001/m6-regen.txt`, progress.md §E.2 M6)
 * M10 전 중복 정리: 기본 글자 폭이 렌더러와 같은 0.6 em(전에는 7/12 em)이 되어 같은 하네스로 다시 돌린 값이다
 * (`.local/verify/SPEC-LAYOUT-001/dedup/regen-item5.txt`, 옛 크기 확인 줄은 그대로)
 */
const M2_GOLDEN: Record<FixtureName, number[]> = {
  'syntax-example': [0, 261, 443, 380, 0, 119, 443, 0, 443, 190, 893, 107, 893, 297],
  't1-order': [426, 0, 442, 230, 180, 0, 168, 230, 122, 508, 0, 762, 599, 762, 306, 762],
  't2-academy': [
    0, 524, 0, 286, 0, 0, 548, 238, 1039, 405, 1039, 215, 1617, 203, 1617, 417, 2195, 298,
  ],
  't5-shop': [
    0, 463, 493, 463, 0, 59, 493, 59, 819, 166, 819, 332, 1133, 0, 1133, 522, 1133, 332, 0, 201,
    493, 273, 1133, 190,
  ],
  't7-blog': [0, 285, 457, 309, 457, 71, 0, 119, 895, 0, 895, 356, 895, 166],
};

function fixture(name: FixtureName): Schema {
  const text = readFileSync(new URL(`./fixtures/aspect/${name}.erd`, import.meta.url), 'utf8');
  const { schema, errors } = parseErd(text);
  expect(errors).toEqual([]);
  return schema;
}

const stripGroups = (schema: Schema): Schema => ({
  ...schema,
  groups: [],
  tables: schema.tables.map((table) => {
    const copy = { ...table };
    delete copy.groupId;
    return copy;
  }),
});

interface Rect {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
}
const inside = (a: Rect, b: Rect): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

/** 그룹마다 상자: 모델에 있는 그룹의 소속 둘레 + 왼·오른·아래 16, 위 48. 소속 없는 그룹은 없음 */
function groupBoxes(schema: Schema, input: LayoutInput, p: ArrayLike<number>): Map<string, Rect> {
  const boxes = new Map<string, Rect>();
  for (const group of schema.groups) {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    schema.tables.forEach((table, i) => {
      if (table.groupId !== group.id) return;
      l = Math.min(l, p[2 * i] as number);
      t = Math.min(t, p[2 * i + 1] as number);
      r = Math.max(r, (p[2 * i] as number) + (input.width[i] as number));
      b = Math.max(b, (p[2 * i + 1] as number) + (input.height[i] as number));
    });
    if (l !== Infinity) boxes.set(group.id, { l: l - 16, t: t - 48, r: r + 16, b: b + 16 });
  }
  return boxes;
}

/** 테이블 겹침, 남의 그룹 상자와 겹치는 테이블, 그룹 상자끼리 겹침 */
function measure(schema: Schema) {
  const input = buildLayoutInput(schema);
  const { positions } = layoutSchema(schema);
  const boxes = groupBoxes(schema, input, positions);
  const known = new Set(schema.groups.map((g) => g.id));
  let foreign = 0;
  schema.tables.forEach((table, i) => {
    const rect: Rect = {
      l: positions[2 * i] as number,
      t: positions[2 * i + 1] as number,
      r: (positions[2 * i] as number) + (input.width[i] as number),
      b: (positions[2 * i + 1] as number) + (input.height[i] as number),
    };
    const own = table.groupId !== undefined && known.has(table.groupId) ? table.groupId : undefined;
    for (const [id, box] of boxes) if (id !== own && inside(rect, box)) foreign++;
  });
  const list = [...boxes.values()];
  let between = 0;
  for (let a = 0; a < list.length; a++)
    for (let b = a + 1; b < list.length; b++)
      if (inside(list[a] as Rect, list[b] as Rect)) between++;
  return {
    input,
    positions,
    boxes,
    overlaps: countOverlaps(positions, input),
    foreign,
    between,
  };
}

function expectClean(schema: Schema) {
  const m = measure(schema);
  expect(m.overlaps).toBe(0);
  expect(m.foreign).toBe(0);
  expect(m.between).toBe(0);
  for (let i = 0; i < m.positions.length; i++) expect(Number.isInteger(m.positions[i])).toBe(true);
  return m;
}

function table(id: string, columns: number, groupId?: string): Table {
  return {
    id,
    physicalName: id,
    columns: Array.from({ length: columns }, (_, c) => ({
      id: `${id}.c${c}`,
      physicalName: `column_${c}`,
      dataType: 'INT',
      nullable: c > 0,
      primaryKey: c === 0,
    })),
    ...(groupId === undefined ? {} : { groupId }),
  };
}

function rel(parent: string, child: string): Relationship {
  return {
    id: `${parent}->${child}`,
    parentTableId: parent,
    parentColumnIds: [`${parent}.c0`],
    childTableId: child,
    childColumnIds: [`${child}.c0`],
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
  };
}

function schemaOf(tables: Table[], relationships: Relationship[], groups: Group[]): Schema {
  return { version: 1, tables, relationships, groups, subjectAreas: [] };
}

/** (b) 그룹 셋(A 넷, B 셋, C 다섯), 그룹 없는 테이블 셋, 그룹 안 관계와 그룹 사이 관계가 섞인 입력 */
function threeGroups(): Schema {
  const tables = [
    table('a1', 4, 'A'),
    table('a2', 3, 'A'),
    table('a3', 6, 'A'),
    table('a4', 2, 'A'),
    table('b1', 5, 'B'),
    table('b2', 2, 'B'),
    table('b3', 3, 'B'),
    table('c1', 3, 'C'),
    table('c2', 7, 'C'),
    table('c3', 2, 'C'),
    table('c4', 4, 'C'),
    table('c5', 3, 'C'),
    table('u1', 3),
    table('u2', 5),
    table('u3', 2),
  ];
  const relationships = [
    rel('a1', 'a2'),
    rel('a1', 'a3'),
    rel('a3', 'a4'),
    rel('b1', 'b2'),
    rel('b1', 'b3'),
    rel('c1', 'c2'),
    rel('c2', 'c3'),
    rel('c2', 'c4'),
    rel('c1', 'c5'),
    rel('u1', 'u2'),
    // 그룹 사이·그룹 밖으로 걸린 관계
    rel('a1', 'b1'),
    rel('b3', 'c1'),
    rel('a4', 'c5'),
    rel('u1', 'a2'),
    rel('c3', 'u3'),
  ];
  return schemaOf(tables, relationships, [
    { id: 'A', name: 'A' },
    { id: 'B', name: 'B' },
    { id: 'C', name: 'C' },
  ]);
}

describe('그룹을 아는 배치 (AC-LAY-012)', () => {
  it('buildLayoutInput은 모델에 있는 그룹만 덩어리 번호(그룹 목록 순서)로, 나머지는 -1로 채운다', () => {
    const schema = schemaOf(
      [table('x', 2, 'G2'), table('y', 2), table('z', 2, 'missing'), table('w', 2, 'G1')],
      [],
      [
        { id: 'G1', name: 'g1' },
        { id: 'G2', name: 'g2' },
      ],
    );
    expect(Array.from(buildLayoutInput(schema).cluster ?? [])).toEqual([1, -1, -1, 0]);
  });

  it.each(FIXTURES)(
    '(a) %s: 테이블 겹침 0, 남의 그룹 상자와 겹치는 테이블 0, 그룹 상자끼리 겹침 0',
    (name) => {
      const schema = fixture(name);
      const m = expectClean(schema);
      expect(m.boxes.size).toBe(schema.groups.length);
    },
  );

  it('(b) 그룹 셋과 그룹 사이 관계: 겹침 0, 그룹 사이 관계는 덩어리를 잇지 않는다', () => {
    const schema = threeGroups();
    const m = expectClean(schema);
    expect(m.boxes.size).toBe(3);
    // 덩어리가 이어지지 않으므로 묶음은 그룹·그룹 없음 안에서만 생긴다: A 하나, B 하나, C 하나, u1-u2 하나, u3 하나
    const { components } = layoutSchema(schema);
    expect(components.map((c) => c.size).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('(c) 없는 그룹을 가리키는 테이블은 그룹 없음으로 놓인다(그 ID를 지운 것과 같은 위치)', () => {
    const base = threeGroups();
    const dangling: Schema = {
      ...base,
      tables: base.tables.map((t) => (t.id === 'u2' ? { ...t, groupId: 'nowhere' } : t)),
    };
    expectClean(dangling);
    expect(buildLayoutInput(dangling).cluster?.[13]).toBe(-1);
    expect(layoutSchema(dangling).positions).toEqual(layoutSchema(base).positions);
  });

  it('(d) 소속 없는 빈 그룹은 결과에 영향이 없다', () => {
    const base = threeGroups();
    const withEmpty: Schema = {
      ...base,
      groups: [{ id: 'E', name: 'empty' }, ...base.groups, { id: 'E2', name: 'empty2' }],
    };
    expectClean(withEmpty);
    expect(layoutSchema(withEmpty).positions).toEqual(layoutSchema(base).positions);
  });

  it('(e) 접힌 그룹도 펼친 그룹과 같은 덩어리로 놓인다', () => {
    const base = threeGroups();
    const collapsed: Schema = {
      ...base,
      groups: base.groups.map((g) => (g.id === 'B' ? { ...g, collapsed: true } : g)),
    };
    expectClean(collapsed);
    expect(layoutSchema(collapsed).positions).toEqual(layoutSchema(base).positions);
  });

  it('(f) 그룹 안 관계가 없는 그룹: 테이블마다 묶음, 그룹 안에서 모여 겹침 0', () => {
    const schema = schemaOf(
      [
        table('p1', 3, 'P'),
        table('p2', 5, 'P'),
        table('p3', 2, 'P'),
        table('p4', 4, 'P'),
        table('q1', 3),
        table('q2', 2),
      ],
      [rel('q1', 'p1'), rel('p2', 'q2'), rel('q1', 'q2')],
      [{ id: 'P', name: 'P' }],
    );
    const m = expectClean(schema);
    expect(m.boxes.size).toBe(1);
    expect(layoutSchema(schema).components).toHaveLength(5);
  });

  it('모든 테이블이 그룹 하나: 그룹 덩어리 하나, 겹침 0', () => {
    const schema = relayoutSchema(9, { group: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    const m = expectClean(schema);
    expect(m.boxes.size).toBe(1);
  });

  it.each(FIXTURES)('(g) 그룹을 뺀 %s는 그룹 덩어리 전(M2) 결과와 같다', (name) => {
    const { positions } = layoutSchema(stripGroups(fixture(name)));
    expect(Array.from(positions)).toEqual(M2_GOLDEN[name]);
  });

  it('(g) 그룹 없는 스키마는 덩어리 배열이 있든 없든 같은 위치다', () => {
    const schema = stripGroups(fixture('t5-shop'));
    const input = buildLayoutInput(schema);
    const without: LayoutInput = { ...input, cluster: undefined };
    expect(input.cluster).toBeDefined();
    expect(layoutTables(input).positions).toEqual(layoutTables(without).positions);
  });
});

describe('워커 요청의 덩어리 배열 (R10)', () => {
  const schema = threeGroups();
  const input = buildLayoutInput(schema);

  function requestOf(): LayoutRequest {
    return {
      id: 1,
      kind: 'all',
      width: input.width,
      height: input.height,
      edgeParent: input.edgeParent,
      edgeChild: input.edgeChild,
      ...(input.cluster === undefined ? {} : { cluster: input.cluster }),
      tables: new Int32Array(0),
      positions: new Float64Array(2 * input.ids.length).fill(NaN),
    };
  }

  it('워커 계산은 덩어리 배열을 받아 layoutTables와 같은 위치를 내고, transfer에 그 버퍼를 넣는다', () => {
    const request = requestOf();
    expect(runLayoutRequest(request)).toEqual(layoutTables(input).positions);
    expect(layoutRequestTransfer(request)).toContain(input.cluster?.buffer);
  });

  it('편집기는 buildLayoutInput과 같은 덩어리 배열을 워커 요청에 넣는다', () => {
    const fake = createFakeLayoutWorkers();
    const grouped = relayoutSchema(6, { group: [2, 3] });
    createErd(createFakeDomHost().container, {
      schema: grouped,
      fonts: { webFonts: [] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      layoutWorker: fake.factory,
    } as InternalCreateErdOptions);
    const req = fake.requests()[0] as LayoutRequest;
    expect(Array.from(req.cluster ?? [])).toEqual(
      Array.from(buildLayoutInput(grouped).cluster ?? []),
    );
    expect(Array.from(req.cluster ?? [])).toEqual([-1, 0, 0, -1, -1, -1]);
    expect(fake.workers[0]?.transfers[0]).toContain(req.cluster?.buffer);
  });
});
