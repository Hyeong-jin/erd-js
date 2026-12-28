# 개발에 참여하기

버그 신고, 제안, 풀 리퀘스트를 환영합니다. 큰 기능은 코드를 쓰기 전에 이슈로 먼저 이야기해 주세요.

## 버그 신고

아래 내용을 적어 주시면 원인을 빨리 찾을 수 있습니다.

- 어떻게 하면 문제가 생기는지
- 기대한 동작과 실제 동작
- 문제가 생기는 `.erd` 파일. 실제 업무 이름은 바꾸고 최대한 줄여 주세요
- 브라우저 또는 VS Code 버전, 운영체제

보안 문제는 공개 이슈로 올리지 말고 [SECURITY.md](SECURITY.md)를 따라 주세요.

## 준비

Node.js 22.18 이상과 pnpm 10이 필요합니다. `corepack enable`을 실행하면 맞는 pnpm 버전을 씁니다.

```sh
pnpm install
pnpm build
pnpm --filter @erd-js/showcase dev   # 데모 사이트를 개발 모드로 열기
```

## 검사

```sh
pnpm lint             # ESLint
pnpm format           # Prettier로 형식 맞추기
pnpm typecheck        # 타입 검사
pnpm test             # 단위 시험
pnpm test:coverage    # 단위 시험과 커버리지(85% 미만이면 실패)
pnpm test:e2e         # 브라우저 시험
pnpm test:scripts     # 저장소 스크립트 시험
pnpm bundle-size      # 번들 크기 상한 검사. 먼저 build
```

브라우저 시험을 처음 돌릴 때는 Chromium을 받아야 합니다.

```sh
pnpm --filter @erd-js/core exec playwright install --only-shell chromium
```

풀 리퀘스트를 올리기 전에는 `pnpm ci:local`을 돌려 주세요. 바뀐 파일을 보고 필요한 검사를 골라 차례로 돌리고, 요약을 `.local/verify/ci-local/`에 남깁니다. 모든 검사를 돌리려면 `pnpm ci:local --full`을 씁니다. 엔진을 고친 경우에는 한 시간 넘게 걸릴 수 있습니다.

GitHub의 자동 검사는 풀 리퀘스트마다 돌지 않고 매주 한 번 돕니다.

## 코드 규칙

- 동작을 바꾸면 시험도 함께 고칩니다. 버그를 고칠 때는 그 버그로 실패하는 시험을 먼저 넣습니다.
- `@erd-js/core`는 번들 크기에 상한이 있습니다. 새 의존성을 더하기 전에 이슈로 먼저 알려 주세요.
- 엔진의 공개 함수나 알림을 바꾸면 `scripts/ui-tables/engine-api.json`도 고칩니다. 내장 UI의 동작을 더하면 같은 폴더의 표에 행을 더합니다. `pnpm check:ui-tables`와 `pnpm check:e2e-features`가 확인합니다.
- 주석과 문서는 한국어로 씁니다. 이슈와 풀 리퀘스트는 영어로 써도 됩니다.

주석과 시험 이름에 있는 `SPEC-UI-001`, `REQ-UI-004`, `AC-UI-012`, `design.md` 같은 표기는 공개 전에 쓰던 내부 요구사항 번호와 문서 이름입니다. 이 저장소에는 없으니 읽을 때 넘어가도 됩니다. 새 코드에는 쓰지 않습니다.

## 라이선스

보내 주신 코드는 이 저장소와 같은 [MIT 라이선스](LICENSE)로 배포합니다.
