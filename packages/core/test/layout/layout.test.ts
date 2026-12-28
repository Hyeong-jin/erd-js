// 자동 배치 단위 시험 (REQ-CORE-022, design.md §9.1·§9.4·§9.5).
// 인수 기준 AC-CORE-022 (1)~(3)의 1만 테이블 판정은 acceptance-m7.test.ts에 있다.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT_BUDGETS,
  baselineGridLayout,
  buildLayoutInput,
  estimateTableSize,
  layoutSchema,
  layoutTables,
} from '../../src/layout/index.js';
import type { LayoutResult } from '../../src/layout/index.js';
import type { Relationship, Schema, Table } from '../../src/model/index.js';
import { NOTATION } from '../../src/render/notation.config.js';
import {
  DEFAULT_SIZE_VIEW,
  estimateTextWidth,
  measureTable,
} from '../../src/render/table-metrics.js';
import {
  countOverlaps,
  meanRelationshipLength,
  relationshipEnds,
} from '../support/layout-metrics.js';
import { randomSchema } from '../support/random-schema.js';
import { chainSchema, makeSchema, steppingClock } from './fixtures.js';

const UNLIMITED = {
  layer: Infinity,
  crossing: Infinity,
  coordinate: Infinity,
  total: Infinity,
} as const;

function overlapsOf(schema: Schema, result: LayoutResult): number {
  return countOverlaps(result.positions, buildLayoutInput(schema));
}

const yOf = (result: LayoutResult, i: number): number => result.positions[2 * i + 1] as number;

/** 공유 크기 모듈이 기본 글자 폭·기본 보기로 낸 크기(SPEC-LAYOUT-001 L11) */
function moduleSize(table: Table): { width: number; height: number } {
  const { width, height } = measureTable(table, DEFAULT_SIZE_VIEW, estimateTextWidth);
  return { width, height };
}

