#!/usr/bin/env bash
# erd-js 쇼케이스를 Cloudflare Pages에 수동 배포한다 (SPEC-SITE-001 REQ-SITE-011·012, AC-SITE-011).
#
# 사용법(저장소 어디서든): pnpm --filter @erd-js/showcase run deploy
#   `pnpm --filter … deploy`(run 없이)는 pnpm 내장 deploy 명령이 되므로 반드시 `run`을 붙인다.
#
# 순서: 로그인 확인 → (없으면) Pages 프로젝트 생성 → 전체 빌드 → 확장 파일 넣기 → 출력 검사 → main 브랜치(프로덕션)로 배포.
# wrangler는 package.json에 넣지 않고 아래 고정 버전을 pnpm dlx로 실행한다. 의존성으로 넣으면 workerd 등이
# 잠금 파일과 모든 CI 설치에 들어간다.
set -euo pipefail

WRANGLER_VERSION="4.162.0"
PROJECT_NAME="erd-js-showcase"
PRODUCTION_BRANCH="main"

# 스크립트 위치에서 앱 디렉터리(apps/showcase)를 구한다. wrangler.toml을 읽도록 그 안에서 실행한다.
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

wrangler() {
  pnpm dlx "wrangler@${WRANGLER_VERSION}" "$@"
}

# whoami --json은 로그인되어 있지 않으면 0이 아닌 종료 코드로 끝난다.
if ! wrangler whoami --json >/dev/null 2>&1; then
  echo "Cloudflare에 로그인되어 있지 않습니다(또는 wrangler를 내려받지 못했습니다)." >&2
  echo "다음 명령으로 로그인한 뒤 다시 실행하세요:" >&2
  echo "  pnpm dlx wrangler@${WRANGLER_VERSION} login" >&2
  exit 1
fi

# 첫 배포라면 프로덕션 브랜치를 main으로 정해 프로젝트를 만든다.
projects="$(wrangler pages project list --json)"
if ! grep -q "\"${PROJECT_NAME}\"" <<<"$projects"; then
  echo "Pages 프로젝트 ${PROJECT_NAME}이 없어 새로 만듭니다(프로덕션 브랜치: ${PRODUCTION_BRANCH})."
  # wrangler 4.162는 새 Pages 프로젝트 생성을 Workers 통합판으로 넘기려다 실패한다(Missing entry-point …, 2026-11-16 확인).
  # --force는 기존 Cloudflare Pages에 바로 만든다. 생성 때 한 번만 필요하고, 이후 pages deploy는 넘기지 않고 Pages로 간다
  wrangler pages project create "$PROJECT_NAME" --production-branch "$PRODUCTION_BRANCH" --force
fi

# 확장 묶음은 패키지 dist/를 쓰므로 전체를 빌드한다(사이트 dist/도 여기서 만든다).
pnpm -w run build

# VS Code 확장 파일(임시, Marketplace 게시 전): 이름은 src/content/vsix-downloads.ts와 같다.
mkdir -p dist/downloads
for ext in vscode-extension:erd-js-vscode vscode-markdown:erd-js-markdown; do
  dir="../${ext%%:*}"
  file="$PWD/dist/downloads/${ext##*:}.vsix"
  pnpm -C "$dir" run package --out "$file"
  pnpm -C "$dir" run check:vsix "$file"
done

# CI의 검사와 같다: index.html이 있고, 최상위 404.html이 없어야 Pages가 SPA 경로를 index.html로 돌린다.
if [[ ! -f dist/index.html || -e dist/404.html ]]; then
  echo "빌드 출력이 SPA 배포 조건에 맞지 않습니다(dist/index.html 필요, dist/404.html 금지)." >&2
  exit 1
fi

# --branch를 프로덕션 브랜치로 고정한다. 생략하면 wrangler가 현재 git 브랜치를 읽어 미리보기로 올릴 수 있다.
wrangler pages deploy dist --project-name "$PROJECT_NAME" --branch "$PRODUCTION_BRANCH"

echo "배포를 마쳤습니다: https://${PROJECT_NAME}.pages.dev (사용자 지정 도메인을 붙였다면 https://erd.gs-soft.app)"
