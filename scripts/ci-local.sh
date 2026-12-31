#!/usr/bin/env bash
# 로컬 CI — GitHub CI(.github/workflows/ci.yml)와 같은 검사를 이 컴퓨터에서 돌린다. PR 머지 기준이다.
# GitHub CI는 주 1회 정기 실행과 수동 실행만 한다(Actions 사용 시간 절감, 2026-11-17).
#
# 사용: pnpm ci:local [--full] [--base <ref>]
# - 바뀐 파일은 scripts/ci-changes.sh로 고른다(GitHub과 같은 규칙). 커밋하지 않은 수정과 새 파일도 포함한다.
#   --full이면 모든 검사를 돈다.
# - 빌드 결과물(dist, .next)을 지운 깨끗한 상태에서 시작한다. 남은 dist 때문에 타입 검사가 통과하는 일을 막는다.
# - lint와 format:check는 문서만 바뀌어도 돈다(마크다운도 prettier 대상).
# - VS Code 확장 키(vscode)가 참이면 세 .vsix(ERD 편집기 erd-js-vscode, 마크다운 미리보기 erd-js-markdown, 확장 팩 erd-js-pack)
#   만들기·파일 목록 검사와 두 확장의 실제 VS Code 스모크 시험(리눅스는 xvfb-run -a)을 더 돈다.
# - 단계별 로그와 요약은 .local/verify/ci-local/<HEAD 짧은 SHA>/에 남는다. 요약(summary.md)을 PR에 붙인다.
# - core 브라우저 시험은 GitHub CI(ui-a11y만)보다 넓게, 부하에 민감한 시간 시험 하나만 빼고 모두 돈다.
# - 첫 실패에서 멈추고 종료 코드 1을 돌려준다. 모두 통과하면 0.
set -uo pipefail

full=false
base=origin/main
while [ $# -gt 0 ]; do
  case "$1" in
    --full) full=true ;;
    --base)
      base="$2"
      shift
      ;;
    *)
      echo "unknown option: $1" >&2
      exit 2
      ;;
  esac
  shift
done

root=$(git rev-parse --show-toplevel)
cd "$root" || exit 2
git fetch -q origin main || echo "warning: git fetch origin main failed; comparing with the local $base" >&2

head=$(git rev-parse HEAD)
logdir=".local/verify/ci-local/$(git rev-parse --short HEAD)"
mkdir -p "$logdir"
summary="$logdir/summary.md"

code=false
engine=false
e2e=false
vscode=false
while IFS='=' read -r key value; do
  case "$key" in
    code) code="$value" ;;
    engine) engine="$value" ;;
    e2e) e2e="$value" ;;
    vscode) vscode="$value" ;;
  esac
done < <(INCLUDE_WORKTREE=true FULL="$full" bash scripts/ci-changes.sh "$base" 2> "$logdir/changes.log")
dirty=$(git status --porcelain | wc -l | tr -d ' ')

{
  echo "## 로컬 CI (\`pnpm ci:local\`)"
  echo
  echo "- HEAD: \`$head\` + 커밋하지 않은 변경 ${dirty}개(변경 감지에 포함)"
  echo "- 기준: \`$base\` (\`$(git rev-parse --short "$base")\`)"
  echo "- 환경: $(uname -sm), Node $(node -v), pnpm $(pnpm -v)"
  echo "- 변경 감지: code=$code engine=$engine e2e=$e2e vscode=$vscode (full=$full)"
  echo
  echo "| 단계 | 결과 | 시간 |"
  echo "|---|---|---|"
} > "$summary"

finish() {
  echo >> "$summary"
  echo "**결과: $1**" >> "$summary"
  echo
  cat "$summary"
  [ "$1" = "PASS" ] && exit 0
  exit 1
}

# step "이름" 명령... — 통과하면 PASS 줄을 남기고, 실패하면 로그 위치를 남기고 멈춘다.
step() {
  local name="$1"
  shift
  local log="$logdir/$(printf '%s' "$name" | tr -c 'A-Za-z0-9-' '_').log"
  local t0=$SECONDS
  echo "▶ $name" >&2
  if "$@" > "$log" 2>&1; then
    echo "| $name | PASS | $((SECONDS - t0))s |" >> "$summary"
  else
    local code=$?
    echo "| $name | FAIL (exit $code, \`$log\`) | $((SECONDS - t0))s |" >> "$summary"
    tail -20 "$log" >&2
    finish FAIL
  fi
}

# 종료 코드 1이어야 통과하는 시험 변경 실행
expect_exit1() {
  "$@"
  local code=$?
  echo "exit code $code (expected 1)"
  [ "$code" -eq 1 ]
}

clean_build_outputs() {
  rm -rf packages/core/dist packages/ddl/dist packages/mermaid/dist packages/plugin-api/dist packages/plugin-domain/dist packages/markdown/dist packages/react/dist packages/cli/dist apps/showcase/dist examples/nextjs/.next apps/vscode-extension/dist apps/vscode-markdown/dist
}

