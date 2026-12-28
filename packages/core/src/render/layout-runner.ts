// 자동 배치 요청 실행기 (SPEC-ENGINE-001 T-060, design.md §7; SPEC-LAYOUT-001 design.md §13.3·§14.1).
// 워커 진입(layout-worker-entry.ts)은 정적으로, 메인 스레드 대체(layout-client.ts)는 동적 import('./layout-runner.js')로 싣는다.
// tsup이 별도 진입 파일 dist/layout-runner.js로 묶는다. 루트 진입점은 이 파일을 정적으로 가져오지 않는다(spec L21, 겹침 풀이 엔진이 루트에 들지 않음).
// 모듈 최상위에서는 정의만 한다(브라우저·워커 전역을 읽지 않는다, REQ-ENG-024).
import type { LayoutInput } from '../layout/input.js';
import { layoutPending, layoutTables } from '../layout/layout.js';
import { arrangeSelection, overlappingTables, resolveOverlaps } from '../layout/overlap.js';
import type { OverlapContext } from '../layout/overlap.js';
import type { LayoutRequest, LayoutWorkerScope } from './layout-worker.js';

// 자동 배치 되풀이 정리도 이 지연 청크에 싣는다. 워커 진입은 가져오지 않는다
export { refineLayout } from './refine.js';

/**
 * 요청 하나를 계산한다. 결과는 모든 테이블의 위치(대상이 아닌 테이블은 요청 위치 그대로, 밀어내기·겹침 풀기는 옮긴 표만 바뀜).
 * 테이블 ID는 넘기지 않는다: CORE는 ID를 테이블 수와 부분 입력 이름에만 쓰므로 길이 n의 빈 문자열 배열로 충분하다.
 * 입력 모양이 틀리면 RangeError를 던진다.
 */
export function runLayoutRequest(request: LayoutRequest): Float32Array {
  const n = request.width.length;
  const input: LayoutInput = {
    ids: Array.from({ length: n }, () => ''),
    width: request.width,
    height: request.height,
    edgeParent: request.edgeParent,
    edgeChild: request.edgeChild,
    cluster: request.cluster,
  };
  const tables = Array.from(request.tables);
  const context: OverlapContext = {
    obstacles: request.obstacles,
    obstacleBack: request.obstacleBack,
    groupCollapsed: request.groupCollapsed,
    groupTitle: request.groupTitle,
  };
  if (request.kind === 'all') return layoutTables(input).positions;
  if (request.kind === 'selection') {
    return arrangeSelection(input, tables, request.positions, context).positions;
  }
  if (request.kind === 'overlaps') {
    // 겹친 표만 움직일 수 있다(D-21). 선택이 있으면 그 가운데 겹친 표만
    const overlapping = overlappingTables(
      request.positions,
      request.width,
      request.height,
      request.cluster,
      context,
    );
    if (tables.length > 0) {
      const chosen = new Uint8Array(n);
      for (const t of tables) chosen[t] = 1;
      for (let t = 0; t < n; t++) if (!chosen[t]) overlapping[t] = 0;
    }
    return Float32Array.from(
      resolveOverlaps({
        positions: request.positions,
        width: request.width,
        height: request.height,
        group: request.cluster,
        movable: overlapping,
        mode: 'extract',
        ...context,
      }).positions,
    );
  }
  return layoutPending(input, tables, request.positions).positions;
}

/** 워커 전역에 요청 처리기를 건다. 결과 위치 버퍼는 transfer로 돌려준다. 계산이 실패하면 오류 문구만 보낸다 */
export function attachLayoutWorker(scope: LayoutWorkerScope): void {
  scope.onmessage = (event) => {
    const request = event.data;
    let positions: Float32Array;
    try {
      positions = runLayoutRequest(request);
    } catch (error) {
      scope.postMessage({ id: request.id, error: String((error as Error)?.message ?? error) }, []);
      return;
    }
    scope.postMessage({ id: request.id, positions }, [positions.buffer as ArrayBuffer]);
  };
}
