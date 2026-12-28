import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // 시험 빌드는 GL 계측 래퍼를 켠다 (SPEC-ENGINE-001 design.md §9.1). 배포 빌드(tsup.config.ts)는 false.
  define: { __ERD_DEV__: 'true' },
  resolve: {
    // 배치 인수 시험(AC-CORE-022)은 벤치마크 생성기의 1만 테이블 데이터를 쓴다.
    // bench-data는 core에 의존하므로 package.json 의존으로 넣으면 워크스페이스 순환이 생긴다.
    // 그래서 시험에서만 소스 경로로 직접 가리킨다 (tsconfig.json paths와 같은 대응).
    alias: {
      '@erd-js/bench-data': source('../bench-data/src/index.ts'),
      '@erd-js/core/model': source('src/model/index.ts'),
    },
  },
  test: {
    // core는 DOM 없이 동작해야 하므로 Node 환경에서만 실행한다 (REQ-CORE-024).
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // 무작위 스키마 1,000개 왕복·결정성 시험과 1만 테이블 배치 시험은 커버리지 계측이 켜진 공용 CI 실행기에서
    // 기본 5초를 넘길 수 있다(PR #2 Node 24.x에서 YAML 결정성 시험이 5초 초과로 실패, Node 22.x에서는 2.9초).
    // bench-data와 같은 값으로 넉넉히 둔다.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트 (plan.md §E.1, acceptance.md §3): 네 지표 모두 85% 아래면 test:coverage가 실패한다.
      thresholds: {
        lines: 85,
        functions: 85,
        branches: 85,
        statements: 85,
      },
    },
  },
});
