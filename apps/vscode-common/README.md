# @erd-js/vscode-common

erd-js VS Code 확장 두 개(`apps/vscode-extension`의 `erd-js-vscode`, `apps/vscode-markdown`의 `erd-js-markdown`)가 함께 쓰는 소스 전용 비공개 패키지입니다. 따로 빌드하거나 `.vsix`로 만들지 않고, 게시하지도 않습니다. 두 확장은 `devDependencies`의 `workspace:*`로 이 패키지를 받아 `package.json` `exports`가 가리키는 `.ts`를 esbuild로 묶거나(확장 소스), Node 형식 제거로 바로 import합니다(빌드·검사 스크립트).

| 진입점                                 | 내용                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `@erd-js/vscode-common/theme`          | VS Code 테마 종류 → 엔진 테마(`themeForKind`, `EngineTheme`)                                     |
| `@erd-js/vscode-common/worker-rewrite` | core 자동 배치 워커 식을 번들 안에서 `blob:` URL로 바꾸기와 브라우저 번들 검사                   |
| `@erd-js/vscode-common/build`          | esbuild 도우미: 워커 소스, 브라우저 번들(IIFE), 확장 호스트(CJS), 스모크 시험, 제3자 고지문 쓰기 |
| `@erd-js/vscode-common/notices`        | 번들 입력에서 node_modules 패키지를 찾고 고지문(`dist/ThirdPartyNotices.txt`)을 만드는 규칙      |
| `@erd-js/vscode-common/vsix-check`     | `.vsix`(zip) 항목 읽기, 공통 허용 항목(매니페스트·README·LICENSE·아이콘), 허용 목록 비교와 출력  |

- 시험: `pnpm --filter @erd-js/vscode-common test`, `test:coverage`(네 지표 85%, `src/build.ts`는 두 확장의 빌드 단계가 확인)
- 아이콘: 원본은 `assets/icon.svg`입니다. 바꾼 뒤 `pnpm --filter @erd-js/vscode-common render:icon`으로 세 패키지의 `images/icon.png`(128×128)를 다시 찍고 함께 커밋합니다.
- `src/**`는 vscode를 import하지 않습니다(저장소 `eslint.config.js` 규칙, `test/lint-boundary.test.ts`).
