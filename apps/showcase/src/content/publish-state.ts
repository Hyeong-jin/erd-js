// 게시 상태 표 (SPEC-SITE-003 REQ-DOC-016, design.md §6). 패키지 이름(또는 VS Code 확장 ID) → npm·Marketplace에 게시했는지.

// @MX:NOTE: [AUTO] "게시 예정" 표시의 유일한 근거다. 게시하면 이 표의 그 칸 하나만 true로 바꾼다 — 다른 소스는 고치지 않는다.
// 2026-12-02 조사에서 아홉 모두 게시 전이었다(research.md §7, 사용자 결정 10 "모두 붙임").
// @MX:SPEC: SPEC-SITE-003
export const PUBLISH_STATE = {
  '@erd-js/core': false,
  '@erd-js/ddl': false,
  '@erd-js/react': false,
  '@erd-js/markdown': false,
  '@erd-js/mermaid': false,
  '@erd-js/cli': false,
  'erd-js.erd-js-vscode': false,
  'erd-js.erd-js-markdown': false,
  'erd-js.erd-js-pack': false,
} as const satisfies Record<string, boolean>;

export type PackageId = keyof typeof PUBLISH_STATE;

/** 시험이 표 칸 일부를 바꿔 끼운 값. 배포 코드는 쓰지 않는다 */
let override: Readonly<Record<PackageId, boolean>> | null = null;

export function isPublished(id: PackageId): boolean {
  return (override ?? PUBLISH_STATE)[id];
}

/** 시험 고리: 준 칸만 바꾼 표로 바꿔 끼운다. null이면 실제 표로 되돌린다(AC-DOC-016 (2)(3)) */
export function setPublishStateForTests(entries: Partial<Record<PackageId, boolean>> | null): void {
  override = entries ? { ...PUBLISH_STATE, ...entries } : null;
}
