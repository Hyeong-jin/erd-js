// 전체 그래프 단계: 연결 묶음 분리(union-find)와 인접 목록(CSR).
// 이 단계들에는 단계 예산과 대체 경로가 없다. 끝까지 수행하고 쓴 시간은 전체 예산에서만 뺀다 (design.md §9.1, O2).

export interface Components {
  readonly count: number;
  /** 묶음 c의 테이블은 nodes[offsets[c] .. offsets[c + 1]), 테이블 번호 오름차순 */
  readonly offsets: Int32Array;
  readonly nodes: Int32Array;
  /** 테이블 번호 → 묶음 번호. 묶음 번호는 묶음의 가장 작은 테이블 번호 순이다 */
  readonly componentOf: Int32Array;
}

/** 계수 정렬용: counts[key]를 1 늘리고 늘리기 전 값을 돌려준다 */
export function take(counts: Int32Array, key: number): number {
  const value = counts[key] as number;
  counts[key] = value + 1;
  return value;
}

/** union-find(경로 절반 줄이기 + 크기 기준 합치기). 재귀 없이 동작한다. */
export function splitComponents(n: number, from: Int32Array, to: Int32Array): Components {
  const parent = new Int32Array(n);
  const size = new Int32Array(n).fill(1);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (start: number): number => {
    let i = start;
    while (parent[i] !== i) {
      const grand = parent[parent[i] as number] as number;
      parent[i] = grand;
      i = grand;
    }
    return i;
  };
  for (let e = 0; e < from.length; e++) {
    let a = find(from[e] as number);
    let b = find(to[e] as number);
    if (a === b) continue;
    if ((size[a] as number) < (size[b] as number)) [a, b] = [b, a];
    parent[b] = a;
    size[a] = (size[a] as number) + (size[b] as number);
  }
  const componentOf = new Int32Array(n);
  const componentOfRoot = new Int32Array(n).fill(-1);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if ((componentOfRoot[root] as number) < 0) componentOfRoot[root] = count++;
    componentOf[i] = componentOfRoot[root] as number;
  }
  const offsets = new Int32Array(count + 1);
  for (let i = 0; i < n; i++) take(offsets, (componentOf[i] as number) + 1);
  for (let c = 0; c < count; c++)
    offsets[c + 1] = (offsets[c + 1] as number) + (offsets[c] as number);
  const cursor = offsets.slice(0, count);
  const nodes = new Int32Array(n);
  for (let i = 0; i < n; i++) nodes[take(cursor, componentOf[i] as number)] = i;
  return { count, offsets, nodes, componentOf };
}

/** 압축 인접 목록. v의 이웃은 targets[offsets[v] .. offsets[v + 1]), 관계 순서 */
export interface Adjacency {
  readonly offsets: Int32Array;
  readonly targets: Int32Array;
}

/** from → to 인접 목록. 자기 참조는 뺀다(배치에 영향이 없다). */
export function buildAdjacency(n: number, from: Int32Array, to: Int32Array): Adjacency {
  const offsets = new Int32Array(n + 1);
  for (let e = 0; e < from.length; e++) {
    if (from[e] !== to[e]) take(offsets, (from[e] as number) + 1);
  }
  for (let i = 0; i < n; i++) offsets[i + 1] = (offsets[i + 1] as number) + (offsets[i] as number);
  const cursor = offsets.slice(0, n);
  const targets = new Int32Array(offsets[n] as number);
  for (let e = 0; e < from.length; e++) {
    if (from[e] !== to[e]) targets[take(cursor, from[e] as number)] = to[e] as number;
  }
  return { offsets, targets };
}
