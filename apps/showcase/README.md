# erd-js 쇼케이스

erd-js의 모든 패키지(`@erd-js/core`, `@erd-js/ddl`, `@erd-js/react`, `@erd-js/markdown`, `@erd-js/mermaid`)를 실제로 동작하는 데모로 보여 주고, 새 기능과 `erd check` 명령, VS Code 확장을 설명하는 정적 사이트입니다. Vite로 만든 단일 페이지 앱이며 영어와 한국어를 지원합니다. `https://erd.gs-soft.app`에 Cloudflare Pages로 배포합니다. npm에는 게시하지 않습니다(`private`).

## 로컬 개발

저장소 루트에서 실행합니다.

```bash
pnpm install
pnpm --filter @erd-js/showcase dev        # 개발 서버
pnpm --filter @erd-js/showcase build      # dist/에 정적 파일 생성
pnpm --filter @erd-js/showcase preview    # 빌드 결과 미리보기
pnpm --filter @erd-js/showcase test       # 단위 시험
```

사이트는 패키지의 `dist/`가 아니라 소스를 직접 씁니다. `vite.config.ts`의 별칭(`sourceAliases`)이 `@erd-js/*` import를 `packages/*/src`로 돌리므로 패키지를 먼저 빌드하지 않아도 됩니다. 자동 배치 워커는 사이트 전용 Vite 플러그인(`vite-plugins/layout-worker.ts`)이 개발 서버와 빌드 모두에서 실제 워커로 엽니다.

## 페이지

경로는 21개입니다. 차례와 주소는 `src/router.ts`의 `ROUTE_PATHS`가, 메뉴 묶음과 이름은 `src/site-map.ts`가 정합니다. 위 메뉴는 묶음 여섯(플레이그라운드, 시작하기, 데이터 변환, 연동 도구, 성능, 문서)이고 로고가 홈입니다. 하위 페이지가 있는 묶음은 왼쪽에 목차가 붙습니다(`src/components/section-page.ts`). 페이지는 저마다 동적 import 청크라 들른 페이지의 코드만 내려받습니다.

| 묶음           | 경로                     | 이름             | 내용                                                           |
| -------------- | ------------------------ | ---------------- | -------------------------------------------------------------- |
| 홈             | `/`                      | 홈               | 누르면 켜지는 편집기. 바꾼 내용은 플레이그라운드로 이어짐      |
| 플레이그라운드 | `/playground`            | 플레이그라운드   | 편집기 하나로 하는 체험 일곱(주소 해시가 고름), 모델 확인 패널 |
| 시작하기       | `/start`                 | 최소 구현        | `@erd-js/core` 설치 명령과 최소 코드                           |
| 시작하기       | `/start/agents`          | AI 에이전트 안내 | `erd syntax`·`check`·`layout` 차례                             |
| 데이터 변환    | `/formats`               | 스키마 형식      | `.erd`·JSON·YAML 세 칸 상호 변환                               |
| 데이터 변환    | `/formats/ddl`           | DB 타입과 DDL    | 다섯 DB DDL 내보내기·가져오기                                  |
| 데이터 변환    | `/formats/mermaid`       | Mermaid          | `@erd-js/mermaid`로 erDiagram 읽고 쓰기                        |
| 연동 도구      | `/integrations`          | React·Next.js    | `ErdEditor` 제어·비제어                                        |
| 연동 도구      | `/integrations/markdown` | Markdown         | `renderErdBlocks`                                              |
| 연동 도구      | `/integrations/cli`      | CLI              | `erd check` 명령과 출력 예                                     |
| 연동 도구      | `/integrations/vscode`   | VS Code          | 확장 셋, 확장 파일 내려받기, 설치 명령                         |
| 연동 도구      | `/integrations/ai`       | AI 명령창        | 말로 그리고 고치기, 사이트 서버 연결. 정해진 답만 하는 가짜 AI |
| 성능           | `/performance`           | 성능             | 테이블 1,000·5,000·10,000개 측정(SPEC-SITE-002)                |
| 문서           | `/docs`                  | 엔진 API         | UI 없는 `createErd`, 명령, 테마·표기법, 자동 배치, 읽기 전용   |
| 문서           | `/docs/engine/viewport`  | 화면 맞춤        | 보기 여백, 내용 범위 읽기                                      |
| 문서           | `/docs/ui`               | 내장 UI          | 부품 켜고 끄기, 호스트 부품, 문구 바꾸기                       |
| 문서           | `/docs/ui/layout`        | UI 배치          | 바깥 툴바, 빈 속성 패널 숨김, CSS 변수, CSP nonce              |
| 문서           | `/docs/editing`          | 편집 가이드      | 플레이그라운드 체험마다 쓰는 법과 API 조각                     |
| 문서           | `/docs/shortcuts`        | 단축키           | 엔진의 `DEFAULT_KEYMAP`을 그대로 읽은 표                       |
| 문서           | `/docs/plugins`          | 플러그인         | 도메인 플러그인 코드 등록, 안전 모드, 개발자 모드 폴더 싣기    |
| 문서           | `/docs/changelog`        | 변경 이력        | 엔진·내장 UI의 작은 변화                                       |

