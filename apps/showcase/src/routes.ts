// 경로 → 페이지 모듈 대응표. 페이지는 동적 import로 따로 청크가 되어, 들른 페이지의 코드만 내려받는다.
// 하위 목차가 있는 묶음은 withSection이 목차 틀을 씌운다. 옛 페이지 모듈은 새 자리에서 그대로 쓴다.
import { withSection } from './components/section-page';
import type { Lang } from './i18n/i18n';
import type { PageLoader, PageModule } from './page';
import { ROUTE_PATHS, matchRoute, type RoutePath } from './router';
import { SITE, type Section } from './site-map';

export interface RouteDef {
  readonly path: RoutePath;
  readonly section: Section;
  /** 문서 제목(<title>) */
  readonly label: Readonly<Record<Lang, string>>;
  readonly load: PageLoader;
}

const page = (module: Promise<{ default: PageModule }>): Promise<PageModule> =>
  module.then((m) => m.default);

// Record<RoutePath, …>이므로 ROUTE_PATHS에 경로를 더하고 여기를 빠뜨리면 타입 오류가 난다
const LOADERS: Readonly<Record<RoutePath, PageLoader>> = {
  '/': () => page(import('./pages/home')),
  '/playground': () => page(import('./pages/playground')),
  '/start': withSection('/start', () => page(import('./pages/start'))),
  '/start/agents': withSection('/start/agents', () => page(import('./pages/agents'))),
  '/formats': withSection('/formats', () => page(import('./pages/data-formats'))),
  '/formats/ddl': withSection('/formats/ddl', () => page(import('./pages/db-ddl'))),
  '/formats/mermaid': withSection('/formats/mermaid', () => page(import('./pages/mermaid'))),
  '/integrations': withSection('/integrations', () => page(import('./pages/react'))),
  '/integrations/markdown': withSection('/integrations/markdown', () =>
    page(import('./pages/markdown')),
  ),
  '/integrations/cli': withSection('/integrations/cli', () => page(import('./pages/cli'))),
  '/integrations/vscode': withSection('/integrations/vscode', () => page(import('./pages/vscode'))),
  '/integrations/ai': withSection('/integrations/ai', () => page(import('./pages/ai-command'))),
  // 벤치마크 생성기(@erd-js/bench-data)는 이 페이지 청크에만 들어간다(SPEC-SITE-002 REQ-PERF-016)
  '/performance': () => page(import('./pages/performance')),
  '/docs': withSection('/docs', () => page(import('./pages/engine-api'))),
  '/docs/engine/viewport': withSection('/docs/engine/viewport', () =>
    page(import('./pages/fit-view')),
  ),
  '/docs/ui': withSection('/docs/ui', () => page(import('./pages/built-in-ui'))),
  '/docs/ui/layout': withSection('/docs/ui/layout', () => page(import('./pages/ui-options'))),
  '/docs/editing': withSection('/docs/editing', () => page(import('./pages/editing-guide'))),
  '/docs/shortcuts': withSection('/docs/shortcuts', () => page(import('./pages/shortcuts'))),
  '/docs/plugins': withSection('/docs/plugins', () => page(import('./pages/plugins'))),
  '/docs/changelog': withSection('/docs/changelog', () => page(import('./pages/changes'))),
};

const defOf = (path: RoutePath): RouteDef => {
  const entry = SITE.find((e) => e.path === path);
  if (!entry) throw new Error(`site-map entry missing for ${path}`);
  return { path, section: entry.section, label: entry.label, load: LOADERS[path] };
};

/** 경로 순서대로 나열한 페이지 */
export const ROUTES: readonly RouteDef[] = ROUTE_PATHS.map(defOf);

export const NOT_FOUND = {
  label: { ko: '페이지를 찾을 수 없음', en: 'Page not found' },
  load: () => page(import('./pages/not-found')),
} as const satisfies Pick<RouteDef, 'label' | 'load'>;

export function routeFor(pathname: string): RouteDef | null {
  const path = matchRoute(pathname);
  return path === null ? null : defOf(path);
}
