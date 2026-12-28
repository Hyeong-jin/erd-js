// 게시 예정 표시 (SPEC-SITE-003 REQ-DOC-016, AC-DOC-016 (1)(2)(3)(5)). 표시의 근거는 게시 상태 표 한 곳뿐이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInstallCommand } from '../src/components/install-command';
import { createViewerScope } from '../src/components/code-viewer';
import { INSTALL_COMMANDS } from '../src/content/install-commands';
import {
  PUBLISH_STATE,
  isPublished,
  setPublishStateForTests,
  type PackageId,
} from '../src/content/publish-state';
import { LANGS, translate, type Lang } from '../src/i18n/i18n';
import type { PageContext, PageModule } from '../src/page';
import start from '../src/pages/start';
import { ROUTES, routeFor } from '../src/routes';
import { resetLoader, useImmediateLoader, useStoppedLoader } from './viewer-loaders';

const t = (lang: Lang) => (key: Parameters<typeof translate>[1]) => translate(lang, key);
const ctx = (lang: Lang): PageContext => ({ lang, t: t(lang), navigate: () => undefined });

afterEach(() => {
  setPublishStateForTests(null);
  resetLoader();
  document.body.replaceChildren();
});

describe('publish-state table', () => {
  it('lists the six packages and the three VS Code extensions, all unpublished', () => {
    expect(Object.keys(PUBLISH_STATE).sort()).toEqual(
      [
        '@erd-js/cli',
        '@erd-js/core',
        '@erd-js/ddl',
        '@erd-js/markdown',
        '@erd-js/mermaid',
        '@erd-js/react',
        'erd-js.erd-js-markdown',
        'erd-js.erd-js-pack',
        'erd-js.erd-js-vscode',
      ].sort(),
    );
    expect(Object.values(PUBLISH_STATE).every((published) => published === false)).toBe(true);
  });

  it('has one install command per entry', () => {
    expect(Object.keys(INSTALL_COMMANDS).sort()).toEqual(Object.keys(PUBLISH_STATE).sort());
    for (const command of Object.values(INSTALL_COMMANDS)) expect(command.trim()).not.toBe('');
  });

  it('a test override changes only the entries it names, and null restores the table', () => {
    setPublishStateForTests({ '@erd-js/cli': true });
    expect(isPublished('@erd-js/cli')).toBe(true);
    expect(isPublished('@erd-js/core')).toBe(false);
    setPublishStateForTests(null);
    expect(isPublished('@erd-js/cli')).toBe(false);
  });
});

describe('createInstallCommand (AC-DOC-016 (1)(2))', () => {
  for (const lang of LANGS) {
    it(`${lang}: an unpublished package gets one badge in the caption bar, read with the snippet name`, async () => {
      useStoppedLoader();
      const figure = createInstallCommand({ packageId: '@erd-js/core', t: t(lang) });
      document.body.append(figure);
      expect(figure.dataset.installPackage).toBe('@erd-js/core');
      const badges = figure.querySelectorAll('.publish-badge');
      expect(badges).toHaveLength(1);
      const badge = badges[0] as HTMLElement;
      expect(badge.parentElement?.classList.contains('snippet-bar')).toBe(true);
      expect(badge.textContent).toBe(translate(lang, 'publish.notYet'));
      expect(badge.id).not.toBe('');
      // 대체 요소(pre)가 표시 글을 함께 읽는다
      expect(figure.querySelector('pre')?.getAttribute('aria-describedby')).toBe(badge.id);
      expect(figure.querySelector('code')?.textContent).toBe(INSTALL_COMMANDS['@erd-js/core']);
    });
  }

  it('the badge texts are the agreed words', () => {
    expect(translate('ko', 'publish.notYet')).toBe('게시 예정');
    expect(translate('en', 'publish.notYet')).toBe('Not yet published');
  });

  it('after CodeMirror loads, the editor content is described by the badge too', async () => {
    useImmediateLoader();
    const scope = createViewerScope();
    const figure = createInstallCommand({ packageId: '@erd-js/mermaid', t: t('en'), scope });
    document.body.append(figure);
    // 진짜 CM6 불러오기는 부하에 따라 늦다: 정해진 차례 수 대신 내용 요소가 나타날 때까지 기다린다
    await vi.waitFor(() => expect(figure.querySelector('.cm-content')).not.toBe(null), {
      timeout: 15000,
      interval: 20,
    });
    const badge = figure.querySelector('.publish-badge') as HTMLElement;
    const content = figure.querySelector('.cm-content') as HTMLElement;
    expect(content.getAttribute('aria-describedby')).toBe(badge.id);
    scope.destroyAll();
  }, 30000);

  it('two badges on one page have different ids', () => {
    useStoppedLoader();
    const a = createInstallCommand({ packageId: '@erd-js/core', t: t('en') });
    const b = createInstallCommand({ packageId: '@erd-js/ddl', t: t('en') });
    expect(a.querySelector('.publish-badge')?.id).not.toBe(b.querySelector('.publish-badge')?.id);
  });

  it('a published package gets no badge and no description', () => {
    useStoppedLoader();
    setPublishStateForTests({ '@erd-js/core': true });
    const figure = createInstallCommand({ packageId: '@erd-js/core', t: t('ko') });
    expect(figure.querySelector('.publish-badge')).toBe(null);
    expect(figure.querySelector('pre')?.hasAttribute('aria-describedby')).toBe(false);
  });
});

