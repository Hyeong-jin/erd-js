import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

// 사이트 빌드 설정(패키지 소스 alias 포함)을 그대로 이어받고 시험 설정만 더한다.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'happy-dom',
      include: ['test/**/*.test.ts'],
      // 문구 파일은 언어별로 늦게 불러온다. 시험이 translate를 바로 쓸 수 있게 두 언어를 미리 불러 둔다(test/setup-i18n.ts)
      setupFiles: ['test/setup-i18n.ts'],
      coverage: {
        provider: 'v8',
        // 순수 논리 모듈만 잰다. 페이지·레이아웃·진입점(DOM 연결 코드)과 React 컴포넌트(src/demos/*.tsx)는 브라우저 확인 대상이다.
        include: [
          'src/router.ts',
          'src/page-host.ts',
          'src/page-focus.ts',
          'src/nav-menu.ts',
          'src/i18n/i18n.ts',
          'src/components/code-snippet.ts',
          // 코드 뷰어(SPEC-SITE-003): cm.ts까지 happy-dom에서 붙이기·바꾸기·정리를 잰다(그리기·입력은 실제 브라우저 확인)
          'src/components/code-viewer/*.ts',
          'src/components/debounce.ts',
          // 새 기능 페이지의 부품과 글 모듈(SPEC-SITE-003 M2): 설치 명령·게시 표시, 문서 절, 게시 상태 표, 라벨 도우미, 조각 원문
          'src/components/install-command.ts',
          'src/components/doc-section.ts',
          'src/content/*.ts',
          'src/demos/*.ts',
          // 성능 페이지의 GPU 없는 측정·데이터 모듈(SPEC-SITE-002 결정 D12)
          'src/perf/*.ts',
          'vite-plugins/*.ts',
        ],
        reporter: ['text', 'json-summary'],
        // 커버리지 게이트(저장소 공통 85%)
        thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
      },
    },
  }),
);
