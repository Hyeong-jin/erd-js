// 자동 배치 모듈 워커 진입점 (SPEC-ENGINE-001 T-060, design.md §7). tsup이 별도 청크 dist/layout-worker.js로 묶는다(20 KB 이하).
// 엔진은 이 파일을 import하지 않고 new Worker(new URL('./layout-worker.js', import.meta.url), { type: 'module' })로 연다.
// 워커 전역(self)에 요청 처리기를 거는 것이 이 모듈의 유일한 일이다. 창(window)에서는 열지 않는다.
// 실행기(layout-runner.ts)는 정적으로 가져온다(SPEC-LAYOUT-001 design.md §14.1).
import { attachLayoutWorker } from './layout-runner.js';
import type { LayoutWorkerScope } from './layout-worker.js';

declare const self: LayoutWorkerScope;

attachLayoutWorker(self);