const mount = (page: PageModule, lang: Lang): { main: HTMLElement; cleanup: () => void } => {
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: page.mount(main, ctx(lang)) };
};

/** 페이지의 설치 명령마다 표시가 게시 상태 표 값과 맞는지 */
const badgesMatchTable = (main: HTMLElement): void => {
  const commands = [...main.querySelectorAll<HTMLElement>('[data-install-package]')];
  expect(commands.length).toBeGreaterThan(0);
  for (const command of commands) {
    const id = command.dataset.installPackage as PackageId;
    expect(command.querySelector('.publish-badge') !== null, id).toBe(!isPublished(id));
  }
};

describe('pages follow the table (AC-DOC-016 (3)(5))', () => {
  it('the /start install command shows the badge, because every entry starts unpublished', () => {
    useStoppedLoader();
    for (const lang of LANGS) {
      const { main, cleanup } = mount(start, lang);
      const install = main.querySelector('[data-install-package="@erd-js/core"]') as HTMLElement;
      expect(install.querySelector('code')?.textContent).toBe('pnpm add @erd-js/core');
      expect(install.querySelector('.publish-badge')?.textContent).toBe(
        translate(lang, 'publish.notYet'),
      );
      badgesMatchTable(main);
      cleanup();
      main.remove();
    }
  });

  // M3: CLI·Mermaid·VS Code 쪽 설치 명령도 같은 표를 따른다. @erd-js/cli 한 칸만 true이면 CLI 명령에만 표시가 없다(AC-DOC-016 (3))
  it('with only @erd-js/cli published, only the CLI install command loses its badge (start, CLI, Mermaid, VS Code)', async () => {
    useStoppedLoader();
    setPublishStateForTests({ '@erd-js/cli': true });
    const seen = new Set<string>();
    for (const path of [
      '/start',
      '/integrations/cli',
      '/formats/mermaid',
      '/integrations/vscode',
    ]) {
      const page = await (routeFor(path) as NonNullable<ReturnType<typeof routeFor>>).load();
      const { main, cleanup } = mount(page, 'en');
      for (const command of main.querySelectorAll<HTMLElement>('[data-install-package]')) {
        const id = command.dataset.installPackage as string;
        seen.add(id);
        expect(command.querySelector('.publish-badge') === null, `${path} ${id}`).toBe(
          id === '@erd-js/cli',
        );
      }
      badgesMatchTable(main);
      cleanup();
      main.remove();
    }
    expect([...seen].sort()).toEqual(
      [
        '@erd-js/cli',
        '@erd-js/core',
        '@erd-js/mermaid',
        'erd-js.erd-js-markdown',
        'erd-js.erd-js-pack',
        'erd-js.erd-js-vscode',
      ].sort(),
    );
  });

  // AC-DOC-016 (5): 모든 경로를 붙여 설치 명령마다 표시 유무가 실제 표 값과 맞는다(실제 표는 아홉 칸 모두 false)
  it('on every page, each install command has a badge exactly when the table says unpublished', async () => {
    useStoppedLoader();
    // 성능 페이지는 코드 조각이 없다(SPEC-SITE-002 D10, pages-smoke.test.ts가 0개를 잰다) — GPU 측정 준비를 피하려 뺀다
    for (const route of ROUTES.filter((r) => r.path !== '/performance')) {
      const page = await route.load();
      const { main, cleanup } = mount(page, 'ko');
      for (const command of main.querySelectorAll<HTMLElement>('[data-install-package]')) {
        const id = command.dataset.installPackage as PackageId;
        expect(command.querySelector('.publish-badge') !== null, `${route.path} ${id}`).toBe(
          !isPublished(id),
        );
      }
      cleanup();
      main.remove();
    }
  });

  it('changing one entry changes only the badges of that package', () => {
    useStoppedLoader();
    setPublishStateForTests({ '@erd-js/cli': true });
    const { main, cleanup } = mount(start, 'en');
    expect(main.querySelector('[data-install-package="@erd-js/core"] .publish-badge')).not.toBe(
      null,
    );
    badgesMatchTable(main);
    cleanup();
    main.remove();
    setPublishStateForTests({ '@erd-js/core': true });
    const again = mount(start, 'en');
    expect(again.main.querySelector('[data-install-package="@erd-js/core"] .publish-badge')).toBe(
      null,
    );
    badgesMatchTable(again.main);
    again.cleanup();
  });
});
