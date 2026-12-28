// 마우스 아래 요소 찾기 (SPEC-ENGINE-001 T-019·T-091, design.md §5, REQ-ENG-004).
// 위에 그려지는 것부터 본다(M9 층 개정, D-24): 그 점을 담는 테이블 가운데 쌓기 순위가 가장 높은 테이블 → 그 안의 컬럼 행 →
// 그 점을 담는 테이블이 없을 때만 관계선(허용 거리 안에서 가장 가까운 것). 관계선은 모든 테이블 아래에 그려지므로 모든 단계에서 같은 순서다.
// 멀리 단계에서 보이는 선 수가 상한을 넘은 프레임은 관계선을 잡지 않는다.
// 테이블은 공간 인덱스로 찾고, 컬럼은 인덱스에 넣지 않고 (y - 본문 시작) ÷ 행 높이로 계산한다.
// 관계선은 선분 보조 인덱스(멀리 단계는 중심 잇는 선분 인덱스)로 찾는다. GPU 피킹은 쓰지 않는다.
import { lodBand } from '../lod.js';
import { SEGMENTS_PER_EDGE } from '../render-data/edges.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../render-data/index.js';
import { distanceToSegment } from './edge-index.js';
import type { SpatialIndex } from './index.js';

// @MX:NOTE: [AUTO] 관계선 허용 거리는 화면 4px(월드로는 4 ÷ 배율). 선 굵기(1px, T-072 전에는 1.5px)보다 넉넉하게 잡아 가는 선도 집을 수 있게 한다
export const EDGE_HIT_TOLERANCE_PX = 4;

export type HitResult =
  | { readonly kind: 'relationship'; readonly relationshipId: string }
  | { readonly kind: 'table'; readonly tableId: string }
  | { readonly kind: 'column'; readonly tableId: string; readonly columnId: string }
  | null;

/** 점이 테이블 칸 사각형 안인가(왼쪽·위 경계 포함, 오른쪽·아래 경계 제외) */
export function tableContains(index: SpatialIndex, i: number, x: number, y: number): boolean {
  const r = index.data.tables.rect(i);
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** 허용 거리 안에서 가장 가까운 관계 칸. 거리가 같으면 나중 칸(위에 그려짐). 없으면 -1 */
export function nearestEdge(
  index: SpatialIndex,
  x: number,
  y: number,
  tolerance: number,
  far: boolean,
): number {
  const { edges } = index.data;
  let best = -1;
  let bestDistance = Infinity;
  const consider = (slot: number, d: number): void => {
    // 접힌 그룹 제목 상자에 붙은 선은 누르기·호버 대상이 아니다(SPEC-EDIT-001 DE4)
    const ends = index.data.edgeEnds(slot);
    if (ends?.parent.group !== undefined || ends?.child.group !== undefined) return;
    if (d <= tolerance && (d < bestDistance || (d === bestDistance && slot > best))) {
      best = slot;
      bestDistance = d;
    }
  };
  const [x0, y0, x1, y1] = [x - tolerance, y - tolerance, x + tolerance, y + tolerance];
  if (far) {
    for (const s of index.edges.lines.query(x0, y0, x1, y1)) {
      consider(
        s,
        distanceToSegment(
          x,
          y,
          edges.farX0.array[s] as number,
          edges.farY0.array[s] as number,
          edges.farX1.array[s] as number,
          edges.farY1.array[s] as number,
        ),
      );
    }
    return best;
  }
  for (const k of index.edges.segments.query(x0, y0, x1, y1)) {
    consider(
      Math.floor(k / SEGMENTS_PER_EDGE),
      distanceToSegment(
        x,
        y,
        edges.x0.array[k] as number,
        edges.y0.array[k] as number,
        edges.x1.array[k] as number,
        edges.y1.array[k] as number,
      ),
    );
  }
  return best;
}

/**
 * 점 아래 테이블 칸 가운데 쌓기 순위가 가장 높은 칸(design.md §3.7·§5). 없으면 -1.
 * 드래그 중 별도 목록의 테이블도 질의 결과에 들어 같은 순위로 비교한다(칸 번호가 아님)
 */
export function topTableAt(index: SpatialIndex, x: number, y: number): number {
  const { stacking } = index.data;
  let top = -1;
  let topRank = -Infinity;
  for (const i of index.tables.query(x, y, x, y)) {
    if (!tableContains(index, i, x, y)) continue;
    const rank = stacking.rankOf(i);
    if (rank > topRank) {
      top = i;
      topRank = rank;
    }
  }
  return top;
}

// @MX:ANCHOR: [AUTO] 마우스 아래 요소 찾기 — M2 입력 상태 기계(T-034), 선택(T-037), 연결 드래그(T-040), hover 알림(M6), 시험이 쓴다
// @MX:REASON: 찾는 순서가 그리는 순서(쌓기 순위 순 테이블 → 그 안의 컬럼 행 → 테이블이 덮지 않은 곳의 관계선)와 같아야 한다. 어긋나면 사용자가 보는 것과 다른 요소를 집는다(M9 T-091, design.md §5)
/**
 * 월드 좌표 (x, y)의 맨 위 요소. zoom은 현재 배율(관계선 허용 거리와 LOD 단계에 쓴다).
 */
export function hitTest(index: SpatialIndex, x: number, y: number, zoom: number): HitResult {
  const { data } = index;
  const far = lodBand(zoom) === 'far';
  const edgeAt = (): HitResult => {
    // 멀리 단계에서 보이는 선 수가 상한을 넘어 숨긴 프레임에는 관계선을 잡지 않는다(그리지 않은 것을 잡지 않음)
    if (far && index.farEdgesHidden) return null;
    const slot = nearestEdge(index, x, y, EDGE_HIT_TOLERANCE_PX / zoom, far);
    const id = slot >= 0 ? data.edges.idAt(slot) : undefined;
    return id === undefined ? null : { kind: 'relationship', relationshipId: id };
  };
  // 모든 단계: 테이블이 먼저(관계선은 모든 테이블 아래, M9). 그 점을 담는 테이블이 없을 때만 관계선
  const i = topTableAt(index, x, y);
  if (i < 0) return edgeAt();
  const table = data.tableAt(i);
  const tableId = data.tables.idAt(i) as string;
  // 멀리 단계는 행을 그리지 않으므로(통째로 칠한 상자) 테이블 안 어디를 짚어도 테이블이다
  if (!table || far) return { kind: 'table', tableId };
  const bodyTop = data.tables.rect(i).y + HEADER_HEIGHT;
  if (y < bodyTop) return { kind: 'table', tableId };
  // 행 = 보이는 행(접힌 테이블은 PK 행만, M6a T-050)
  const column = data.rowColumns(i)[Math.floor((y - bodyTop) / ROW_HEIGHT)];
  return column ? { kind: 'column', tableId, columnId: column.id } : { kind: 'table', tableId };
}
