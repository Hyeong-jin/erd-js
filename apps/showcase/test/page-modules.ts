// 페이지 모듈을 이름(재설계 전 경로)으로 불러온다. 하위 목차 틀(withSection) 없이 모듈만 재는 시험이 쓴다.
// 틀과 새 주소는 section-page.test.ts·router.test.ts가 잰다.
import type { PageModule } from '../src/page';

const MODULES: Readonly<Record<string, () => Promise<{ default: PageModule }>>> = {
  '/': () => import('../src/pages/home'),
  '/engine-api': () => import('../src/pages/engine-api'),
  '/built-in-ui': () => import('../src/pages/built-in-ui'),
  '/data-formats': () => import('../src/pages/data-formats'),
  '/db-ddl': () => import('../src/pages/db-ddl'),
  '/react': () => import('../src/pages/react'),
  '/markdown': () => import('../src/pages/markdown'),
  '/performance': () => import('../src/pages/performance'),
  '/fit-view': () => import('../src/pages/fit-view'),
  '/ui-options': () => import('../src/pages/ui-options'),
  '/mermaid': () => import('../src/pages/mermaid'),
  '/cli': () => import('../src/pages/cli'),
  '/vscode': () => import('../src/pages/vscode'),
  '/ai-command': () => import('../src/pages/ai-command'),
  '/plugins': () => import('../src/pages/plugins'),
  '/changes': () => import('../src/pages/changes'),
};

export async function loadPageModule(name: string): Promise<PageModule> {
  const load = MODULES[name];
  if (!load) throw new Error(`no page module ${name}`);
  return (await load()).default;
}
