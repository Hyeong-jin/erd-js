// SPEC-LAYOUT-001 AC-LAY-033 1만 개 성능 — M7 몫(편집기 선택 배치 50개·5,000개), M8 몫(선택 없는 겹침 풀기, CLI용 .erd).
// 기준 기기 측정이라 ERD_LAYOUT_BENCH=1일 때만 돈다(legacy-corpus.test.ts의 it.skipIf와 같은 방식). ci:local은 이 변수를 두지 않는다.
// 실행: ERD_LAYOUT_BENCH=1 pnpm --filter @erd-js/core exec vitest run test/layout/overlap-scale.test.ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import { buildLayoutInput } from '../../src/layout/input.js';
import type { LayoutInput } from '../../src/layout/input.js';
import { layoutSchema } from '../../src/layout/layout.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { arrangeSelection, overlappingTables, resolveOverlaps } from '../../src/layout/overlap.js';
import { serializeErd } from '../../src/model/index.js';
import type { Schema } from '../../src/model/types.js';
import { breadthFirstSelection, connectedComponents } from '../support/layout-metrics.js';

const BENCH = Boolean(process.env.ERD_LAYOUT_BENCH);
const UNLIMITED = {
  layer: Infinity,
  crossing: Infinity,
  coordinate: Infinity,
  total: Infinity,
} as const;
const TIMEOUT = 600_000;

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;

let prepared: { schema: Schema; input: LayoutInput; positions: Float64Array } | null = null;
function mixed() {
  if (prepared) return prepared;
  const schema = generateBenchmarkSchema({ profile: 'mixed', seed: DEFAULT_SEED });
  const positions = Float64Array.from(layoutSchema(schema, { budgets: UNLIMITED }).positions);
  prepared = { schema, input: buildLayoutInput(schema), positions };
  return prepared;
}

/**
 * AC-LAY-028 (b)와 같은 방법: 가장 큰 묶음에서 ID 사전 순 첫 표부터 너비 우선. 그 묶음이 count보다 작으면
 * (mixed의 가장 큰 묶음은 4,000개) 다음으로 큰 묶음(같은 크기면 첫 ID 순)에서 같은 방법으로 이어 고른다
 */
