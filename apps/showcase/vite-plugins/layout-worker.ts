// 자동 배치 워커를 사이트 번들에서 살리는 Vite 플러그인 (SPEC-SITE-001 M2, progress.md §E.2 M2 결정 기록).
//
// @erd-js/core는 new WorkerCtor(new URL('./layout-worker.js', import.meta.url), { type: 'module' })로 워커를 연다.
// 사이트는 패키지 소스를 직접 묶는데(vite.config.ts alias), 소스 폴더에서 './layout-worker.js'는 Vite가 layout-worker.ts
// (처리기를 달지 않는 계산 모듈)로 해석한다. 그래서 그대로 두면 개발 서버에서는 워커가 응답하지 않아 자동 배치가 영영 끝나지 않고,
// 빌드에서는 그 .ts 파일이 날것의 자산으로 복사돼 워커가 실패한다(엔진은 메인 스레드로 대신 계산하고 경고를 남긴다).
// 이 플러그인은 그 한 줄을 Vite의 `?worker&url` import(워커 진입 layout-worker-entry.ts를 자체 번들로 묶은 주소)로 바꾼다.
// 패키지 파일은 건드리지 않는다(spec.md §4 C5). 바꿀 문장이 사라지면 조용히 넘어가지 않고 빌드를 멈춘다.
import type { Plugin } from 'vite';

/** core가 워커를 여는 식(소스 그대로) */
export const LAYOUT_WORKER_URL = "new URL('./layout-worker.js', import.meta.url)";
/** 그 식이 들어 있는 core 소스 파일 */
export const LAYOUT_CLIENT_SUFFIX = '/packages/core/src/render/layout-client.ts';

const WORKER_ENTRY_IMPORT =
  "import __erdLayoutWorkerUrl from './layout-worker-entry.ts?worker&url';\n";
const REPLACEMENT = 'new URL(__erdLayoutWorkerUrl, import.meta.url)';

/** layout-client.ts면 바꾼 코드, 다른 모듈이면 null. 바꿀 식이 없으면 예외(core가 워커 여는 방식을 바꿨다는 뜻) */
export function rewriteLayoutWorkerUrl(code: string, id: string): string | null {
  const path = id.split('?', 1)[0]?.replace(/\\/g, '/') ?? '';
  if (!path.endsWith(LAYOUT_CLIENT_SUFFIX)) return null;
  if (!code.includes(LAYOUT_WORKER_URL)) {
    throw new Error(
      `showcase: ${LAYOUT_WORKER_URL} not found in ${path}; update vite-plugins/layout-worker.ts`,
    );
  }
  return WORKER_ENTRY_IMPORT + code.replace(LAYOUT_WORKER_URL, REPLACEMENT);
}

export function erdLayoutWorker(): Plugin {
  return {
    name: 'showcase:erd-layout-worker',
    // Vite 내장 new URL(…, import.meta.url) 자산 처리보다 먼저 바꿔야 한다
    enforce: 'pre',
    // vitest는 워커를 열지 않는다(happy-dom에는 Worker가 없다). 시험 실행에서는 끈다
    apply: (_config, env) => env.mode !== 'test',
    transform(code, id) {
      const out = rewriteLayoutWorkerUrl(code, id);
      return out === null ? null : { code: out, map: null };
    },
  };
}