describe('입력 준비 — 테이블 크기 추정과 관계 끝점 (design.md §9.1)', () => {
  // SPEC-LAYOUT-001 L11(D.2): 크기 기대는 공유 크기 모듈(머리·행 높이·최소 폭 NOTATION, 칸 규칙 measureTable)에서 셈한다.
  // 한 인자 호출은 기본 글자 폭(넓은 글자 1 em, 나머지 0.6 em, 렌더러 기본과 같음)과 보기 설정 없는 스키마의 보기(논리명, 모든 항목)다
  it('높이는 머리 + 보이는 컬럼마다 행 높이, 너비는 렌더러 칸 규칙의 가장 긴 줄(최소 폭 이상, 상한 없음)', () => {
    const narrow: Table = { id: 'a', physicalName: 'abc', columns: [] };
    expect(estimateTableSize(narrow)).toEqual({
      width: NOTATION.row.minWidth,
      height: NOTATION.headerHeight,
    });

    const wide: Table = {
      id: 'b',
      physicalName: 'x'.repeat(30),
      columns: [
        { id: 'b.1', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
        { id: 'b.2', physicalName: 'n', dataType: 'INT', nullable: true, primaryKey: false },
      ],
    };
    expect(estimateTableSize(wide)).toEqual(moduleSize(wide));
    expect(estimateTableSize(wide).height).toBe(NOTATION.headerHeight + 2 * NOTATION.rowHeight);
    // 머리 글('x' 30개, 글자마다 13px × 0.6을 더함)이 가장 긴 줄이다: 왼쪽 글자 자리 + 글 폭 + 오른쪽 여백
    expect(estimateTableSize(wide).width).toBe(
      Math.ceil(
        NOTATION.row.headerLeft + estimateTextWidth('x'.repeat(30), 13) + NOTATION.row.rightPadding,
      ),
    );

    const korean: Table = {
      id: 'c',
      physicalName: 'c',
      columns: [
        {
          id: 'c.1',
          logicalName: '회원번호',
          physicalName: 'member_no',
          dataType: 'VARCHAR',
          nullable: false,
          primaryKey: true,
        },
      ],
    };
    expect(estimateTableSize(korean)).toEqual(moduleSize(korean));
    expect(estimateTableSize(korean).height).toBe(NOTATION.headerHeight + NOTATION.rowHeight);

    // 폭 상한이 없다(옛 어림의 420 상한은 렌더러와 달랐다): 한글 40자 머리 = 40 × 13 px
    const huge: Table = { id: 'd', physicalName: 'd', logicalName: '가'.repeat(40), columns: [] };
    expect(estimateTableSize(huge).width).toBe(
      Math.ceil(NOTATION.row.headerLeft + 40 * 13 + NOTATION.row.rightPadding),
    );
  });

  it('입력은 테이블 순서대로 ID·크기를 담고, 두 끝 테이블이 모두 있는 관계만 끝점 배열에 넣는다(자기 참조 포함)', () => {
    const schema = makeSchema(
      [
        ['a', 1],
        ['b', 3],
        ['c', 1],
      ],
      [
        ['a', 'b'],
        ['c', 'c'],
      ],
    );
    schema.relationships.push({
      ...(schema.relationships[0] as Relationship),
      id: 'broken',
      childTableId: 'zzz',
    });
    const input = buildLayoutInput(schema);
    expect(input.ids).toEqual(['a', 'b', 'c']);
    const { headerHeight: H, rowHeight: R } = NOTATION;
    expect(Array.from(input.height)).toEqual([H + R, H + 4 * R, H + 2 * R]);
    expect(Array.from(input.edgeParent)).toEqual([0, 2]);
    expect(Array.from(input.edgeChild)).toEqual([1, 2]);
  });

  it('크기 공급자가 값을 주면 그 값을 쓰고, undefined를 주면 추정값을 쓴다 (SPEC-ENGINE-001 측정값 주입 자리)', () => {
    const schema = makeSchema([
      ['a', 1],
      ['b', 1],
    ]);
    const seen: Array<[string, number]> = [];
    const input = buildLayoutInput(schema, {
      sizeOf: (table, index) => {
        seen.push([table.id, index]);
        return table.id === 'a' ? { width: 333.5, height: 77 } : undefined;
      },
    });
    expect(seen).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
    expect([input.width[0], input.height[0]]).toEqual([333.5, 77]);
    const b = moduleSize(schema.tables[1] as Table);
    expect([input.width[1], input.height[1]]).toEqual([b.width, b.height]);
  });

  it('크기 공급자가 유한한 양수가 아닌 크기를 주면 RangeError로 거부한다', () => {
    const schema = makeSchema([['a', 1]]);
    for (const bad of [
      { width: -1, height: 10 },
      { width: 10, height: Number.NaN },
      { width: Infinity, height: 10 },
    ]) {
      expect(() => buildLayoutInput(schema, { sizeOf: () => bad })).toThrow(RangeError);
    }
  });
});

describe('전체 배치 — 후보 A 파이프라인과 결과 기록 (design.md §9.1·§9.5)', () => {
  it('빈 스키마는 빈 결과를 돌려준다', () => {
    const result = layoutSchema(makeSchema([]));
    expect(result.positions).toBeInstanceOf(Float32Array);
    expect(result.positions.length).toBe(0);
    expect(result.components).toEqual([]);
  });

  it('결과는 테이블 순서의 x, y를 담은 Float32Array 하나와 연결 묶음마다의 기록이다', () => {
    const schema = makeSchema(
      [
        ['a', 1],
        ['b', 2],
        ['c', 3],
        ['d', 1],
      ],
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
    );
    const result = layoutSchema(schema);
    expect(result.positions).toBeInstanceOf(Float32Array);
    expect(result.positions.length).toBe(8);
    expect(Array.from(result.componentOf)).toEqual([0, 0, 1, 1]);
    expect(result.components.map((c) => [c.firstTable, c.size])).toEqual([
      [0, 2],
      [2, 2],
    ]);
    for (const record of result.components) {
      expect(record.path).toBe('A');
      expect(record.reason).toBe('sizeThreshold');
      expect(record.exceeded).toBeUndefined();
      for (const value of Object.values(record.stages)) expect(Number.isFinite(value)).toBe(true);
    }
    for (const value of Object.values(result.timings)) expect(value).toBeGreaterThanOrEqual(0);
    expect(overlapsOf(schema, result)).toBe(0);
  });

  it('테이블 1개짜리 묶음, 고립 테이블, 자기 참조만 있는 테이블이 겹침 없이 놓인다 (acceptance.md §2 경계 사례)', () => {
    const schema = makeSchema(
      [
        ['solo', 4],
        ['self', 6],
        ['p', 2],
        ['q', 9],
        ['lonely', 1],
      ],
      [
        ['self', 'self'],
        ['p', 'q'],
        ['self', 'self'],
      ],
    );
    const result = layoutSchema(schema);
    expect(result.components.length).toBe(4);
    expect(overlapsOf(schema, result)).toBe(0);
  });

  it('부모는 자식보다 위 또는 왼쪽 층에 놓인다', () => {
    const schema = makeSchema(
      [
        ['a', 1],
        ['b', 1],
        ['c', 1],
        ['d', 1],
      ],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'd'],
        ['d', 'c'],
      ],
    );
    const result = layoutSchema(schema);
    // 층 0: a, 층 1: b·d, 층 2: c. 묶음마다 위→아래와 왼쪽→오른쪽 가운데 하나를 고른다(SPEC-LAYOUT-001 L6, REQ-LAY-006).
    // 위→아래면 부모 위쪽 변이 자식보다 위, 왼쪽→오른쪽이면 부모 왼쪽 변이 자식보다 왼쪽이다.
    const direction = result.components[0]?.direction;
    expect(['down', 'right']).toContain(direction);
    const along = direction === 'right' ? 0 : 1;
    const at = (i: number): number => result.positions[2 * i + along] as number;
    expect(at(0)).toBeLessThan(at(1));
    expect(at(0)).toBeLessThan(at(3));
    expect(at(1)).toBeLessThan(at(2));
    expect(at(3)).toBeLessThan(at(2));
  });

  it('고리가 있는 묶음도 고리를 끊어 계층 배치(A)로 놓고 겹침이 없다', () => {
    const schema = makeSchema(
      [
        ['a', 1],
        ['b', 2],
        ['c', 3],
        ['d', 1],
      ],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
        ['c', 'd'],
        ['d', 'b'],
      ],
    );
    const result = layoutSchema(schema);
    expect(result.components.map((c) => c.path)).toEqual(['A']);
    expect(overlapsOf(schema, result)).toBe(0);
    // 고리가 끊겨 층이 둘 이상 생긴다(모두 한 줄이 아니다)
    expect(new Set([0, 1, 2, 3].map((i) => yOf(result, i))).size).toBeGreaterThan(1);
  });

  it('2만 개 사슬과 2만 개 고리도 재귀 없이(스택 넘침 없이) 배치한다', () => {
    const chain = chainSchema(20_000);
    const ring = chainSchema(20_000, 'r');
    ring.relationships.push({
      ...(ring.relationships[0] as Relationship),
      id: 'close',
      parentTableId: 'r19999',
      childTableId: 'r0',
      childColumnIds: ['r0.c1'],
    });
    for (const schema of [chain, ring]) {
      const result = layoutSchema(schema, { budgets: UNLIMITED });
      expect(result.components.map((c) => [c.path, c.size])).toEqual([['A', 20_000]]);
      expect(overlapsOf(schema, result)).toBe(0);
    }
  });

  it('무작위 스키마 300개에서 겹침이 0이고, 경로는 A뿐이다(B 크기 기준 ∞, 기본 예산)', () => {
    for (let seed = 0; seed < 300; seed++) {
      const schema = randomSchema(seed);
      const result = layoutSchema(schema);
      expect(overlapsOf(schema, result), `seed ${seed}`).toBe(0);
      for (const record of result.components) expect(record.path, `seed ${seed}`).toBe('A');
    }
  });

  it('같은 입력과 옵션이면 위치가 바이트 단위로 같다(결정성)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const schema = randomSchema(seed);
      const first = layoutSchema(schema, { budgets: UNLIMITED });
      const second = layoutSchema(JSON.parse(JSON.stringify(schema)) as Schema, {
        budgets: UNLIMITED,
      });
      expect(new Uint8Array(second.positions.buffer)).toEqual(
        new Uint8Array(first.positions.buffer),
      );
    }
    const input = buildLayoutInput(chainSchema(500));
    const a = layoutTables(input, { budgets: UNLIMITED });
    const b = layoutTables(input, { budgets: UNLIMITED });
    expect(Array.from(b.positions)).toEqual(Array.from(a.positions));
  });

  it('관계로 이어진 테이블을 기준 격자보다 가깝게 놓는다(작은 스키마)', () => {
    const schema = makeSchema(
      Array.from({ length: 40 }, (_, i): [string, number] => [`t${String(i).padStart(2, '0')}`, 3]),
      Array.from({ length: 13 }, (_, i): [string, string] => [
        `t${String(i * 3).padStart(2, '0')}`,
        `t${String(39 - i).padStart(2, '0')}`,
      ]),
    );
    const input = buildLayoutInput(schema);
    const ends = relationshipEnds(schema);
    const layout = layoutSchema(schema, { budgets: UNLIMITED });
    expect(meanRelationshipLength(layout.positions, input, ends)).toBeLessThan(
      meanRelationshipLength(baselineGridLayout(input), input, ends),
    );
  });
});

