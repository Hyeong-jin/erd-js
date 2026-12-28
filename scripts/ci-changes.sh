#!/usr/bin/env bash
# CI 변경 감지 — 바뀐 파일로 돌릴 검사를 고른다. GitHub CI(changes 작업)와 로컬 CI(scripts/ci-local.sh)가 함께 쓴다.
#
# 사용: bash scripts/ci-changes.sh [기준 ref, 기본 origin/main]
# 환경 변수: FULL=true면 변경 감지 없이 모두 true. GITHUB_OUTPUT이 있으면 그 파일에도 쓴다.
#   SCHEDULED=true(GitHub 정기 실행)이고 지난 7일 동안 HEAD에 새 커밋이 없으면 FULL보다 먼저 모두 false로 끝낸다
#   (쉬는 주에는 이 감지 작업만 돌고 나머지는 건너뛴다. Actions 사용 시간 절감, 2026-11-17).
#   INCLUDE_WORKTREE=true(로컬 CI)면 커밋하지 않은 수정과 추적하지 않는 새 파일도 바뀐 파일로 본다.
# 출력(key=value, 한 줄씩):
# - code: 문서(.md)가 아닌 파일이 바뀌었다.
# - engine: 엔진 대리 지표에 영향을 주는 경로(packages/core, packages/bench-data, bench/engine-ci, 공용 설정)가 바뀌었다.
# - e2e: 패키지·예제(packages/, examples/, 공용 설정)가 바뀌었다. apps/showcase만 바뀐 경우는 해당하지 않는다.
# - vscode: VS Code 확장 패키지(ERD 편집기 apps/vscode-extension/, 마크다운 미리보기 apps/vscode-markdown/, 확장 팩
#   apps/vscode-extension-pack/, 두 확장의 공용 모듈 apps/vscode-common/), 확장이 소스째 묶는 packages/core·packages/ddl·
#   packages/markdown(마크다운 미리보기, SPEC-MDVIEW-001 REQ-MDV-023), packages/mermaid(마크다운 미리보기의 erDiagram 펜스,
#   SPEC-MERMAID-001 REQ-MMD-022), packages/ai(AI 명령창), 공용 설정이 바뀌었다(SPEC-VSCODE-001 REQ-VSC-025).
#   참이면 세 .vsix 만들기·파일 목록 검사·두 확장의 실제 VS Code 스모크 시험을 더 돈다.
# - nodes: GitHub check 작업의 Node 버전. 평소 22.x 하나, 전체 실행이면 22.x와 24.x.
set -euo pipefail

base="${1:-origin/main}"

emit() {
  printf '%s\n' "$@"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf '%s\n' "$@" >> "$GITHUB_OUTPUT"
  fi
}

if [ "${SCHEDULED:-false}" = "true" ] && [ -z "$(git log --since='7 days ago' --format=%H -1 HEAD)" ]; then
  echo "Scheduled run: no commits on HEAD in the last 7 days; skipping every job" >&2
  emit "code=false" "engine=false" "e2e=false" "vscode=false" 'nodes=["22.x"]'
  exit 0
fi

if [ "${FULL:-false}" = "true" ]; then
  echo "Full run (FULL=true)" >&2
  emit "code=true" "engine=true" "e2e=true" "vscode=true" 'nodes=["22.x","24.x"]'
  exit 0
fi

changed=$(git diff --name-only "$base...HEAD")
if [ "${INCLUDE_WORKTREE:-false}" = "true" ]; then
  changed=$(printf '%s\n%s\n%s\n' "$changed" "$(git diff --name-only HEAD)" "$(git ls-files --others --exclude-standard)" | grep -v '^$' | sort -u || true)
fi
echo "Changed files against $base:" >&2
echo "$changed" >&2

code_files=$(echo "$changed" | grep -Ev '\.md$|^$' || true)
shared='^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.github/workflows/ci\.yml|scripts/ci-changes\.sh)$'

code=false
engine=false
e2e=false
vscode=false
if [ -n "$code_files" ]; then code=true; fi
if echo "$code_files" | grep -Eq "^(packages/core/|packages/bench-data/|bench/engine-ci/)|$shared"; then engine=true; fi
if echo "$code_files" | grep -Eq "^(packages/|examples/)|$shared"; then e2e=true; fi
if echo "$code_files" | grep -Eq "^(apps/vscode-(extension|markdown|extension-pack|common)/|packages/core/|packages/ddl/|packages/markdown/|packages/mermaid/|packages/ai/)|$shared"; then vscode=true; fi

emit "code=$code" "engine=$engine" "e2e=$e2e" "vscode=$vscode" 'nodes=["22.x"]'
