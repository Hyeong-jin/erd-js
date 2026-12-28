// 드래그 부분 갱신 경로 (SPEC-ENGINE-001 T-015, design.md §2·§3.4, REQ-ENG-007).
// 드래그 중에는 모델을 바꾸지 않고(명령은 드래그가 끝날 때 하나, M2 T-038) 렌더링 데이터의 테이블 위치만 옮긴다.
// 움직인 테이블의 상자 x·y, 그 테이블 행 구간, 그 테이블 글리프 구간, 이웃 범위의 관계선 칸(경로가 바뀐 것만), 소속 그룹 상자만 더러워진다.
// 이웃 범위 = 끌린 테이블 또는 그와 관계로 이어진 테이블에 한 끝이 붙은 관계(같은 옆면 공간 배정, design.md §3.4 "부분 갱신", D-17).
import { MARKER_SLOTS_PER_EDGE } from './edges/symbol-layout.js';
import { NEAR_EDGE_FIELDS, SEGMENTS_PER_EDGE } from './render-data/edges.js';
import type { RenderData } from './render-data/index.js';
import { MARKER_STRIDE } from './render-data/markers.js';
import { SYMBOL_STRIDE } from './render-data/symbols.js';

export interface TableMove {
  readonly tableId: string;
  /** 새 왼쪽 위 월드 좌표 */
  readonly x: number;
  readonly y: number;
}

// @MX:ANCHOR: [AUTO] 테이블 이동 경로 — M2 드래그 상태 기계(T-038), 그룹 이동(T-039), 키보드 이동(T-043), 시험이 이 함수를 거친다
// @MX:REASON: REQ-ENG-007의 부분 갱신 보장이 여기서 정해진다. 테이블 수에 비례하는 일을 넣으면 AC-ENG-007이 깨진다
/** 테이블들을 옮긴다. 실제로 움직인 테이블 수를 돌려준다 */
export function moveTables(data: RenderData, moves: readonly TableMove[]): number {
  let moved = 0;
  for (const move of moves) {
    const i = data.tables.indexOf(move.tableId);
    if (i >= 0 && data.moveTable(i, move.x, move.y)) moved++;
  }
  return moved;
}

/** 필드 하나의 값 바이트(Float32·Uint32 모두 4바이트) */
const VALUE_BYTES = 4;
/** 테이블 상자 레코드: x, y, w, h, 색, 상태 비트, 테이블 칸 번호(M9 T-088) */
const BOX_RECORD_BYTES = 7 * VALUE_BYTES;
/** 그룹 상자 레코드: x, y, w, h, 색, 상태 비트(칸 번호 없음 — 선 층) */
const GROUP_RECORD_BYTES = 6 * VALUE_BYTES;
/** 행 레코드: x, y, w, 종류, 테이블 칸 번호(M9 T-088) */
const ROW_RECORD_BYTES = 5 * VALUE_BYTES;
/**
 * 관계 칸: 선분 5 × (x0, y0, x1, y1, 모양, 경로 오프셋, 경로 길이, 부모 쪽·자식 쪽 실선, T-072) + 멀리 선분 (x0, y0, x1, y1, 모양)
 */
const EDGE_RECORD_BYTES = (SEGMENTS_PER_EDGE * NEAR_EDGE_FIELDS + 5) * VALUE_BYTES;
/** 기호 인스턴스 하나: 사각형 4 + UV 4 + 색 3 + 테이블 칸 번호 1 (render-data/symbols.ts) */
const SYMBOL_BYTES = SYMBOL_STRIDE * VALUE_BYTES;
/**
 * 관계 하나의 표 층 기호(도킹 노치 또는 막대 끝 표시 2)와 끝 기호 선 고정 12칸(부모 끝 3, 자식 끝 7, 갈림점 2, M9 T-092·T-093).
 * 갈림점은 관계마다 자리 2칸을 고정해 두므로 줄기 갈림점 몫이 관계 하나의 크기에 든다
 */
const EDGE_SYMBOL_BYTES = 2 * SYMBOL_BYTES + MARKER_SLOTS_PER_EDGE * MARKER_STRIDE * VALUE_BYTES;
/** 행 하나의 기호: PK 열쇠 + FK 고리 (M5 T-025) */
const SYMBOLS_PER_ROW = 2;
/** 순위 텍스처 칸 하나(R32F) */
const RANK_BYTES = 4;

/**
 * AC-ENG-007 판정용 상한 B(바이트, design.md §3.4 "부분 갱신"·§3.7, acceptance.md AC-ENG-007 (2)):
 * 끌린 테이블 1개의 렌더링 데이터(상자 레코드 + 그 테이블 행 구간(용량) + 그 테이블 글리프 + 행마다 열쇠·사슬 2개, 칸 번호 필드 포함)
 * + 이웃 범위의 관계 수 × 관계 하나의 렌더링 데이터(관계선 선분 5칸 + 멀리 선분 + 노치 2 + 끝 기호 선 12칸)
 * + 순위 텍스처 몫(4 B × 그 조작으로 올린 테이블 수 raised — 바뀐 칸의 구간이 16개 이하라 묶지 않는 경우, 순위 압축 프레임 제외)
 * + 소속 그룹 상자. 실제로 바뀐 줄기·옆면 공간을 세지 않고 이웃 범위로 잡은 정적 상한이다(테이블 전체 수는 들어가지 않음). 없는 테이블은 0
 */
export function movedBytesUpperBound(data: RenderData, tableId: string, raised = 0): number {
  const i = data.tables.indexOf(tableId);
  if (i < 0) return 0;
  const rows = data.rows.rangeOf(i)?.capacity ?? 0;
  const glyphs = data.glyphs.rangeOf(i)?.[1] ?? 0;
  const glyphBytes = glyphs * data.glyphs.field.components * VALUE_BYTES;
  const group = data.tableAt(i)?.groupId === undefined ? 0 : GROUP_RECORD_BYTES;
  const relationships = data.neighbourRange(tableId).length;
  return (
    BOX_RECORD_BYTES +
    rows * ROW_RECORD_BYTES +
    glyphBytes +
    rows * SYMBOLS_PER_ROW * SYMBOL_BYTES +
    relationships * (EDGE_RECORD_BYTES + EDGE_SYMBOL_BYTES) +
    raised * RANK_BYTES +
    group
  );
}