- 재설계 전 주소 18개(`/engine-api`, `/react` 등)는 `ROUTE_ALIASES`가 새 자리로 넘깁니다. 밖에 걸린 링크가 끊기지 않도록 지우지 않습니다.
- 테이블 편집, 컬럼 꾸밈, 툴바 검색, 관계 편집의 설명과 코드 조각은 편집 가이드 한 페이지에 있습니다. 글은 문구 키(`tableEditing.*` 등)에, 조각은 `src/demos/*-demos.ts`에 둡니다.
- 페이지를 더할 때는 `router.ts`, `routes.ts`, `site-map.ts`와 `test/expected-routes.ts`에 함께 더합니다.
- CLI 페이지는 `@erd-js/cli`를 가져오지 않고 명령과 출력 예만 보입니다. 출력 예(`src/content/cli-sample.ts`)는 시험이 CLI 소스로 다시 만들어 비교합니다.

## 코드 뷰어 (CodeMirror 6)

코드 조각과 입력칸은 CodeMirror 6 편집기로 보이며 줄 번호와 구문 색이 있습니다. 코드는 `src/components/code-viewer/`에 있습니다.

| 파일              | 하는 일                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `index.ts`        | 페이지가 부르는 입구 `createCodeViewer`, 페이지 단위 정리 모음 `createViewerScope`              |
| `load.ts`         | CM6 묶음과 언어 지원을 한 번만 불러오는 캐시                                                    |
| `cm.ts`           | 편집기 만들기(줄 번호, 기본 키, 입력칸의 실행 취소, 읽기 전용 지킴)                             |
| `languages.ts`    | 언어 이름과 언어마다 불러오는 함수                                                              |
| `highlight.ts`    | 모든 언어가 함께 쓰는 색 규칙. 색은 `src/styles.css`의 `--code-*` 변수라 밝음·어두움을 따릅니다 |
| `erd-language.ts` | `.erd` 색칠용 토큰기(파서와 다르게 읽을 수 있는 근사)                                           |

- 읽기 전용 조각은 `createCodeSnippet({ code, language, caption, t, scope })`(`src/components/code-snippet.ts`, 복사 단추 포함)로 만듭니다. 입력칸(데이터 형식 세 칸, DDL 가져오기, Markdown·Mermaid 원문)은 `createCodeViewer({ …, readOnly: false, id, labelledBy })`로 만듭니다.
- 처음에는 대체 요소(`pre > code` 또는 `textarea`)를 그리고, CM6을 늦게 불러와 같은 자리에서 바꿉니다. 불러오기에 실패하면 화면 문구 없이 대체 요소를 그대로 둡니다. 페이지 정리 때 `scope.destroyAll()`이 뷰어를 없앱니다.
- CM6은 `import('./cm')`와 언어별 동적 import로만 들어옵니다. `index.ts`·`load.ts`·`languages.ts`에서 CM6을 정적으로 가져오면 모든 페이지의 첫 청크에 CM6이 들어갑니다(`load.ts`의 `@MX:WARN`).
- 언어 이름은 `ts`, `tsx`, `shell`, `json`, `yaml`, `sql`, `markdown`, `erd`, `plain`이고, 모르는 이름은 `plain`으로 읽습니다.

언어를 더하는 방법:

