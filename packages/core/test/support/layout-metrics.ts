// 자동 배치 판정용 지표 (acceptance.md AC-CORE-022, design.md §9.4).
// 배치 구현과 따로 이 파일에서 다시 계산한다. 위치 배열은 배치 결과 그대로(Float32Array, [x0, y0, x1, y1, …])다.
import type { Schema } from '../../src/model/index.js';

export interface Boxes {
  readonly width: ArrayLike<number>;
  readonly height: ArrayLike<number>;
}

/**
 * 내부가 겹치는 사각형 쌍의 수. 변만 닿는 것은 겹침이 아니다. 위치가 유한하지 않은 테이블은 뺀다.
 * 한 축으로 정렬해 훑는다. 테이블이 한 줄로 늘어선 결과(긴 사슬)에서 그 축이 퇴화해 쌍 비교가 n²가 되지 않도록,
 * 좌표가 더 넓게 퍼진 축을 고른다.
 */
export function countOverlaps(positions: ArrayLike<number>, boxes: Boxes): number {
  const tables = Array.from({ length: boxes.width.length }, (_, i) => i).filter(
    (i) => Number.isFinite(positions[2 * i]) && Number.isFinite(positions[2 * i + 1]),
  );
  const spread = (axis: 0 | 1): number => {
    let low = Infinity;
    let high = -Infinity;
    for (const i of tables) {
      low = Math.min(low, positions[2 * i + axis] as number);
      high = Math.max(high, positions[2 * i + axis] as number);
    }
    return high - low;
  };
  const along: 0 | 1 = spread(0) >= spread(1) ? 0 : 1;
  const across = (1 - along) as 0 | 1;
  const start = (i: number, axis: 0 | 1): number => positions[2 * i + axis] as number;
  const extent = (i: number, axis: 0 | 1): number =>
    (axis === 0 ? boxes.width[i] : boxes.height[i]) as number;
  tables.sort((a, b) => start(a, along) - start(b, along));
  let overlaps = 0;
  for (let p = 0; p < tables.length; p++) {
    const i = tables[p] as number;
    const end = start(i, along) + extent(i, along);
    for (let q = p + 1; q < tables.length; q++) {
      const j = tables[q] as number;
      if (start(j, along) >= end) break;
      if (
        start(j, across) < start(i, across) + extent(i, across) &&
        start(i, across) < start(j, across) + extent(j, across)
      )
        overlaps++;
    }
  }
  return overlaps;
}

/** 관계 끝점(테이블 번호 쌍). 두 테이블이 모두 스키마에 있는 관계만 */
export function relationshipEnds(schema: Schema): Array<[number, number]> {
  const index = new Map(schema.tables.map((t, i) => [t.id, i]));
  const ends: Array<[number, number]> = [];
  for (const r of schema.relationships) {
    const a = index.get(r.parentTableId);
    const b = index.get(r.childTableId);
    if (a !== undefined && b !== undefined) ends.push([a, b]);
  }
  return ends;
}

/** 관계선 평균 길이: 양 끝 테이블 사각형 중심 사이 직선 거리의 평균(자기 참조는 0) */
export function meanRelationshipLength(
  positions: ArrayLike<number>,
  boxes: Boxes,
  ends: ReadonlyArray<readonly [number, number]>,
): number {
  if (ends.length === 0) return 0;
  let sum = 0;
  for (const [a, b] of ends) {
    const ax = (positions[2 * a] as number) + (boxes.width[a] as number) / 2;
    const ay = (positions[2 * a + 1] as number) + (boxes.height[a] as number) / 2;
    const bx = (positions[2 * b] as number) + (boxes.width[b] as number) / 2;
    const by = (positions[2 * b + 1] as number) + (boxes.height[b] as number) / 2;
    sum += Math.hypot(ax - bx, ay - by);
  }
  return sum / ends.length;
}

/**
 * AC-CORE-022 (2)의 선택: `start`부터 관계를 따라(부모·자식 양쪽) 너비 우선으로 `count`개를 고른다.
 * 열린 항목 O1 결정: 한 테이블의 이웃은 테이블 ID 사전 순으로 방문한다(스키마 배열 순서와 무관하게 재현된다).
 */
export function breadthFirstSelection(schema: Schema, start: number, count: number): number[] {
  const ids = schema.tables.map((t) => t.id);
  const neighbors = schema.tables.map(() => new Set<number>());
  for (const [a, b] of relationshipEnds(schema)) {
    if (a === b) continue;
    neighbors[a]?.add(b);
    neighbors[b]?.add(a);
  }
  const chosen = [start];
  const seen = new Set(chosen);
  for (let head = 0; head < chosen.length && chosen.length < count; head++) {
    const next = [...(neighbors[chosen[head] as number] ?? [])].sort((a, b) =>
      (ids[a] as string) < (ids[b] as string) ? -1 : 1,
    );
    for (const v of next) {
      if (seen.has(v)) continue;
      seen.add(v);
      chosen.push(v);
      if (chosen.length === count) break;
    }
  }
  return chosen;
}

/** 관계(자기 참조 포함)를 간선으로 본 연결 묶음. 묶음마다 테이블 번호 목록 */
export function connectedComponents(schema: Schema): number[][] {
  const n = schema.tables.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  for (const [a, b] of relationshipEnds(schema)) parent[find(a)] = find(b);
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(i);
    groups.set(root, group);
  }
  return [...groups.values()];
}