# 실제 VS Code 스모크 시험(SPEC-VSCODE-001 REQ-VSC-025). 리눅스는 화면이 없으므로 xvfb-run -a로 감싸고, macOS는 그대로 돈다.
# 사용: vscode_smoke <패키지 이름>(erd-js-vscode 또는 erd-js-markdown)
vscode_smoke() {
  # VS Code 버전 정보를 받는 연결이 느리면 Node 기본 한도(250 ms)를 넘어 ETIMEDOUT으로 멈춘다. 이 시험에서만 늘린다
  local -x NODE_OPTIONS="--network-family-autoselection-attempt-timeout=3000"
  if [ "$(uname -s)" = "Linux" ]; then
    xvfb-run -a pnpm --filter "$1" test:smoke
  else
    pnpm --filter "$1" test:smoke
  fi
}

showcase_spa_output() {
  test -f apps/showcase/dist/index.html && test ! -e apps/showcase/dist/404.html
}

bundle_grow_self_test() {
  local entry
  for entry in ui react markdown markdown-it remark dialects ddl mermaid; do
    expect_exit1 node scripts/bundle-size.mjs --grow "$entry" || return 1
  done
}

step "Install" pnpm install --frozen-lockfile
step "Lint" pnpm lint
step "Format check" pnpm format:check

if [ "$code" != "true" ]; then
  echo "| 나머지 검사 | 건너뜀(문서만 바뀜) | - |" >> "$summary"
  finish PASS
fi

step "Clean build outputs" clean_build_outputs
step "Typecheck (before build)" pnpm typecheck
step "Build" pnpm build
step "Showcase build output is a Pages SPA" showcase_spa_output
step "Test with coverage gate (85%)" pnpm test:coverage
step "Node import of built entries" pnpm test:node
step "Bundle-size script tests" pnpm test:scripts
step "UI tables and public engine API" pnpm check:ui-tables
step "Feature surface E2E coverage" pnpm check:e2e-features
step "Bundle size" pnpm bundle-size
step "Zero-byte growth with the DDL adapter" node scripts/bundle-size.mjs --adapter packages/ddl
step "Zero-byte growth with the Mermaid adapter" node scripts/bundle-size.mjs --adapter packages/mermaid
step "Bundle-size guard self-test (--grow)" bundle_grow_self_test

if [ "$vscode" = "true" ]; then
  # vsce가 묻는 창에서 멈추지 않게 표준 입력을 닫는다(묻는 일이 생기면 기본값 N으로 실패한다)
  step "VS Code editor .vsix package" pnpm --filter erd-js-vscode package < /dev/null
  step "VS Code editor .vsix file list and size" pnpm --filter erd-js-vscode check:vsix
  step "VS Code markdown .vsix package" pnpm --filter erd-js-markdown package < /dev/null
  step "VS Code markdown .vsix file list and size" pnpm --filter erd-js-markdown check:vsix
  step "VS Code extension pack .vsix package" pnpm --filter erd-js-pack package < /dev/null
  step "VS Code extension pack .vsix file list and size" pnpm --filter erd-js-pack check:vsix
  step "VS Code editor smoke in real VS Code" vscode_smoke erd-js-vscode
  step "VS Code markdown smoke in real VS Code" vscode_smoke erd-js-markdown
else
  echo "| VS Code extensions .vsix and smoke | 건너뜀(확장 경로 변경 없음) | - |" >> "$summary"
fi

if [ "$engine" = "true" ]; then
  step "Install Chromium (core)" pnpm --filter @erd-js/core exec playwright install --only-shell chromium
  step "Engine proxy metrics" pnpm --filter @erd-js/engine-ci check
  step "Engine guard self-test extra-draw" expect_exit1 pnpm --filter @erd-js/engine-ci check --runs 1 --deterministic-only --regression extra-draw
  step "Engine guard self-test full-upload" expect_exit1 pnpm --filter @erd-js/engine-ci check --runs 1 --deterministic-only --regression full-upload
else
  echo "| Engine proxy metrics | 건너뜀(엔진 경로 변경 없음) | - |" >> "$summary"
fi

if [ "$e2e" = "true" ]; then
  step "Install Chromium (core, react, markdown)" pnpm --filter @erd-js/core --filter @erd-js/react --filter @erd-js/markdown exec playwright install --only-shell chromium
  # core 브라우저 시험은 전부 돈다(GitHub CI는 ui-a11y만). 접근성 시험만 돌리면 다른 core 시험의 회귀가 병합 기준에서 빠진다
  # (SPEC-REL-001 M1b의 AC-UI-006, 2026-11-17 사용자 결정). 프레임당 생성 시간을 재는 AC-ENG-006 (a)만 뺀다.
  # 이 컴퓨터가 바쁘면 main에서도 4 ms를 넘는다(4.5·4.6·42 ms, 부하 평균 8~10). 그 시험은 엔진 성능 측정 때 따로 돈다.
  step "Core browser E2E (all but AC-ENG-006 (a) timing)" pnpm --filter @erd-js/core exec playwright test --grep-invert "AC-ENG-006 \\(a\\)"
  step "React 18 and 19 E2E" pnpm --filter @erd-js/react test:e2e
  step "Markdown E2E" pnpm --filter @erd-js/markdown test:e2e
  step "Next.js example build" pnpm --filter "@erd-js/example-nextjs..." run build
  step "Install Chromium (Next.js example)" pnpm --filter @erd-js/example-nextjs exec playwright install --only-shell chromium
  step "Next.js example E2E" pnpm --filter @erd-js/example-nextjs test:e2e
  step "use client after consumer bundlers" pnpm --filter @erd-js/example-nextjs check:use-client
else
  echo "| Browser E2E (4) | 건너뜀(packages·examples 변경 없음) | - |" >> "$summary"
fi

finish PASS