1. 언어 패키지를 `apps/showcase/package.json` `dependencies`에 `^`·`~` 없는 정확한 판으로 더합니다. 기존 `@codemirror/*`·`@lezer/*`도 모두 정확한 판입니다.
2. `languages.ts`의 `LANGUAGE_NAMES`에 이름을, `LANGUAGE_LOADERS`에 그 언어를 동적 import로 부르는 함수를 더합니다. 정적 import는 쓰지 않습니다.
3. `test/code-viewer-languages.test.ts`의 `SAMPLES`와 `EXPECTED_NAME`에 그 언어 행을 더합니다. 두 표가 `Record<LanguageName, …>`라 빠뜨리면 타입 검사가 실패합니다.
4. 색은 `highlight.ts`의 공용 규칙을 그대로 씁니다. 새 색이 필요하면 `styles.css`의 밝음·어두움 두 곳에 `--code-*` 변수를 함께 더합니다.
5. `pnpm --filter @erd-js/showcase build` 출력에서 새 언어가 따로 청크로 나오고 첫 청크(`assets/index-*.js`)가 커지지 않았는지 봅니다.

## 게시 상태 표

설치 명령 조각 옆의 "게시 예정"(영어 "Not yet published") 표시는 `src/content/publish-state.ts`의 `PUBLISH_STATE` 표 하나로 정합니다. 칸은 npm 패키지 여섯(`@erd-js/core`, `ddl`, `react`, `markdown`, `mermaid`, `cli`)과 VS Code 확장 ID 셋(`erd-js.erd-js-vscode`, `erd-js.erd-js-markdown`, `erd-js.erd-js-pack`)이며, 지금은 모두 `false`(게시 전)입니다.

- 설치 명령 조각(`src/components/install-command.ts`)은 칸이 `false`이면 제목줄에 표시를 달고, 화면 낭독기가 명령과 함께 읽도록 `aria-describedby`로 잇습니다. 명령 글은 `src/content/install-commands.ts`, 표시 글은 문구 키 `publish.notYet`입니다.
- 지금 설치 명령이 보이는 곳은 최소 구현(`@erd-js/core`), Mermaid(`@erd-js/mermaid`), CLI(`@erd-js/cli`), VS Code(확장 셋)입니다.
- 패키지를 게시하면 그 칸 하나만 `true`로 바꿉니다. 다른 소스는 고치지 않습니다. 시험(`test/install-command.test.ts`)은 `setPublishStateForTests`로 칸을 바꿔 끼워 표시가 표를 따르는지 봅니다.

## 배포 (수동)

배포는 자기 컴퓨터에서 직접 실행합니다. GitHub Actions 배포나 API 토큰 비밀 값은 쓰지 않습니다. wrangler는 의존성에 넣지 않고 `scripts/deploy.sh`가 고정 버전(`wrangler@4.162.0`)을 `pnpm dlx`로 실행합니다.

1. Cloudflare에 한 번 로그인합니다.

   ```bash
   pnpm dlx wrangler@4.162.0 login
   ```

2. 배포합니다. 프로젝트 `erd-js-showcase`가 없으면 스크립트가 프로덕션 브랜치 `main`으로 먼저 만들고, 저장소 전체와 사이트를 빌드한 뒤 프로덕션으로 올립니다. VS Code 확장 파일 둘(`.vsix`)도 새로 만들어 `dist/downloads/`에 넣습니다. VS Code 페이지의 "파일로 설치"가 이 파일을 가리키며, Marketplace에 게시하면 뺍니다.

   ```bash
   pnpm --filter @erd-js/showcase run deploy
   ```

   `run`을 꼭 붙입니다. `pnpm --filter @erd-js/showcase deploy`는 이 스크립트가 아니라 pnpm 내장 `deploy` 명령을 실행합니다.

3. 첫 배포 뒤 한 번만, Cloudflare 대시보드 → **Workers & Pages** → `erd-js-showcase` → **Custom domains** → **Set up a domain**에서 `erd.gs-soft.app`을 입력하고 DNS 레코드 추가를 확인합니다. `gs-soft.app` 영역이 같은 계정에 있으므로 CNAME 레코드는 Cloudflare가 만듭니다. 레코드를 미리 손으로 만들지 않습니다.

이후 배포는 2단계만 반복합니다. 배포 설정은 `wrangler.toml`이 기준이며, 대시보드에서는 같은 항목을 볼 수만 있습니다.

## SPA 경로

빌드 출력에 최상위 `404.html`이 없으면 Pages는 사이트를 단일 페이지 앱으로 보고, 파일이 없는 경로(`/react` 등)에 `index.html`을 내줍니다. 그래서 `public/`에 `404.html`을 두지 않습니다. CI의 빌드 단계 뒤 검사와 배포 스크립트가 이 조건(`dist/index.html` 있음, `dist/404.html` 없음)을 확인합니다.
