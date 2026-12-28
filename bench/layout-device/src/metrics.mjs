// 판정 지표 (AC-CORE-022 기준 기기 항목). 배치 구현과 따로 다시 계산한다.
// 워커 스레드에서 TypeScript 로더 없이 불러오므로 평범한 JavaScript로 쓴다.
// 위치 배열은 배치 결과 그대로([x0, y0, x1, y1, …])이고, 크기는 배치 입력의 width·height다.

/**
 * 내부가 겹치는 사각형 쌍의 수. 변만 닿는 것은 겹침이 아니다. 위치가 유한하지 않은 테이블은 뺀다.
 * 좌표가 더 넓게 퍼진 축으로 정렬해 훑는다(긴 사슬 결과에서 n² 비교가 되지 않게).
 * @param {ArrayLike<number>} positions
 * @param {ArrayLike<number>} width
 * @param {ArrayLike<number>} height
 * @returns {number}
 */
export function countOverlaps(positions, width, height) {
  /** @type {number[]} */
  const tables = [];
  for (let i = 0; i < width.length; i++) {
    if (Number.isFinite(positions[2 * i]) && Number.isFinite(positions[2 * i + 1])) tables.push(i);
  }
  /** @param {number} axis */
  const spread = (axis) => {
    let low = Infinity;
    let high = -Infinity;
    for (const i of tables) {
      low = Math.min(low, positions[2 * i + axis]);
      high = Math.max(high, positions[2 * i + axis]);
    }
    return high - low;
  };
  const along = spread(0) >= spread(1) ? 0 : 1;
  const across = 1 - along;
  /** @type {(i: number, axis: number) => number} */
  const start = (i, axis) => positions[2 * i + axis];
  /** @type {(i: number, axis: number) => number} */
  const extent = (i, axis) => (axis === 0 ? width[i] : height[i]);
  tables.sort((a, b) => start(a, along) - start(b, along));
  let overlaps = 0;
  for (let p = 0; p < tables.length; p++) {
    const i = tables[p];
    const end = start(i, along) + extent(i, along);
    for (let q = p + 1; q < tables.length; q++) {
      const j = tables[q];
      if (start(j, along) >= end) break;
      if (
        start(j, across) < start(i, across) + extent(i, across) &&
        start(i, across) < start(j, across) + extent(j, across)
      ) {
        overlaps++;
      }
    }
  }
  return overlaps;
}

/**
 * 관계선 평균 길이: 양 끝 테이블 사각형 중심 사이 직선 거리의 평균(자기 참조는 0).
 * @param {ArrayLike<number>} positions
 * @param {{ width: ArrayLike<number>, height: ArrayLike<number>, edgeParent: ArrayLike<number>, edgeChild: ArrayLike<number> }} input
 * @returns {number}
 */
export function meanRelationshipLength(positions, input) {
  const { width, height, edgeParent, edgeChild } = input;
  if (edgeParent.length === 0) return 0;
  let sum = 0;
  for (let e = 0; e < edgeParent.length; e++) {
    const a = edgeParent[e];
    const b = edgeChild[e];
    const ax = positions[2 * a] + width[a] / 2;
    const ay = positions[2 * a + 1] + height[a] / 2;
    const bx = positions[2 * b] + width[b] / 2;
    const by = positions[2 * b + 1] + height[b] / 2;
    sum += Math.hypot(ax - bx, ay - by);
  }
  return sum / edgeParent.length;
}

/**
 * 측정 여러 번의 판정: 모두 성공, 중앙값 전체 시간 ≤ 목표, 모든 실행 겹침 0.
 * @param {ReadonlyArray<{ status: string, totalMs?: number, overlaps?: number }>} outcomes
 * @param {number} runs
 * @param {number} targetMs
 * @returns {{ pass: boolean, medianMs: number | null }}
 */
export function judge(outcomes, runs, targetMs) {
  const ok = outcomes.filter((o) => o.status === 'ok');
  const sorted = ok.map((o) => Number(o.totalMs)).sort((a, b) => a - b);
  const medianMs = sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)];
  const pass =
    ok.length === runs &&
    medianMs !== null &&
    medianMs <= targetMs &&
    ok.every((o) => o.overlaps === 0);
  return { pass, medianMs };
}
