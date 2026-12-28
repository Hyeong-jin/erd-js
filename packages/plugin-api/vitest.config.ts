import { defineConfig } from 'vitest/config';

// @erd-js/plugin-api 시험 설정(SPEC-PLUGIN-001 AC-PLG-004). 실행 코드가 없어 커버리지를 재지 않는다(plan.md §E E3):
// 문서 주석 시험과 타입 검사(tsc, test/compat.test-d.ts)로 갈음한다.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
