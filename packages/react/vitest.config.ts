import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * @erd-js/react 단위 시험 설정. 기본은 이 패키지의 devDependency인 React 19로 돈다.
 * React 18 실행(vitest.react18.config.ts)은 이 함수에 test-react18 설치 경로를 넘겨 react·react-dom만 바꾼다.
 */
export function reactTestConfig(react: { readonly dir: string; readonly label: string }) {
  return defineConfig({
    // core 소스 시험 빌드와 같은 값(core vitest.config.ts): GL 계측 래퍼 연결 코드를 켠다
    define: { __ERD_DEV__: 'true' },
    resolve: {
      alias: [
        // core를 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응)
        { find: /^@erd-js\/core$/, replacement: here('../core/src/index.ts') },
        { find: /^@erd-js\/core\/ui$/, replacement: here('../core/src/ui/index.ts') },
        // react·react-dom 진입점(react/jsx-runtime, react-dom/client, react-dom/server 포함)을 고른 설치에서 읽는다.
        // react-dom은 Node가 실제 경로에서 require('react')를 풀므로 pnpm이 맞춘 같은 버전의 react를 쓴다
        { find: /^react(\/.*)?$/, replacement: `${react.dir}/react$1` },
        { find: /^react-dom(\/.*)?$/, replacement: `${react.dir}/react-dom$1` },
      ],
    },
    test: {
      name: react.label,
      environment: 'node',
      include: ['test/**/*.test.{ts,tsx}'],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        reporter: ['text', 'json-summary'],
        // 커버리지 게이트(spec.md §4 테스트: React 패키지 85% 이상)
        thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
      },
    },
  });
}

export default reactTestConfig({ dir: here('node_modules'), label: 'react-19' });
