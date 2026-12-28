// 사이트 지도: 상위 메뉴와 묶음별 하위 목차. 불러오기 함수는 routes.ts가 붙인다(순환 import를 피한다).
import type { Lang } from './i18n/i18n';
import type { RoutePath } from './router';

/** 하위 목차를 갖는 묶음. home·playground·performance는 하위 목차가 없다 */
export type Section =
  'home' | 'playground' | 'start' | 'formats' | 'integrations' | 'performance' | 'docs';

type Text = Readonly<Record<Lang, string>>;

export interface SiteEntry {
  readonly path: RoutePath;
  readonly section: Section;
  /** 하위 목차·문서 제목 */
  readonly label: Text;
}

/** 상위 메뉴(로고가 홈). 순서가 메뉴 순서다 */
export const TOP_NAV: readonly {
  readonly path: RoutePath;
  readonly section: Section;
  readonly label: Text;
}[] = [
  { path: '/playground', section: 'playground', label: { ko: '플레이그라운드', en: 'Playground' } },
  { path: '/start', section: 'start', label: { ko: '시작하기', en: 'Get started' } },
  { path: '/formats', section: 'formats', label: { ko: '데이터 변환', en: 'Formats' } },
  {
    path: '/integrations',
    section: 'integrations',
    label: { ko: '연동 도구', en: 'Integrations' },
  },
  { path: '/performance', section: 'performance', label: { ko: '성능', en: 'Performance' } },
  { path: '/docs', section: 'docs', label: { ko: '문서', en: 'Docs' } },
];

export const SITE: readonly SiteEntry[] = [
  { path: '/', section: 'home', label: { ko: '홈', en: 'Home' } },
  { path: '/playground', section: 'playground', label: { ko: '플레이그라운드', en: 'Playground' } },
  { path: '/start', section: 'start', label: { ko: '최소 구현', en: 'Minimal setup' } },
  {
    path: '/start/agents',
    section: 'start',
    label: { ko: 'AI 에이전트 안내', en: 'For AI agents' },
  },
  { path: '/formats', section: 'formats', label: { ko: '스키마 형식', en: 'Schema formats' } },
  {
    path: '/formats/ddl',
    section: 'formats',
    label: { ko: 'DB 타입과 DDL', en: 'DB types and DDL' },
  },
  { path: '/formats/mermaid', section: 'formats', label: { ko: 'Mermaid', en: 'Mermaid' } },
  {
    path: '/integrations',
    section: 'integrations',
    label: { ko: 'React·Next.js', en: 'React and Next.js' },
  },
  {
    path: '/integrations/markdown',
    section: 'integrations',
    label: { ko: 'Markdown', en: 'Markdown' },
  },
  { path: '/integrations/cli', section: 'integrations', label: { ko: 'CLI', en: 'CLI' } },
  {
    path: '/integrations/vscode',
    section: 'integrations',
    label: { ko: 'VS Code', en: 'VS Code' },
  },
  {
    path: '/integrations/ai',
    section: 'integrations',
    label: { ko: 'AI 명령창', en: 'AI command window' },
  },
  { path: '/performance', section: 'performance', label: { ko: '성능', en: 'Performance' } },
  { path: '/docs', section: 'docs', label: { ko: '엔진 API', en: 'Engine API' } },
  { path: '/docs/engine/viewport', section: 'docs', label: { ko: '화면 맞춤', en: 'Viewport' } },
  { path: '/docs/ui', section: 'docs', label: { ko: '내장 UI', en: 'Built-in UI' } },
  { path: '/docs/ui/layout', section: 'docs', label: { ko: 'UI 배치', en: 'UI layout' } },
  { path: '/docs/editing', section: 'docs', label: { ko: '편집 가이드', en: 'Editing guide' } },
  { path: '/docs/shortcuts', section: 'docs', label: { ko: '단축키', en: 'Shortcuts' } },
  { path: '/docs/plugins', section: 'docs', label: { ko: '플러그인', en: 'Plugins' } },
  { path: '/docs/changelog', section: 'docs', label: { ko: '변경 이력', en: 'Changelog' } },
];

/** 묶음 이름(하위 목차 머리) */
export const SECTION_LABEL: Readonly<Record<Section, Text>> = {
  home: { ko: '홈', en: 'Home' },
  playground: { ko: '플레이그라운드', en: 'Playground' },
  start: { ko: '시작하기', en: 'Get started' },
  formats: { ko: '데이터 변환', en: 'Formats' },
  integrations: { ko: '연동 도구', en: 'Integrations' },
  performance: { ko: '성능', en: 'Performance' },
  docs: { ko: '문서', en: 'Docs' },
};

export const entryFor = (path: string): SiteEntry | undefined => SITE.find((e) => e.path === path);
