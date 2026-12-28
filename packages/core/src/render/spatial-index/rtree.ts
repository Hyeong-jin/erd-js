// 정적 패킹 Hilbert R-tree (SPEC-ENGINE-001 T-017, design.md §5, REQ-ENG-004).
// Flatbush와 같은 구조를 직접 구현했다(새 의존성 없음): 항목 중심의 Hilbert 값으로 정렬한 뒤 노드 크기만큼씩 묶어
// 위로 쌓는다. 한 번 만들면 바꾸지 않는다. 항목이 움직이면 인덱스를 고치지 않고 다시 만든다(dynamic-index.ts).
// 검색은 경계를 포함하는 겹침이다(닿기만 해도 후보). 정확한 판정은 호출하는 쪽이 후보에 다시 적용한다.

/** 기본 노드 크기(자식 수) */
export const DEFAULT_NODE_SIZE = 16;

/** Hilbert 곡선 격자 한 변 = 2^16 */
const HILBERT_MAX = (1 << 16) - 1;
export interface PackedRTree {
  /** 넣은 항목 수 */
  readonly size: number;
  /** 모든 항목을 담는 경계 [minX, minY, maxX, maxY]. 빈 트리면 null */
  readonly bounds: readonly [number, number, number, number] | null;
  /** 사각형 [minX, minY, maxX, maxY]와 겹치는(경계 포함) 항목 번호를 out에 덧붙여 돌려준다. 순서는 정하지 않는다 */
  search(minX: number, minY: number, maxX: number, maxY: number, out?: number[]): number[];
  /**
   * search와 같은 겹침(경계 포함) 항목 수. 센 수가 limit을 넘는 순간 멈추고 그때까지 센 수(limit + 1 이상)를 돌려준다.
   * 질의 사각형이 덮는 노드는 내려가지 않고 아래 항목 수를 한 번에 더한다(멀리 단계 관계선 수 상한 판정, M6a)
   */
  count(minX: number, minY: number, maxX: number, maxY: number, limit: number): number;
}

/**
 * 격자 좌표 (x, y)(0~65535)의 Hilbert 값.
 * 비트 병렬 계산(공개 영역 알고리즘 "Fast Hilbert curve generation", rawrunprotected)을 따른다.
 */
export function hilbert(x: number, y: number): number {
  let a = x ^ y;
  let b = 0xffff ^ a;
  let c = 0xffff ^ (x | y);
  let d = x & (y ^ 0xffff);

  let A = a | (b >> 1);
  let B = (a >> 1) ^ a;
  let C = (c >> 1) ^ (b & (d >> 1)) ^ c;
  let D = (a & (c >> 1)) ^ (d >> 1) ^ d;

  a = A;
  b = B;
  c = C;
  d = D;
  A = (a & (a >> 2)) ^ (b & (b >> 2));
  B = (a & (b >> 2)) ^ (b & ((a ^ b) >> 2));
  C ^= (a & (c >> 2)) ^ (b & (d >> 2));
  D ^= (b & (c >> 2)) ^ ((a ^ b) & (d >> 2));

  a = A;
  b = B;
  c = C;
  d = D;
  A = (a & (a >> 4)) ^ (b & (b >> 4));
  B = (a & (b >> 4)) ^ (b & ((a ^ b) >> 4));
  C ^= (a & (c >> 4)) ^ (b & (d >> 4));
  D ^= (b & (c >> 4)) ^ ((a ^ b) & (d >> 4));

  a = A;
  b = B;
  c = C;
  d = D;
  C ^= (a & (c >> 8)) ^ (b & (d >> 8));
  D ^= (b & (c >> 8)) ^ ((a ^ b) & (d >> 8));

  a = C ^ (C >> 1);
  b = D ^ (D >> 1);

  let i0 = x ^ y;
  let i1 = b | (0xffff ^ (i0 | a));

  i0 = (i0 | (i0 << 8)) & 0x00ff00ff;
  i0 = (i0 | (i0 << 4)) & 0x0f0f0f0f;
  i0 = (i0 | (i0 << 2)) & 0x33333333;
  i0 = (i0 | (i0 << 1)) & 0x55555555;

  i1 = (i1 | (i1 << 8)) & 0x00ff00ff;
  i1 = (i1 | (i1 << 4)) & 0x0f0f0f0f;
  i1 = (i1 | (i1 << 2)) & 0x33333333;
  i1 = (i1 | (i1 << 1)) & 0x55555555;

  return ((i1 << 1) | i0) >>> 0;
}

