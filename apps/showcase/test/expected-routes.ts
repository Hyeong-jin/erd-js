// 시험이 함께 쓰는 기대 경로 목록 (2026-12 재설계). 페이지를 더하면 이 목록에도 더한다.

/** 사이트의 모든 경로. 차례가 메뉴와 하위 목차 차례다 */
export const EXPECTED_ROUTES = [
  '/',
  '/playground',
  '/start',
  '/start/agents',
  '/formats',
  '/formats/ddl',
  '/formats/mermaid',
  '/integrations',
  '/integrations/markdown',
  '/integrations/cli',
  '/integrations/vscode',
  '/integrations/ai',
  '/performance',
  '/docs',
  '/docs/engine/viewport',
  '/docs/ui',
  '/docs/ui/layout',
  '/docs/editing',
  '/docs/shortcuts',
  '/docs/plugins',
  '/docs/changelog',
] as const;

/** 재설계 전에 공개했던 주소와 지금 자리. 밖에서 걸어 둔 링크가 끊기지 않아야 하므로 지우지 않는다 */
export const EXPECTED_ALIASES = {
  '/engine-api': '/docs',
  '/built-in-ui': '/docs/ui',
  '/data-formats': '/formats',
  '/db-ddl': '/formats/ddl',
  '/react': '/integrations',
  '/markdown': '/integrations/markdown',
  '/table-editing': '/playground#table',
  '/column-style': '/playground#style',
  '/toolbar-search': '/playground#search',
  '/fit-view': '/docs/engine/viewport',
  '/ui-options': '/docs/ui/layout',
  '/relationships': '/playground#relationships',
  '/mermaid': '/formats/mermaid',
  '/cli': '/integrations/cli',
  '/vscode': '/integrations/vscode',
  '/ai-command': '/integrations/ai',
  '/plugins': '/docs/plugins',
  '/changes': '/docs/changelog',
} as const;

/** 새 기능 페이지 모듈의 이름(DOC_PAGES의 키, src/pages/<이름>.ts). 재설계 전 경로와 같은 글이다 */
export const FEATURE_PATHS = [
  '/fit-view',
  '/ui-options',
  '/mermaid',
  '/cli',
  '/vscode',
  '/ai-command',
  '/plugins',
  '/changes',
] as const;
