// 더러운 구간 목록 (SPEC-ENGINE-001 T-011, design.md §2).
// 바뀐 인스턴스 구간 [start, end)를 모아 두었다가 프레임 시작 업로드 단계에서 한꺼번에 올린다.
// 시작 순으로 덧붙이면(그리기 목록 맞추기, 드래그) 그 자리에서 붙은 구간을 합쳐 정렬이 필요 없다.
// 순서가 섞여 들어온 때(외부 교체 등)만 읽을 때 한 번 정렬·병합한다. 시작·끝은 다시 쓰는 타입 배열에 둔다(프레임마다 할당 없음).

export type DirtyRange = readonly [start: number, end: number];

export interface DirtyRanges {
  readonly empty: boolean;
  /** 병합한 구간 수 */
  readonly count: number;
  /** [start, end) 인스턴스 구간을 더한다. 빈 구간은 무시한다 */
  add(start: number, end: number): void;
  /** 겹치거나 붙은 구간을 합쳐 시작 순으로 돌려준다(시험·진단용, 새 배열) */
  ranges(): DirtyRange[];
  /**
   * 병합한 구간을 시작 순으로 visit에 넘긴다. 구간 수가 limit를 넘으면 가장 넓은 틈 (limit − 1)개만 남기고
   * 나머지 틈을 메워 limit개로 묶어 넘긴다(묶은 구간은 바뀐 칸을 모두 덮는다). 할당하지 않는다.
   */
  spans(limit: number, visit: (start: number, end: number) => void): void;
  clear(): void;
}

export function createDirtyRanges(): DirtyRanges {
  let starts = new Float64Array(8);
  let ends = new Float64Array(8);
  let n = 0;
  /** 시작 순이고 겹치거나 붙은 구간이 없는가 */
  let normalized = true;
  /** spans가 남길 틈의 위치(앞 구간 번호)와 넓이. 넓이 내림차순, 같으면 위치 오름차순 */
  let keepAt = new Uint32Array(0);
  let keepGap = new Float64Array(0);

  const push = (start: number, end: number): void => {
    if (n === starts.length) {
      const s = new Float64Array(n * 2);
      const e = new Float64Array(n * 2);
      s.set(starts);
      e.set(ends);
      starts = s;
      ends = e;
    }
    starts[n] = start;
    ends[n] = end;
    n++;
  };

  const normalize = (): void => {
    if (normalized) return;
    const order = Array.from({ length: n }, (_, k) => k);
    order.sort((a, b) => (starts[a] as number) - (starts[b] as number) || a - b);
    const s = Float64Array.from(order, (k) => starts[k] as number);
    const e = Float64Array.from(order, (k) => ends[k] as number);
    let m = 0;
    for (let k = 0; k < n; k++) {
      if (m > 0 && (s[k] as number) <= (ends[m - 1] as number)) {
        ends[m - 1] = Math.max(ends[m - 1] as number, e[k] as number);
      } else {
        starts[m] = s[k] as number;
        ends[m] = e[k] as number;
        m++;
      }
    }
    n = m;
    normalized = true;
  };

  /** 틈 k(구간 k와 k+1 사이)를 남길 후보로 넣는다. 남길 수 있는 틈은 slots개 */
  const offer = (k: number, gap: number, kept: number, slots: number): number => {
    let j = kept < slots ? kept : slots - 1;
    if (kept >= slots && !(gap > (keepGap[j] as number))) return kept;
    while (j > 0 && gap > (keepGap[j - 1] as number)) {
      keepGap[j] = keepGap[j - 1] as number;
      keepAt[j] = keepAt[j - 1] as number;
      j--;
    }
    keepGap[j] = gap;
    keepAt[j] = k;
    return kept < slots ? kept + 1 : kept;
  };

  return {
    get empty() {
      return n === 0;
    },
    get count() {
      normalize();
      return n;
    },
    add(start, end) {
      if (!(end > start)) return;
      if (n > 0 && normalized) {
        const lastStart = starts[n - 1] as number;
        const lastEnd = ends[n - 1] as number;
        if (start >= lastStart) {
          if (start <= lastEnd) {
            if (end > lastEnd) ends[n - 1] = end;
          } else {
            push(start, end);
          }
          return;
        }
        normalized = false;
      }
      push(start, end);
    },
    ranges() {
      normalize();
      const out: DirtyRange[] = [];
      for (let k = 0; k < n; k++) out.push([starts[k] as number, ends[k] as number]);
      return out;
    },
    spans(limit, visit) {
      normalize();
      if (n <= limit || limit < 1) {
        for (let k = 0; k < n; k++) visit(starts[k] as number, ends[k] as number);
        return;
      }
      const slots = limit - 1;
      if (keepAt.length < slots) {
        keepAt = new Uint32Array(slots);
        keepGap = new Float64Array(slots);
      }
      let kept = 0;
      for (let k = 0; k + 1 < n; k++) {
        if (slots > 0)
          kept = offer(k, (starts[k + 1] as number) - (ends[k] as number), kept, slots);
      }
      // 남길 틈을 위치 순으로(최대 limit − 1개라 삽입 정렬)
      for (let a = 1; a < kept; a++) {
        const at = keepAt[a] as number;
        let b = a;
        while (b > 0 && (keepAt[b - 1] as number) > at) {
          keepAt[b] = keepAt[b - 1] as number;
          b--;
        }
        keepAt[b] = at;
      }
      let from = starts[0] as number;
      for (let j = 0; j < kept; j++) {
        const k = keepAt[j] as number;
        visit(from, ends[k] as number);
        from = starts[k + 1] as number;
      }
      visit(from, ends[n - 1] as number);
    },
    clear() {
      n = 0;
      normalized = true;
    },
  };
}
