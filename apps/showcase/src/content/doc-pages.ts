// 새 기능 페이지 목록 (SPEC-SITE-003 REQ-DOC-013, design.md §8). 페이지와 시험(test/docs-pages.test.ts)이 함께 읽는다.
// 키는 페이지 모듈 이름이자 재설계 전 경로다(지금 자리는 router.ts ROUTE_ALIASES). 테이블·꾸밈·검색·관계는 편집 가이드(pages/editing-guide.ts)에 있다.

export interface DocPage {
  /** 이 페이지 문구 키의 앞머리(`<key>.<절>.title` 등) */
  readonly key: string;
  /** 절 이름 차례. 절 id는 sectionId(경로, 이름) */
  readonly sections: readonly string[];
  /** 페이지 끝 "관련 SPEC"에 적는 SPEC 번호(저장소 링크는 두지 않는다, REQ-DOC-022) */
  readonly specs: readonly string[];
}

export const DOC_PAGES = {
  '/fit-view': {
    key: 'fitView',
    sections: ['fit', 'content-bounds', 'insets', 'refit'],
    specs: ['SPEC-UI-005'],
  },
  '/ui-options': {
    key: 'uiOptions',
    sections: ['toolbar-container', 'inspector-empty', 'hide', 'nonce', 'slots'],
    specs: ['SPEC-UI-002'],
  },
  '/mermaid': {
    key: 'mermaid',
    sections: ['convert', 'api', 'lossy', 'vscode', 'install'],
    specs: ['SPEC-MERMAID-001'],
  },
  '/cli': {
    key: 'cli',
    sections: ['usage', 'output', 'json', 'exit-codes', 'syntax', 'install'],
    specs: ['SPEC-CLI-001', 'SPEC-AGENT-001'],
  },
  '/vscode': {
    key: 'vscode',
    sections: ['extensions', 'editor', 'preview', 'requirements', 'download', 'install'],
    specs: ['SPEC-VSCODE-001', 'SPEC-MDVIEW-001'],
  },
  // AI 명령창. SPEC 없이 설계 문서로 만들었다
  '/ai-command': {
    key: 'aiCommand',
    sections: ['try', 'browser', 'server', 'privacy'],
    specs: [],
  },
  // SPEC-PLUGIN-002 M6: 도메인 플러그인을 코드로 등록한 편집기, 안전 모드, 개발자 모드 폴더 싣기
  '/plugins': {
    key: 'plugins',
    sections: ['register', 'domains', 'checks', 'safe-mode', 'folders'],
    specs: ['SPEC-PLUGIN-001', 'SPEC-PLUGIN-002'],
  },
  '/changes': {
    key: 'changes',
    sections: ['input', 'drawing', 'minimap', 'focus', 'groups', 'colors'],
    specs: ['SPEC-VIEW-001'],
  },
} as const satisfies Record<string, DocPage>;

export type FeaturePath = keyof typeof DOC_PAGES;

/** 절 제목 요소 id: `<경로에서 앞 / 뺀 것>-<절>` (예: ui-options-hide) */
export function sectionId(path: FeaturePath, section: string): string {
  return `${path.slice(1)}-${section}`;
}