/**
 * 사각형 목록으로 트리를 만든다. boxes는 항목마다 [minX, minY, maxX, maxY] 네 값을 이어 붙인 배열이고,
 * 항목 번호는 boxes 안의 순서(0부터)다.
 */
// @MX:ANCHOR: [AUTO] 공간 인덱스 생성 — 테이블 인덱스(culling.ts), 관계선 인덱스(edge-index.ts), 시험이 모두 거친다
// @MX:REASON: 화면 밖 생략·마우스 아래 요소 찾기·영역 선택(REQ-ENG-004)이 모두 이 검색 결과의 완전성(빠짐 없음)에 기댄다
export function buildPackedRTree(
  boxes: ArrayLike<number>,
  nodeSize: number = DEFAULT_NODE_SIZE,
): PackedRTree {
  if (!Number.isInteger(nodeSize) || nodeSize < 2) {
    throw new RangeError(`nodeSize must be an integer >= 2 (got ${nodeSize})`);
  }
  const n = Math.floor(boxes.length / 4);
  if (n === 0) {
    return { size: 0, bounds: null, search: (_a, _b, _c, _d, out = []) => out, count: () => 0 };
  }

  // 층별 노드 수와 전체 노드 수
  let count = n;
  let total = n;
  const levelEnds: number[] = [n];
  do {
    count = Math.ceil(count / nodeSize);
    total += count;
    levelEnds.push(total);
  } while (count !== 1);

  const nodeBoxes = new Float64Array(total * 4);
  const nodeIndex = new Uint32Array(total);
  // 노드 아래 잎(항목)의 정렬 위치 구간 [leafStart, leafEnd). 패킹 트리라 노드마다 이어진 한 구간이다
  const leafStart = new Uint32Array(total);
  const leafEnd = new Uint32Array(total);

  // 전체 경계와 항목 중심의 Hilbert 값
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, boxes[i * 4] as number);
    minY = Math.min(minY, boxes[i * 4 + 1] as number);
    maxX = Math.max(maxX, boxes[i * 4 + 2] as number);
    maxY = Math.max(maxY, boxes[i * 4 + 3] as number);
  }
  const width = maxX - minX || 1;
  const height = maxY - minY || 1;
  const values = new Uint32Array(n);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const cx = ((boxes[i * 4] as number) + (boxes[i * 4 + 2] as number)) / 2;
    const cy = ((boxes[i * 4 + 1] as number) + (boxes[i * 4 + 3] as number)) / 2;
    values[i] = hilbert(
      Math.floor((HILBERT_MAX * (cx - minX)) / width),
      Math.floor((HILBERT_MAX * (cy - minY)) / height),
    );
    order[i] = i;
  }
  // 같은 Hilbert 값이면 항목 번호 순서로 둔다(결정적 트리)
  order.sort((a, b) => (values[a] as number) - (values[b] as number) || a - b);

  for (let k = 0; k < n; k++) {
    const i = order[k] as number;
    nodeBoxes.set(
      [boxes[i * 4], boxes[i * 4 + 1], boxes[i * 4 + 2], boxes[i * 4 + 3]] as number[],
      k * 4,
    );
    nodeIndex[k] = i;
    leafStart[k] = k;
    leafEnd[k] = k + 1;
  }

  // 아래 층부터 노드 크기만큼씩 묶어 부모 노드를 만든다. 부모의 nodeIndex는 첫 자식의 위치다
  let pos = n;
  for (let level = 0; level < levelEnds.length - 1; level++) {
    const end = levelEnds[level] as number;
    let child = level === 0 ? 0 : (levelEnds[level - 1] as number);
    while (child < end) {
      const first = child;
      let bx0 = Infinity;
      let by0 = Infinity;
      let bx1 = -Infinity;
      let by1 = -Infinity;
      for (let k = 0; k < nodeSize && child < end; k++, child++) {
        bx0 = Math.min(bx0, nodeBoxes[child * 4] as number);
        by0 = Math.min(by0, nodeBoxes[child * 4 + 1] as number);
        bx1 = Math.max(bx1, nodeBoxes[child * 4 + 2] as number);
        by1 = Math.max(by1, nodeBoxes[child * 4 + 3] as number);
      }
      nodeBoxes[pos * 4] = bx0;
      nodeBoxes[pos * 4 + 1] = by0;
      nodeBoxes[pos * 4 + 2] = bx1;
      nodeBoxes[pos * 4 + 3] = by1;
      nodeIndex[pos] = first;
      leafStart[pos] = leafStart[first] as number;
      leafEnd[pos] = leafEnd[child - 1] as number;
      pos++;
    }
  }

  const root = total - 1;
  const upperBound = (node: number): number => {
    // 노드가 속한 층의 끝(그 층 노드 번호의 상한)
    for (const end of levelEnds) if (node < end) return end;
    return total;
  };

  const pushLeaves = (node: number, out: number[]): void => {
    const end = leafEnd[node] as number;
    for (let k = leafStart[node] as number; k < end; k++) out.push(nodeIndex[k] as number);
  };

  return {
    size: n,
    bounds: [
      nodeBoxes[root * 4] as number,
      nodeBoxes[root * 4 + 1] as number,
      nodeBoxes[root * 4 + 2] as number,
      nodeBoxes[root * 4 + 3] as number,
    ],
    count(qx0, qy0, qx1, qy1, limit) {
      const covers = (c: number): boolean =>
        qx0 <= (nodeBoxes[c * 4] as number) &&
        qy0 <= (nodeBoxes[c * 4 + 1] as number) &&
        (nodeBoxes[c * 4 + 2] as number) <= qx1 &&
        (nodeBoxes[c * 4 + 3] as number) <= qy1;
      const leaves = (c: number): number => (leafEnd[c] as number) - (leafStart[c] as number);
      if (covers(root)) return n;
      let found = 0;
      const stack: number[] = [root];
      while (stack.length > 0) {
        const node = stack.pop() as number;
        const first = nodeIndex[node] as number;
        const last = Math.min(first + nodeSize, upperBound(first));
        for (let c = first; c < last; c++) {
          if (
            (nodeBoxes[c * 4 + 2] as number) < qx0 ||
            (nodeBoxes[c * 4 + 3] as number) < qy0 ||
            (nodeBoxes[c * 4] as number) > qx1 ||
            (nodeBoxes[c * 4 + 1] as number) > qy1
          ) {
            continue;
          }
          if (c < n) found++;
          else if (covers(c)) found += leaves(c);
          else stack.push(c);
          if (found > limit) return found;
        }
      }
      return found;
    },
    search(qx0, qy0, qx1, qy1, out = []) {
      // 질의 사각형이 노드 경계를 모두 덮으면 그 아래 항목은 모두 겹친다: 낱개로 검사하지 않고 한 구간으로 넣는다
      const covers = (c: number): boolean =>
        qx0 <= (nodeBoxes[c * 4] as number) &&
        qy0 <= (nodeBoxes[c * 4 + 1] as number) &&
        (nodeBoxes[c * 4 + 2] as number) <= qx1 &&
        (nodeBoxes[c * 4 + 3] as number) <= qy1;
      if (covers(root)) {
        pushLeaves(root, out);
        return out;
      }
      const stack: number[] = [root];
      while (stack.length > 0) {
        const node = stack.pop() as number;
        const first = nodeIndex[node] as number;
        const last = Math.min(first + nodeSize, upperBound(first));
        for (let c = first; c < last; c++) {
          if (
            (nodeBoxes[c * 4 + 2] as number) < qx0 ||
            (nodeBoxes[c * 4 + 3] as number) < qy0 ||
            (nodeBoxes[c * 4] as number) > qx1 ||
            (nodeBoxes[c * 4 + 1] as number) > qy1
          ) {
            continue;
          }
          if (c < n) out.push(nodeIndex[c] as number);
          else if (covers(c)) pushLeaves(c, out);
          else stack.push(c);
        }
      }
      return out;
    },
  };
}
