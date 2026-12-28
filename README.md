# erd-js

브라우저에서 ERD(테이블과 관계를 그린 그림)를 보고 편집하는 TypeScript 라이브러리입니다. WebGL2로 그리며, 테이블 1만 개, 컬럼 10만 개 규모를 목표로 만들고 있습니다.

_An ERD editor for the web, written in TypeScript and drawn with WebGL2. It comes with a built-in UI, a text format for diagrams, DDL import and export for five databases, a React component, a CLI and VS Code extensions. The documentation is in Korean; the [demo site](https://erd.gs-soft.app) is also in English._

**[데모 사이트에서 써 보기](https://erd.gs-soft.app)**

> [!NOTE]
> 아직 개발 중입니다. npm과 VS Code Marketplace에 게시하지 않았고, 첫 버전이 나오기 전까지 API가 바뀔 수 있습니다.

> **AI 에이전트는 여기부터.** `.erd` 파일을 쓰거나 고치기 전에:
>
> 1. 문법 요약을 읽습니다(`erd syntax`): `npx @erd-js/cli syntax`
> 2. 쓴 파일을 검사합니다(`erd check`): `npx @erd-js/cli check <file>` (종료 코드 2면 고치고 다시, 목표는 0)
> 3. npm에 게시하기 전에는 이 저장소에서 빌드한 뒤 `node packages/cli/dist/cli.js syntax`, `node packages/cli/dist/cli.js check <file>`로 돌립니다.

## 할 수 있는 것

- 테이블, 컬럼, 관계, 그룹, 메모, 도형을 캔버스에서 바로 편집
- 큰 그림을 주제 영역 탭으로 나눠 보기, 자동 배치
- Oracle, SQL Server, PostgreSQL, MySQL, SQLite의 DDL 가져오기와 내보내기
- Mermaid `erDiagram`, JSON, YAML 읽고 쓰기, PNG로 저장
- 키보드만으로 편집, 밝은 테마와 어두운 테마

## 시작하기

Node.js 22.18 이상과 pnpm 10이 필요합니다.

```sh
git clone https://github.com/Hyeong-jin/erd-js.git
cd erd-js
corepack enable
pnpm install
pnpm --filter @erd-js/showcase dev
```

페이지에 편집기를 붙이는 코드입니다. 요소를 두 겹으로 둡니다. 안쪽에는 캔버스가, 바깥쪽에는 툴바와 패널이 붙습니다.

```html
<div style="position: relative; height: 600px">
  <div id="erd" style="width: 100%; height: 100%"></div>
</div>
```

```ts
import { createErd } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';

const container = document.getElementById('erd');
if (!container) throw new Error('#erd가 없습니다');

const editor = createErd(container, { ui: erdUi() });

editor.load({
  format: 'erd',
  text: `erd 1

table customer "고객" {
  id BIGINT [pk]
  name VARCHAR(100) [nn]
}
table orders "주문" {
  id BIGINT [pk]
  customer_id BIGINT [nn]
}

rel customer(id) ||..o{ orders(customer_id)
---
@pos customer 0 0
@pos orders 320 0
`,
});
editor.fitAll(); // 전체가 보이게 맞추기

// 저장할 텍스트
console.log(editor.serialize('erd'));
```

## 패키지

| 패키지                                      | 하는 일                                          | 문서                                                           |
| ------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------- |
| [`@erd-js/core`](packages/core)             | 데이터 모델, 엔진, 내장 UI                       | [코어](docs/core.md), [엔진](docs/engine.md), [UI](docs/ui.md) |
| [`@erd-js/react`](packages/react)           | React 18·19 컴포넌트                             | [React](docs/react.md)                                         |
| [`@erd-js/markdown`](packages/markdown)     | 마크다운의 `erd` 코드 블록을 다이어그램으로 표시 | [마크다운](docs/markdown.md)                                   |
| [`@erd-js/ddl`](packages/ddl)               | 다섯 DB의 DDL 가져오기와 내보내기                | [DDL](docs/ddl.md)                                             |
| [`@erd-js/mermaid`](packages/mermaid)       | Mermaid `erDiagram` 읽기와 쓰기                  | [Mermaid](packages/mermaid/README.md)                          |
| [`@erd-js/cli`](packages/cli)               | `.erd` 파일 검사와 자동 배치 명령                | [CLI](packages/cli/README.md)                                  |
| [`@erd-js/ai`](packages/ai)                 | 말로 ERD를 그리고 고치는 AI 명령창               | [웹 예제](examples/ai-web/README.md)                           |
| [`@erd-js/plugin-api`](packages/plugin-api) | 플러그인 작성용 타입(실험)                       | [플러그인](docs/plugins.md)                                    |

VS Code 확장은 [ERD 편집기](apps/vscode-extension/README.md)와 [마크다운 미리보기](apps/vscode-markdown/README.md) 두 가지입니다. 게시하기 전까지는 [데모 사이트의 VS Code 페이지](https://erd.gs-soft.app/integrations/vscode)에서 설치 파일을 받을 수 있습니다.

## 지원 환경

- 브라우저: WebGL2를 지원하는 브라우저. 자동 시험은 Chromium에서만 돌립니다
- Node.js 20.19 이상: 화면 없이 쓰는 기능과 CLI
- React 18 또는 19

## 참여하기

버그와 제안은 [이슈](https://github.com/Hyeong-jin/erd-js/issues)로 알려 주세요. 개발 방법은 [CONTRIBUTING.md](CONTRIBUTING.md), 보안 문제를 알리는 방법은 [SECURITY.md](SECURITY.md)에 있습니다.

## 라이선스

[MIT](LICENSE) © 지에스소프트(gs-soft.app)

시험에만 쓰는 Pretendard 글꼴(`packages/core/e2e/fonts/`)은 [SIL Open Font License 1.1](packages/core/e2e/fonts/OFL.txt)을 따릅니다.