describe('시간 예산과 대체 경로 (design.md §9.1·§9.5, spec.md §2 "대체 경로")', () => {
  it('기본 예산은 §9.1 확정값이다: 층 500, 교차 1,000, 좌표 500, 전체 10,000, 여유 1,000 ms', () => {
    expect(DEFAULT_LAYOUT_BUDGETS).toEqual({
      layer: 500,
      crossing: 1_000,
      coordinate: 500,
      total: 10_000,
      reserve: 1_000,
    });
  });

  it.each(['layer', 'crossing', 'coordinate'] as const)(
    '%s 단계 예산을 넘긴 묶음은 격자 배치(C)로 내려가고 이유가 "예산 초과"다',
    (stage) => {
      const schema = chainSchema(30);
      const clock = steppingClock(1);
      const result = layoutSchema(schema, {
        now: clock.now,
        budgets: { ...UNLIMITED, [stage]: 0 },
      });
      expect(result.components).toHaveLength(1);
      expect(result.components[0]).toMatchObject({
        path: 'C',
        reason: 'budgetExceeded',
        exceeded: stage,
      });
      expect(overlapsOf(schema, result)).toBe(0);
    },
  );

  it('예산 검사는 단계 안에서도 한다: 교차 줄이기 도중 예산을 넘기면 나머지 층을 돌지 않고 멈춘다', () => {
    const schema = chainSchema(400);
    // 무제한 예산으로 한 번 돌면 층 단위 검사 때문에 시계를 층 수(400)보다 많이 읽는다.
    const full = steppingClock(1);
    layoutSchema(schema, { now: full.now, budgets: { ...UNLIMITED, total: 1e12 } });
    expect(full.reads()).toBeGreaterThan(400);

    // 교차 줄이기 예산 50(읽기 50번)이면 그 단계 안에서 멈춘다.
    const limited = steppingClock(1);
    const result = layoutSchema(schema, {
      now: limited.now,
      budgets: { ...UNLIMITED, total: 1e12, crossing: 50 },
    });
    expect(result.components[0]).toMatchObject({ path: 'C', exceeded: 'crossing' });
    expect(limited.reads()).toBeLessThan(full.reads() / 2);
    expect(overlapsOf(schema, result)).toBe(0);
  });

  it('남은 전체 예산이 여유 아래로 내려가면 아직 배치하지 않은 묶음은 모두 C(예산 초과)로 가고, 큰 묶음부터 배치한다', () => {
    // 크기가 다른 사슬 묶음 6개. 배열 순서는 크기 순이 아니다.
    const sizes = [5, 40, 1, 25, 60, 12];
    const tables: Array<[string, number]> = [];
    const edges: Array<[string, string]> = [];
    sizes.forEach((size, c) => {
      for (let i = 0; i < size; i++) {
        tables.push([`k${c}_${i}`, 2]);
        if (i > 0) edges.push([`k${c}_${i - 1}`, `k${c}_${i}`]);
      }
    });
    const schema = makeSchema(tables, edges);

    const dry = steppingClock(1);
    layoutSchema(schema, { now: dry.now, budgets: { ...UNLIMITED, total: 1e12, reserve: 0 } });

    const clock = steppingClock(1);
    const result = layoutSchema(schema, {
      now: clock.now,
      budgets: { ...UNLIMITED, total: Math.floor(dry.reads() / 2), reserve: 10 },
    });
    const laidOut = result.components.filter((c) => c.path === 'A');
    const fallback = result.components.filter((c) => c.path === 'C');
    expect(laidOut.length).toBeGreaterThan(0);
    expect(fallback.length).toBeGreaterThan(0);
    for (const record of fallback) {
      expect(record).toMatchObject({ reason: 'budgetExceeded', exceeded: 'total' });
    }
    // 큰 묶음부터: C로 내려간 묶음은 A로 배치된 어느 묶음보다도 크지 않다
    const smallestLaidOut = Math.min(...laidOut.map((c) => c.size));
    const largestFallback = Math.max(...fallback.map((c) => c.size));
    expect(largestFallback).toBeLessThanOrEqual(smallestLaidOut);
    expect(laidOut.some((c) => c.size === 60)).toBe(true);
    expect(overlapsOf(schema, result)).toBe(0);
  });

  it('전체 예산 0이면 모든 묶음이 C(예산 초과, 전체)다 — 실제 시계', () => {
    const schema = makeSchema(
      [
        ['a', 2],
        ['b', 3],
        ['c', 1],
        ['d', 4],
      ],
      [
        ['a', 'b'],
        ['c', 'c'],
      ],
    );
    const result = layoutSchema(schema, { budgets: { total: 0 } });
    expect(result.components.length).toBe(3);
    for (const record of result.components) {
      expect(record).toMatchObject({ path: 'C', reason: 'budgetExceeded', exceeded: 'total' });
    }
    expect(overlapsOf(schema, result)).toBe(0);
  });

  it('여유는 주입할 수 있다: 여유 ∞면 모두 C, 전체 ∞ + 여유 0이면 C가 없다', () => {
    const schema = chainSchema(10);
    expect(layoutSchema(schema, { budgets: { reserve: Infinity } }).components[0]).toMatchObject({
      path: 'C',
      exceeded: 'total',
    });
    expect(
      layoutSchema(schema, { budgets: { total: Infinity, reserve: 0 } }).components[0],
    ).toMatchObject({ path: 'A', reason: 'sizeThreshold' });
  });

  it('전체 예산 시계는 입력 준비 시작부터 잰다: startedAt을 주면 그 시각부터 남은 예산을 계산한다', () => {
    const input = buildLayoutInput(chainSchema(10));
    const clock = steppingClock(1);
    // 입력 준비가 이미 2,000을 썼다고 알려주면, 전체 2,500 − 여유 1,000 아래로 곧바로 내려가 C가 된다.
    const late = layoutTables(input, {
      now: clock.now,
      startedAt: -2_000,
      budgets: { total: 2_500 },
    });
    expect(late.components[0]).toMatchObject({ path: 'C', exceeded: 'total' });
    expect(late.timings.prepare).toBeGreaterThanOrEqual(2_000);
    const fresh = layoutTables(input, { now: steppingClock(1).now, budgets: { total: 2_500 } });
    expect(fresh.components[0]).toMatchObject({ path: 'A' });
  });

  it('예산이 음수이거나 NaN이면 RangeError로 거부한다', () => {
    const schema = chainSchema(3);
    for (const budgets of [
      { layer: -1 },
      { crossing: Number.NaN },
      { total: -5 },
      { reserve: Number.NaN },
    ]) {
      expect(() => layoutSchema(schema, { budgets })).toThrow(RangeError);
    }
  });

  it('워커로 넘어온 입력의 배열 길이가 맞지 않거나 관계 끝점이 범위를 벗어나면 RangeError로 거부한다', () => {
    const input = buildLayoutInput(chainSchema(3));
    expect(() => layoutTables({ ...input, width: new Float64Array(2) })).toThrow(RangeError);
    expect(() => layoutTables({ ...input, edgeChild: new Int32Array(0) })).toThrow(RangeError);
    expect(() => layoutTables({ ...input, edgeParent: Int32Array.from([0, 3]) })).toThrow(
      RangeError,
    );
    expect(() => layoutTables({ ...input, edgeChild: Int32Array.from([1, -1]) })).toThrow(
      RangeError,
    );
  });

  it('대체 경로가 있는 결과도 겹침 0을 지킨다(무작위 스키마 × 단계 예산 0)', () => {
    for (let seed = 0; seed < 100; seed++) {
      const schema = randomSchema(seed);
      const result = layoutSchema(schema, {
        now: steppingClock(1).now,
        budgets: { layer: 0, crossing: 0, coordinate: 0 },
      });
      expect(overlapsOf(schema, result), `seed ${seed}`).toBe(0);
    }
  });
});

describe('기준 격자 배치 (design.md §9.4)', () => {
  it('ID 사전 순, 열 수 ⌈√n⌉, 행 우선, 칸 = (최대 너비 + 40, 최대 높이 + 40), 칸 왼쪽 위', () => {
    const schema = makeSchema([
      ['c', 1],
      ['a', 5],
      ['b', 2],
    ]);
    const input = buildLayoutInput(schema);
    // SPEC-LAYOUT-001 L11(D.2): 칸 크기는 공유 크기 모듈의 최대 너비·높이 + 40
    const cellW = Math.max(...schema.tables.map((t) => moduleSize(t).width)) + 40;
    const cellH = NOTATION.headerHeight + 5 * NOTATION.rowHeight + 40;
    // 순서 a(1번), b(2번), c(0번), 열 2개
    expect(Array.from(baselineGridLayout(input))).toEqual([0, cellH, 0, 0, cellW, 0]);
  });

  it('빈 입력은 빈 배열이다', () => {
    expect(baselineGridLayout(buildLayoutInput(makeSchema([]))).length).toBe(0);
  });
});
