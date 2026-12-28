// 자동 배치 요청 모양 (SPEC-ENGINE-001 T-060, design.md §7, REQ-ENG-020; SPEC-LAYOUT-001 design.md §13.3·§14.1).
// 요청·응답 타입과 transfer 목록만 둔다. 요청 실행기는 layout-runner.ts에 있다(워커 진입은 정적으로, 메인 스레드 대체는 동적 import()로 싣는다).
// 그래서 루트 진입점(layout-client.ts)이 이 파일을 가져와도 배치 실행 코드·겹침 풀이 엔진이 루트 번들에 들지 않는다(spec L21).
// 모듈 최상위에서는 정의만 한다(브라우저·워커 전역을 읽지 않는다, REQ-ENG-024).
import type { RelayoutTarget } from '../editor/types.js';

/**
 * 배치 종류: 위치 없는 테이블 자동 배치, 전체 다시 배치, 선택 다시 배치(가운데 맞춤 + 밀어내기, SPEC-LAYOUT-001 D-24),
 * 겹침 풀기(빼내기, SPEC-LAYOUT-001 REQ-LAY-030)
 */
export type LayoutKind = 'pending' | RelayoutTarget;

/** 메인 → 워커. 테이블 번호 = 요청 시점 스키마 tables 순서. 타입 배열은 모두 transfer한다 */
export interface LayoutRequest {
  readonly id: number;
  readonly kind: LayoutKind;
  readonly width: Float64Array;
  readonly height: Float64Array;
  readonly edgeParent: Int32Array;
  readonly edgeChild: Int32Array;
  /** 테이블마다 그룹 덩어리 번호(-1 = 그룹 없음). `buildLayoutInput`의 배열 그대로(SPEC-LAYOUT-001 R10) */
  readonly cluster?: Int32Array | undefined;
  /** pending: 위치 없는 테이블 번호, selection: 고른 테이블 번호, overlaps: 고른 테이블 번호(없으면 빈 배열), all: 비어 있음 */
  readonly tables: Int32Array;
  /** 테이블 순서대로 [x0, y0, x1, y1, …]. 위치가 없으면 NaN */
  readonly positions: Float64Array;
  /** (selection·overlaps) 지금 탭의 캔버스 물건 사각형 [x, y, w, h, …] */
  readonly obstacles?: Float64Array | undefined;
  /** (selection·overlaps) 물건마다 뒤 층이면 1 */
  readonly obstacleBack?: Uint8Array | undefined;
  /** (selection·overlaps) 그룹마다(덩어리 번호 차례) 접혔으면 1 */
  readonly groupCollapsed?: Uint8Array | undefined;
  /** (selection·overlaps) 그룹마다 접힌 그룹의 제목 상자 [x, y, w, h](접히지 않았으면 NaN) */
  readonly groupTitle?: Float64Array | undefined;
}

/** 워커 → 메인. 위치는 테이블 순서대로(transfer) */
export type LayoutResponse =
  | { readonly id: number; readonly positions: Float32Array }
  | { readonly id: number; readonly error: string };

/** 요청의 transfer 목록(타입 배열 버퍼 여섯 개, 덩어리 배열·장애물·그룹 배열이 있으면 그 버퍼도) */
export function layoutRequestTransfer(request: LayoutRequest): ArrayBuffer[] {
  const buffers = [
    request.width.buffer,
    request.height.buffer,
    request.edgeParent.buffer,
    request.edgeChild.buffer,
    request.tables.buffer,
    request.positions.buffer,
  ] as ArrayBuffer[];
  for (const extra of [
    request.cluster,
    request.obstacles,
    request.obstacleBack,
    request.groupCollapsed,
    request.groupTitle,
  ]) {
    if (extra) buffers.push(extra.buffer as ArrayBuffer);
  }
  return buffers;
}

/** 워커 전역에서 쓰는 부분 */
export interface LayoutWorkerScope {
  onmessage: ((event: { readonly data: LayoutRequest }) => void) | null;
  postMessage(message: LayoutResponse, transfer: Transferable[]): void;
}
