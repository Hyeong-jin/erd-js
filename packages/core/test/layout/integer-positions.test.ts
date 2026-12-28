// 정수 좌표 (SPEC-LAYOUT-001 AC-LAY-007, REQ-LAY-007, design.md D-5).
// 새로 계산한 x·y는 모두 정수이고, 계산하지 않은 테이블의 소수 자리는 그대로다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateBenchmarkSchema, DEFAULT_SEED } from '@erd-js/bench-data';
import { parseErd } from '../../src/formats/erd/parse.js';
import {
  buildLayoutInput,
  layoutPending,
  layoutSchema,
  layoutSelection,
  layoutTables,
} from '../../src/layout/index.js';
import type { LayoutInput } from '../../src/layout/index.js';
import { countOverlaps } from '../support/layout-metrics.js';

const allIntegers = (values: ArrayLike<number>): boolean =>
  Array.from(values).every((v) => Number.isInteger(v));

/** 폭·높이가 소수인 테이블 여섯(측정 크기를 흉내 냄)과 관계 셋 */
const fractional: LayoutInput = {
  ids: ['a', 'b', 'c', 'd', 'e', 'f'],
  width: Float64Array.from([123.4, 151.7, 98.25, 210.5, 133.3, 177.9]),
  height: Float64Array.from([61.3, 83.5, 105.75, 49.1, 72.2, 94.6]),
  edgeParent: Int32Array.from([0, 0, 1]),
  edgeChild: Int32Array.from([1, 2, 3]),
};

describe('정수 좌표 (AC-LAY-007)', () => {
  it.each(['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'])(
    '픽스처 %s: layoutSchema의 모든 좌표가 정수다',
    (name) => {
      const text = readFileSync(new URL(`./fixtures/aspect/${name}.erd`, import.meta.url), 'utf8');
      expect(allIntegers(layoutSchema(parseErd(text).schema).positions)).toBe(true);
    },
  );

  it('AC-CORE-022 프로필 하나(테이블 1,000개): 모든 좌표가 정수이고 겹침이 0이다', () => {
    // 생성기는 늘 1만 개를 만든다. 앞 1,000개만 쓰고, 끝이 빠진 관계는 입력 준비가 버린다.
    const full = generateBenchmarkSchema({ profile: 'mixed', seed: DEFAULT_SEED });
    const schema = { ...full, tables: full.tables.slice(0, 1000) };
    const result = layoutSchema(schema, {
      budgets: { layer: Infinity, crossing: Infinity, coordinate: Infinity, total: Infinity },
    });
    expect(allIntegers(result.positions)).toBe(true);
    expect(countOverlaps(result.positions, buildLayoutInput(schema))).toBe(0);
  });

  it('크기가 소수여도 layoutTables 좌표는 정수이고 겹침이 0이다', () => {
    const result = layoutTables(fractional);
    expect(allIntegers(result.positions)).toBe(true);
    expect(countOverlaps(result.positions, fractional)).toBe(0);
  });

  it('layoutPending·layoutSelection은 새 자리만 정수로 내고, 계산하지 않은 소수 자리는 그대로 둔다', () => {
    // a·b·c는 소수 자리(Float32로 정확히 나타나는 값), d·e·f는 계산 대상
    const positions = Float64Array.from([
      10.5,
      20.25,
      300.75,
      40.5,
      600.125,
      80.375,
      NaN,
      NaN,
      NaN,
      NaN,
      NaN,
      NaN,
    ]);
    const pending = layoutPending(fractional, [3, 4, 5], positions);
    expect(Array.from(pending.positions.slice(0, 6))).toEqual(Array.from(positions.slice(0, 6)));
    expect(allIntegers(pending.positions.slice(6))).toBe(true);
    expect(countOverlaps(pending.positions, fractional)).toBe(0);

    const placed = Float64Array.from(pending.positions);
    placed[6] = 15.5; // d를 소수 자리로 옮겨 선택 배치의 기준점이 소수가 되게 한다
    const selection = layoutSelection(fractional, [3, 4, 5], placed);
    expect(Array.from(selection.positions.slice(0, 6))).toEqual(Array.from(positions.slice(0, 6)));
    expect(allIntegers(selection.positions.slice(6))).toBe(true);
    expect(countOverlaps(selection.positions, fractional)).toBe(0);
  });
});
