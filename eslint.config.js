// @ts-check
// ESLint 플랫 설정 — TypeScript 소스와 설정 파일을 검사한다.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // 빌드 결과물, 커버리지, 저장소 골격 범위 밖의 디렉터리는 검사하지 않는다.
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      // 벤치마크·측정 키트가 만드는 산출물(gitignore 대상, 측정용 빌드 결과물 포함)
      '**/out/**',
      // Next.js 예제(SPEC-UI-001 M6)의 빌드 결과물과 next가 만드는 타입 선언 파일(gitignore 대상)
      '**/.next/**',
      '**/next-env.d.ts',
      // VS Code 확장(SPEC-VSCODE-001): 스모크 시험이 내려받는 VS Code 사본과 패키징한 설치본(gitignore 대상)
      '**/.vscode-test/**',
      '**/*.vsix',
      '.local/**',
      '.github/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    // Node에서 바로 실행하는 .mjs 스크립트(번들 크기 검사, 빌드 결과물 import 검사, 기준 기기 측정 워커).
    // globals 패키지를 더하지 않고 쓰는 Node 전역만 적는다.
    files: ['**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        performance: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
      },
    },
  },
  {
    // VS Code 확장(SPEC-VSCODE-001 design.md §1.4, AC-VSC-024): 논리 모듈과 웹뷰는 vscode를 import하지 않는다.
    // 논리 모듈은 vitest로 Node에서 시험하고, 웹뷰는 브라우저 번들이라 vscode 모듈이 없다. vscode API는 src/host/**만 쓴다.
    // 마크다운 미리보기 확장(apps/vscode-markdown)의 미리보기 스크립트(src/preview/**)도 브라우저 번들이라 같은 규칙이다
    // (SPEC-MDVIEW-001 AC-MDV-021, design.md §1.2). 두 확장이 함께 쓰는 apps/vscode-common/src/**도 vscode를 부르지 않는다.
    // 규칙이 실제로 걸리는지는 각 패키지의 test/lint-boundary.test.ts가 ESLint Node API로 확인한다.
    files: [
      'apps/vscode-extension/src/logic/**',
      'apps/vscode-extension/src/webview/**',
      'apps/vscode-markdown/src/logic/**',
      'apps/vscode-markdown/src/preview/**',
      'apps/vscode-chatgpt/src/logic/**',
      'apps/vscode-common/src/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vscode',
              message:
                'src/logic, src/webview, src/preview와 공용 모듈(apps/vscode-common)은 vscode를 import하지 않는다(SPEC-VSCODE-001 REQ-VSC-024). vscode API는 src/host/**에서만 쓴다.',
            },
          ],
        },
      ],
    },
  },
);