function select(schema: Schema, count: number): number[] {
  const ids = schema.tables.map((t) => t.id);
  const byId = (a: number, b: number) => ((ids[a] as string) < (ids[b] as string) ? -1 : 1);
  const components = connectedComponents(schema)
    .map((c) => [...c].sort(byId))
    .sort((a, b) => b.length - a.length || byId(a[0] as number, b[0] as number));
  const out: number[] = [];
  for (const c of components) {
    if (out.length >= count) break;
    out.push(...breadthFirstSelection(schema, c[0] as number, count - out.length));
  }
  return out;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const near = (a: Box, b: Box, g: number) =>
  a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;

/** AC-LAY-033 (0.2.2·0.2.3) 결과 판정. 격자 버킷으로 이웃만 본다 */
function judge(
  input: LayoutInput,
  before: Float64Array,
  selected: readonly number[],
  result: ReturnType<typeof arrangeSelection>,
): void {
  const n = input.ids.length;
  const p = result.positions;
  const box = (i: number): Box => ({
    x: p[2 * i] as number,
    y: p[2 * i + 1] as number,
    w: input.width[i] as number,
    h: input.height[i] as number,
  });
  const chosen = new Set(selected);
  const whole = new Set(result.overlap.wholeGroups);
  const inWhole = (i: number) => whole.has(input.cluster?.[i] ?? -2);
  const moved = new Set(result.overlap.moved);
  // 격자 버킷(칸 512)
  const CELL = 512;
  const buckets = new Map<string, number[]>();
  const keys = (b: Box, pad: number) => {
    const out: string[] = [];
    for (let cx = Math.floor((b.x - pad) / CELL); cx <= Math.floor((b.x + b.w + pad) / CELL); cx++)
      for (
        let cy = Math.floor((b.y - pad) / CELL);
        cy <= Math.floor((b.y + b.h + pad) / CELL);
        cy++
      )
        out.push(`${cx},${cy}`);
    return out;
  };
  for (let i = 0; i < n; i++) {
    for (const k of keys(box(i), 0)) {
      const list = buckets.get(k) ?? [];
      list.push(i);
      buckets.set(k, list);
    }
  }
  const neighbours = (i: number, pad: number) => {
    const out = new Set<number>();
    for (const k of keys(box(i), pad))
      for (const j of buckets.get(k) ?? []) if (j !== i) out.add(j);
    return out;
  };
  let crossOrInner = 0;
  for (const i of selected) {
    for (const j of neighbours(i, 0)) if (overlaps(box(i), box(j))) crossOrInner++;
  }
  expect(crossOrInner, '선택한 표끼리·선택과 선택 밖 사이 겹침').toBe(0);
  let closePushed = 0;
  let unpushedChanged = 0;
  let selectedChanged = 0;
  for (let i = 0; i < n; i++) {
    if (inWhole(i)) continue;
    if (chosen.has(i)) {
      if (p[2 * i] !== result.placed[2 * i] || p[2 * i + 1] !== result.placed[2 * i + 1])
        selectedChanged++;
      continue;
    }
    if (moved.has(i)) {
      for (const j of neighbours(i, 40)) if (near(box(i), box(j), 40)) closePushed++;
    } else if (
      p[2 * i] !== Math.fround(before[2 * i] as number) ||
      p[2 * i + 1] !== Math.fround(before[2 * i + 1] as number)
    ) {
      unpushedChanged++;
    }
  }
  expect(closePushed, '밀린 표의 간격 40 미만').toBe(0);
  expect(unpushedChanged, '밀리지 않은 선택 밖 표의 자리 바뀜').toBe(0);
  expect(selectedChanged, '선택한 표가 밀어내기 전 결과와 다름').toBe(0);
}

describe('AC-LAY-033 1만 개 성능(M7: 편집기 선택 배치)', () => {
  for (const count of [50, 5_000]) {
    const bound = count === 50 ? 2_000 : 10_000;
    it.skipIf(!BENCH)(
      `mixed 1만 개에서 너비 우선 ${count}개 선택 배치 ≤ ${bound} ms(세 번 중앙값), 결과 판정`,
      () => {
        const { schema, input, positions } = mixed();
        const selected = select(schema, count);
        expect(selected).toHaveLength(count);
        const times: number[] = [];
        let last: ReturnType<typeof arrangeSelection> | null = null;
        for (let k = 0; k < 3; k++) {
          const start = performance.now();
          last = arrangeSelection(input, selected, positions, { budgets: UNLIMITED });
          times.push(performance.now() - start);
        }
        const result = last as ReturnType<typeof arrangeSelection>;
        console.info(
          `[AC-LAY-033 select ${count}] ms ${times.map((t) => t.toFixed(0)).join(', ')} median ${median(times).toFixed(0)}; ` +
            `pushed ${result.overlap.moved.length}, whole groups ${JSON.stringify(result.overlap.wholeGroups)}, steps ${result.overlap.steps}; ` +
            `node ${process.version} ${process.platform}-${process.arch}`,
        );
        judge(input, positions, selected, result);
        expect(median(times)).toBeLessThanOrEqual(bound);
      },
      TIMEOUT,
    );
  }
});

/**
 * M8 몫(AC-LAY-033 겹침 풀기): ID 사전 순으로 매 10번째 표 1,000개를 그다음 표(사전 순)의 자리로 옮겨 겹침을 만든다.
 * 같은 스키마를 .erd로 써 두어 CLI 측정(`/usr/bin/time -l node packages/cli/dist/cli.js layout --fix-overlaps <file>`)에 쓴다
 */
function overlapCase() {
  const { schema, input, positions } = mixed();
  const order = schema.tables
    .map((_, i) => i)
    .sort((a, b) => ((schema.tables[a]?.id as string) < (schema.tables[b]?.id as string) ? -1 : 1));
  const start = Float64Array.from(positions);
  const shifted: number[] = [];
  for (let k = 9; k < order.length; k += 10) {
    const t = order[k] as number;
    const to = order[(k + 1) % order.length] as number;
    start[2 * t] = positions[2 * to] as number;
    start[2 * t + 1] = positions[2 * to + 1] as number;
    shifted.push(t);
  }
  const tables = schema.tables.map((t, i) => ({
    ...t,
    position: { x: start[2 * i] as number, y: start[2 * i + 1] as number },
  }));
  return { schema: { ...schema, tables }, input, start, shifted };
}

describe('AC-LAY-033 1만 개 성능(M8: 선택 없는 겹침 풀기)', () => {
  it.skipIf(!BENCH)(
    'mixed 1만 개에서 1,000개를 겹치게 한 뒤 겹침 풀기 ≤ 10,000 ms(세 번 중앙값), 결과 판정, CLI용 .erd를 쓴다',
    () => {
      const { schema, input, start, shifted } = overlapCase();
      expect(shifted).toHaveLength(1_000);
      const n = input.ids.length;
      const group = input.cluster ?? new Int32Array(n).fill(-1);
      const times: number[] = [];
      let result: Float64Array | null = null;
      let flags: Uint8Array | null = null;
      for (let k = 0; k < 3; k++) {
        const begin = performance.now();
        flags = overlappingTables(start, input.width, input.height, group, {});
        result = Float64Array.from(
          resolveOverlaps({
            positions: start,
            width: input.width,
            height: input.height,
            group,
            movable: flags,
            mode: 'extract',
          }).positions,
        );
        times.push(performance.now() - begin);
      }
      const p = result as Float64Array;
      const initially = flags as Uint8Array;
      // 그룹 통째 옮김: 소속 모두가 같은 거리만큼 옮겨진 그룹. 그 소속은 "겹친 표만 옮김" 판정에서 뺀다(L22)
      const delta = (i: number) =>
        `${(p[2 * i] as number) - (start[2 * i] as number)},${(p[2 * i + 1] as number) - (start[2 * i + 1] as number)}`;
      const groupDelta = new Map<number, string | null>();
      for (let i = 0; i < n; i++) {
        const g = group[i] as number;
        if (g < 0) continue;
        const d = delta(i);
        const seen = groupDelta.get(g);
        groupDelta.set(g, seen === undefined || seen === d ? d : null);
      }
      const wholeMoved = (i: number) => {
        const d = groupDelta.get(group[i] as number);
        return typeof d === 'string' && d !== '0,0';
      };
      let movedNotOverlapping = 0;
      let moved = 0;
      for (let i = 0; i < n; i++) {
        const changed = p[2 * i] !== start[2 * i] || p[2 * i + 1] !== start[2 * i + 1];
        if (!changed) continue;
        moved++;
        if (initially[i] !== 1 && !wholeMoved(i)) movedNotOverlapping++;
      }
      const after = overlappingTables(p, input.width, input.height, group, {});
      const remaining = after.reduce((s, f) => s + f, 0);
      console.info(
        `[AC-LAY-033 fix-overlaps] ms ${times.map((t) => t.toFixed(0)).join(', ')} median ${median(times).toFixed(0)}; ` +
          `flagged ${initially.reduce((s, f) => s + f, 0)}, moved ${moved}, moved-not-flagged ${movedNotOverlapping}, remaining ${remaining}; ` +
          `node ${process.version} ${process.platform}-${process.arch}`,
      );
      expect(remaining, '결과의 겹침').toBe(0);
      expect(movedNotOverlapping, '처음에 겹치지 않던 표가 옮겨짐(그룹 통째 옮김 소속 제외)').toBe(
        0,
      );
      expect(median(times)).toBeLessThanOrEqual(10_000);
      const dir = new URL('../../../../.local/verify/SPEC-LAYOUT-001/play/', import.meta.url);
      mkdirSync(dir, { recursive: true });
      writeFileSync(new URL('m8-scale-overlaps.erd', dir), serializeErd(schema));
    },
    TIMEOUT,
  );
});
