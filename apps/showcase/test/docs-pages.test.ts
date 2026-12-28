// 새 기능 페이지 (SPEC-SITE-003 REQ-DOC-012·013·014·017, AC-DOC-013·014·017). happy-dom, 진짜 엔진(WebGL2 없음 →
// 그리기 없이 명령·직렬화·내장 UI만 돎). 페이지마다 같은 꼴을 재고, 데모가 있는 페이지는 컨트롤 하나씩 눌러 본다.
// M3는 DOC_PAGES에 경로를 더하면 같은 시험을 받는다(AC-DOC-013 표는 아래 REQUIRED_TEXT에 한 줄씩 더함).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UI_LABELS, type UiLabels } from '@erd-js/core/ui';
import { DOC_PAGES, sectionId, type FeaturePath } from '../src/content/doc-pages';
import { setUiLabelsForTests, uiLabel } from '../src/content/ui-label';
import { changesSample } from '../src/content/changes-samples';
import { CLI_INPUT, CLI_JSON_OUTPUT, CLI_OUTPUT } from '../src/content/cli-sample';
import { INSTALL_COMMANDS } from '../src/content/install-commands';
import { mermaidFenceSample } from '../src/content/mermaid-samples';
import { vscodePreviewSample } from '../src/content/vscode-samples';
import { mermaidAdapter } from '@erd-js/mermaid';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { UI_LABELS_EN } from '../src/demos/ui-labels-en';
import { AI_COMMAND_DEMOS } from '../src/demos/ai-command-demos';
import { FIT_VIEW_DEMOS } from '../src/demos/fit-view-demos';
import { UI_OPTIONS_DEMOS } from '../src/demos/ui-options-demos';
import { LANGS, fill, translate, type Lang, type MessageKey } from '../src/i18n/i18n';
// 문구 파일 전체를 훑는다. 사이트는 언어별로 늦게 불러오지만(design.md §9 개정 L1) 시험은 파일을 그대로 읽는다
import en from '../src/i18n/en.json';
import ko from '../src/i18n/ko.json';

const MESSAGES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = { en, ko };
import type { PageContext, PageModule } from '../src/page';
import { resetLoader, settle, useImmediateLoader, useStoppedLoader } from './viewer-loaders';
import { FEATURE_PATHS } from './expected-routes';
import { loadPageModule } from './page-modules';

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const loadPage = (path: FeaturePath): Promise<PageModule> => loadPageModule(path);

const mount = async (
  path: FeaturePath,
  lang: Lang,
): Promise<{ main: HTMLElement; cleanup: () => void }> => {
  const page = await loadPage(path);
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: page.mount(main, ctx(lang)) };
};

const button = (main: HTMLElement, text: string): HTMLButtonElement => {
  const found = [...main.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};

afterEach(() => {
  setUiLabelsForTests(null);
  resetLoader();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
});

/** AC-DOC-013 표: 페이지 본문(ko·en 모두)이나 조각에 있어야 할 글 */
const REQUIRED_TEXT: Readonly<Record<FeaturePath, (lang: Lang) => readonly string[]>> = {
  '/fit-view': () => ['getContentBounds', 'setViewInsets', 'getViewInsets', 'fitAll'],
  '/ui-options': () => [
    'toolbarContainer',
    'inspectorWhenEmpty',
    'data-erd-ui-hide',
    'styleNonce',
    '--erd-ui-',
  ],
  '/mermaid': () => ['mermaidAdapter', 'read', 'parse', 'serialize', 'erDiagram'],
  '/cli': () => ['erd check', '--json', 'erd syntax', 'syntax reference: npx @erd-js/cli syntax'],
  '/vscode': () => ['erd-js.erd-js-vscode', 'erd-js.erd-js-markdown', 'erd-js.erd-js-pack'],
  // SPEC-PLUGIN-002 M6: 코드 등록, 도메인 플러그인, 안전 모드 주소, 폴더 싣기 도우미
  '/plugins': () => [
    'createPluginRuntime',
    '@erd-js/plugin-domain',
    'safeMode',
    '?safe=1',
    'createBlobFolderHost',
    'erd-plugin.json',
  ],
  // AI 명령창 3단계: 브라우저 쪽과 서버 쪽 진입점, 키를 두는 곳, 한도
  '/ai-command': () => ['mountAi', 'createAiHandler', 'OPENAI_API_KEY', 'createRateLimit', 'Cmd+K'],
  // SPEC-VIEW-001 M6: 보기 카드 설명, 포커스 표시 절, 맞춤 단축키, 관련 SPEC
  '/changes': (lang) =>
    lang === 'ko'
      ? [
          '휠',
          'Cmd',
          'Ctrl',
          '그림자',
          '둥근 모서리',
          '미니맵',
          '바탕색',
          '테이블 색',
          '보기 카드',
          '포커스 표시',
          'Shift+1',
          'SPEC-VIEW-001',
        ]
      : [
          'wheel',
          'Cmd',
          'Ctrl',
          'shadow',
          'rounded corners',
          'minimap',
          'background',
          'table color',
          'view card',
          'focus indicator',
          'Shift+1',
          'SPEC-VIEW-001',
        ],
};

describe('feature page registry', () => {
  it('lists the feature page modules in order', () => {
    expect(Object.keys(DOC_PAGES)).toEqual([...FEATURE_PATHS]);
  });

  it('section ids are <page>-<section>', () => {
    expect(sectionId('/ui-options', 'hide')).toBe('ui-options-hide');
  });
});

describe('new feature pages (AC-DOC-013)', () => {
  for (const path of FEATURE_PATHS) {
    it(`${path}: head, the listed sections in the same order in both languages, a snippet, text in every section`, async () => {
      useStoppedLoader();
      const orders: string[][] = [];
      for (const lang of LANGS) {
        const { main, cleanup } = await mount(path, lang);
        const t = ctx(lang).t;
        // (가) 제목
        expect(main.querySelector('h1')?.textContent).toBe(
          t(`page.${DOC_PAGES[path].key}.title` as MessageKey),
        );
        // (나) 절 id 목록
        const ids = [...main.querySelectorAll('section[aria-labelledby]')].map((s) =>
          s.getAttribute('aria-labelledby'),
        );
        expect(ids, `${lang} ${path}`).toEqual(
          DOC_PAGES[path].sections.map((s) => sectionId(path, s)),
        );
        orders.push(ids as string[]);
        // (다) 조각 하나 이상
        expect(main.querySelectorAll('.snippet').length).toBeGreaterThanOrEqual(1);
        // (라) 절마다 제목과 본문 글
        for (const section of main.querySelectorAll('section[aria-labelledby]')) {
          const id = section.getAttribute('aria-labelledby') as string;
          const heading = section.querySelector(`#${id}`);
          expect(heading?.tagName, id).toBe('H2');
          expect(heading?.textContent?.trim(), id).not.toBe('');
          const body = [...section.querySelectorAll('p, li')]
            .map((e) => e.textContent ?? '')
            .join('');
          expect(body.trim(), id).not.toBe('');
        }
        // 관련 SPEC
        const related = main.querySelector('.doc-related')?.textContent ?? '';
        for (const spec of DOC_PAGES[path].specs) expect(related).toContain(spec);
        // 표의 글
        const text = main.textContent ?? '';
        for (const required of REQUIRED_TEXT[path](lang)) {
          expect(text, `${lang} ${path} lacks "${required}"`).toContain(required);
        }
        // 자리표가 남지 않았다(코드 조각의 템플릿 글 `${width}`는 코드라 빼고 본다)
        expect(text).not.toMatch(/\{label:/);
        const prose = main.cloneNode(true) as HTMLElement;
        prose.querySelectorAll('.snippet').forEach((s) => s.remove());
        expect(prose.textContent).not.toMatch(/\{[a-z]+\}/i);
        // 저장소 링크가 없다(REQ-DOC-022, 저장소 비공개)
        for (const a of main.querySelectorAll('a[href]')) {
          expect(a.getAttribute('href')).not.toMatch(/github\.com/);
        }
        cleanup();
        main.remove();
      }
      expect(orders[0]).toEqual(orders[1]);
    });

    it(`${path}: cleanup releases every engine and code viewer (AC-DOC-013 (마))`, async () => {
      useImmediateLoader();
      const { main, cleanup } = await mount(path, 'en');
      // 진짜 CM6 불러오기는 부하에 따라 늦다: 정해진 차례 수 대신 편집기가 나타날 때까지 기다린다
      await vi.waitFor(
        () => expect(main.querySelectorAll('.cm-editor').length).toBeGreaterThanOrEqual(1),
        { timeout: 15000, interval: 20 },
      );
      cleanup();
      await settle();
      expect(document.querySelectorAll('.cm-editor')).toHaveLength(0);
      for (const canvas of main.querySelectorAll('.erd-canvas')) {
        expect(canvas.childElementCount).toBe(0);
      }
    }, 30000);
  }

  it('/changes: the .erd snippet turns shadows off and fills a group, and reads without errors', () => {
    for (const lang of LANGS) {
      const sample = changesSample(lang);
      expect(sample).toContain('shadow=off');
      expect(sample).toContain('fill:');
      const { schema, errors } = loadSchema(sample, erdAdapter);
      expect(errors).toEqual([]);
      expect(schema.view?.tableShadow).toBe(false);
      expect(schema.groups?.[0]?.fill).toBe('#FFF3B0');
    }
  });
});

/** 페이지 문구 키 앞머리(DOC_PAGES[path].key)로 그 페이지가 쓰는 자리표 키를 모은다 */
const labelKeysOf = (path: FeaturePath, lang: Lang): Set<keyof UiLabels> => {
  const prefix = `${DOC_PAGES[path].key}.`;
  const keys = new Set<keyof UiLabels>();
  for (const [key, value] of Object.entries(MESSAGES[lang])) {
    if (!key.startsWith(prefix)) continue;
    for (const [, name] of value.matchAll(/\{label:(\w+)\}/g)) keys.add(name as keyof UiLabels);
  }
  return keys;
};

describe('built-in UI control names come from the label tables (AC-DOC-017)', () => {
  it('(1) the placeholders name real UI_LABELS keys, the same set in both languages', () => {
    let total = 0;
    for (const path of FEATURE_PATHS) {
      const en = labelKeysOf(path, 'en');
      expect([...labelKeysOf(path, 'ko')].sort(), path).toEqual([...en].sort());
      for (const key of en) expect(key in UI_LABELS, `${path}: ${key}`).toBe(true);
      total += en.size;
    }
    expect(total).toBeGreaterThan(0);
  });

  it('uiLabel reads UI_LABELS for Korean and UI_LABELS_EN for English', () => {
    expect(uiLabel('ko', 'addTable')).toBe(UI_LABELS.addTable);
    expect(uiLabel('en', 'addTable')).toBe(UI_LABELS_EN.addTable);
  });

  for (const path of FEATURE_PATHS) {
    const keys = labelKeysOf(path, 'en');
    if (keys.size === 0) continue;
    it(`(1)(2) ${path}: the page shows the label-table values, and follows a changed table`, async () => {
      useStoppedLoader();
      for (const lang of LANGS) {
        const { main, cleanup } = await mount(path, lang);
        const text = main.textContent ?? '';
        for (const key of keys) expect(text, `${lang} ${key}`).toContain(uiLabel(lang, key));
        cleanup();
        main.remove();
      }
      // (2) 영어 표의 한 키를 바꾼 대역: 페이지 글이 그 값을 따른다
      const key = [...keys][0] as keyof UiLabels;
      setUiLabelsForTests({ en: { ...UI_LABELS_EN, [key]: 'Zzq stand-in label' } });
      const { main, cleanup } = await mount(path, 'en');
      expect(main.textContent).toContain('Zzq stand-in label');
      cleanup();
    });
  }

  it('(4) new page files hold no Korean text and no English phrase literals', () => {
    const findings: string[] = [];
    for (const path of FEATURE_PATHS) {
      const file = `src/pages${path}.ts`;
      const source = ts.createSourceFile(
        file,
        // happy-dom 환경의 URL은 file: 주소를 풀지 못하므로 작업 폴더(apps/showcase) 기준 경로로 읽는다
        readFileSync(join(process.cwd(), file), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      const visit = (node: ts.Node): void => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)
        ) {
          const text = node.text;
          if (/[가-힣]/.test(text) || /[A-Za-z]+(\s+[A-Za-z]+){2,}/.test(text)) {
            const { line } = source.getLineAndCharacterOfPosition(node.getStart());
            findings.push(`${file}:${line + 1}: ${JSON.stringify(text)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(findings).toEqual([]);
  });
});

/** 조각의 원래 코드(대체 요소 상태의 code 글)와 언어 */
const snippetsOf = (main: HTMLElement): { language: string; code: string }[] =>
  [...main.querySelectorAll<HTMLElement>('figure.snippet')].map((figure) => ({
    language: figure.dataset.language ?? '',
    code: figure.querySelector('code')?.textContent ?? '',
  }));

describe('package and tool pages (AC-DOC-015 (3), REQ-DOC-013)', () => {
  it('/cli: shell snippets with erd check and erd syntax, the plain output equals the sample, exit codes 0 to 3, a badge on the install command', async () => {
    useStoppedLoader();
    for (const lang of LANGS) {
      const { main, cleanup } = await mount('/cli', lang);
      const snippets = snippetsOf(main);
      const shell = snippets.filter((s) => s.language === 'shell').map((s) => s.code);
      expect(shell.some((code) => /^erd check /m.test(code))).toBe(true);
      expect(shell.some((code) => /^erd syntax$/m.test(code))).toBe(true);
      expect(snippets.filter((s) => s.language === 'plain').map((s) => s.code)).toEqual([
        CLI_OUTPUT,
      ]);
      expect(snippets.filter((s) => s.language === 'erd').map((s) => s.code)).toEqual([CLI_INPUT]);
      expect(snippets.filter((s) => s.language === 'json').map((s) => s.code)).toEqual([
        CLI_JSON_OUTPUT,
      ]);
      // 종료 코드 목록: 0·1·2·3 차례, 항목마다 설명
      const codes = [...main.querySelectorAll(`#${sectionId('/cli', 'exit-codes')} ~ ul li`)].map(
        (li) => li.textContent ?? '',
      );
      expect(codes.map((text) => text.slice(0, 1))).toEqual(['0', '1', '2', '3']);
      for (const text of codes) expect(text.length).toBeGreaterThan(5);
      // 출력 예의 종료 코드
      expect(main.textContent).toContain(fill(ctx(lang).t('cli.output.exit'), { code: 2 }));
      const install = main.querySelector('[data-install-package="@erd-js/cli"]') as HTMLElement;
      expect(install.querySelector('code')?.textContent).toBe(INSTALL_COMMANDS['@erd-js/cli']);
      expect(install.querySelector('.publish-badge')).not.toBe(null);
      cleanup();
      main.remove();
    }
  });

  it('/vscode: the three extension IDs, an install command with a badge for each, and the preview samples', async () => {
    useStoppedLoader();
    for (const lang of LANGS) {
      const { main, cleanup } = await mount('/vscode', lang);
      for (const id of ['erd-js.erd-js-vscode', 'erd-js.erd-js-markdown', 'erd-js.erd-js-pack']) {
        const install = main.querySelector(`[data-install-package="${id}"]`) as HTMLElement;
        expect(install, id).not.toBe(null);
        expect(install.querySelector('code')?.textContent).toBe(`code --install-extension ${id}`);
        expect(install.querySelector('.publish-badge')).not.toBe(null);
      }
      // 내려받기 링크의 파일은 배포 스크립트가 같은 이름으로 만든다
      const deploy = readFileSync(join(process.cwd(), 'scripts/deploy.sh'), 'utf8');
      const links = [...main.querySelectorAll<HTMLAnchorElement>('a[download]')];
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        '/downloads/erd-js-vscode.vsix',
        '/downloads/erd-js-markdown.vsix',
      ]);
      for (const a of links) expect(deploy).toContain(`:${a.download.replace('.vsix', '')}`);
      const markdown = snippetsOf(main).filter((s) => s.language === 'markdown');
      expect(markdown.some((s) => s.code.includes('```erd\n'))).toBe(true);
      expect(markdown.some((s) => s.code.includes('```mermaid\nerDiagram\n'))).toBe(true);
      cleanup();
      main.remove();
    }
  });

  it('/vscode: the preview samples are readable diagrams (the erd block reads without errors, the mermaid block converts without issues)', () => {
    for (const lang of LANGS) {
      const erd = /```erd\n([\s\S]*?)```/.exec(vscodePreviewSample(lang))?.[1] ?? '';
      expect(erd, lang).toMatch(/^erd 1\n/);
      const read = loadSchema(erd, erdAdapter);
      expect(read.errors, lang).toEqual([]);
      expect(read.findings, lang).toEqual([]);
      const mermaid = /```mermaid\n([\s\S]*?)```/.exec(mermaidFenceSample(lang))?.[1] ?? '';
      expect(mermaid, lang).toMatch(/^erDiagram\n/);
      expect(loadSchema(mermaid, mermaidAdapter).errors, lang).toEqual([]);
    }
  });

  it('/mermaid: the install command carries the badge', async () => {
    useStoppedLoader();
    const { main, cleanup } = await mount('/mermaid', 'en');
    const install = main.querySelector('[data-install-package="@erd-js/mermaid"]') as HTMLElement;
    expect(install.querySelector('code')?.textContent).toBe(INSTALL_COMMANDS['@erd-js/mermaid']);
    expect(install.querySelector('.publish-badge')).not.toBe(null);
    cleanup();
  });
});

describe('demos on the feature pages (REQ-DOC-014)', () => {
  const t = (key: MessageKey) => translate('en', key);
  const status = (main: HTMLElement) =>
    [...main.querySelectorAll('.demo-status')].map((s) => s.textContent ?? '').join(' | ');

  // M4 F-10: 편집기가 있는 쪽은 정리를 조각에 보이는 release 데모로 한다(mermaid와 같은 꼴, REQ-DOC-014)
  const RELEASE_DEMOS: readonly (readonly [FeaturePath, { run: (...args: never[]) => unknown }])[] =
    [
      ['/fit-view', FIT_VIEW_DEMOS.release],
      ['/ui-options', UI_OPTIONS_DEMOS.release],
      ['/ai-command', AI_COMMAND_DEMOS.release],
    ];
  for (const [path, demo] of RELEASE_DEMOS) {
    it(`${path}: cleanup releases the engine with the release demo its snippet shows (M4 F-10)`, async () => {
      useStoppedLoader();
      const { main, cleanup } = await mount(path, 'en');
      const release = vi.spyOn(demo as { run: () => unknown }, 'run');
      expect(snippetsOf(main).some(({ code }) => code.includes('editor.release()'))).toBe(true);
      cleanup();
      expect(release).toHaveBeenCalledOnce();
      release.mockRestore();
    });
  }

  it("/ai-command: the request buttons send a request to the page's demo AI", async () => {
    useStoppedLoader();
    localStorage.clear();
    const { main, cleanup } = await mount('/ai-command', 'en');
    button(main, t('aiCommand.try.coupon')).click();
    await vi.waitFor(() => expect(main.textContent).toContain('customer_coupon'), 5000);
    expect(main.querySelector('[data-erd-ai]')?.textContent).toContain('Undo');
    // 영어 쪽의 명령창에는 한국어가 없다
    expect(main.querySelector('[data-erd-ai]')?.textContent).not.toMatch(/[가-힣]/);
    cleanup();
    expect(main.querySelector('[data-erd-ai]')).toBeNull();
  });

  it('/fit-view: sets the top inset, fits, and reads the bounds', async () => {
    useStoppedLoader();
    const { main, cleanup } = await mount('/fit-view', 'en');
    const range = main.querySelector('#fit-view-top') as HTMLInputElement;
    range.value = '96';
    range.dispatchEvent(new Event('input'));
    expect(status(main)).toContain('top 96');
    expect((main.querySelector('.inset-band') as HTMLElement).style.height).toBe('96px');
    button(main, t('fitView.fit.button')).click();
    button(main, t('fitView.bounds.button')).click();
    expect(status(main)).toContain(t('fitView.bounds.none'));
    cleanup();
  });

  it('/ui-options: moves the toolbar out, hides parts, and resizes the inspector', async () => {
    useStoppedLoader();
    const { main, cleanup } = await mount('/ui-options', 'en');
    const frame = main.querySelector('.erd-frame') as HTMLElement;
    const outside = main.querySelector('.toolbar-outside') as HTMLElement;
    const check = (id: string) => main.querySelector(`#${id}`) as HTMLInputElement;
    expect(frame.querySelector('[data-erd-slot="toolbar"]')).not.toBe(null);
    check('ui-options-outside').click();
    expect(outside.querySelector('[data-erd-slot="toolbar"]')).not.toBe(null);
    expect(frame.querySelector('[data-erd-slot="toolbar"]')).toBe(null);
    check('ui-options-empty').click();
    // 숨김 속성은 그 요소 안의 자리에만 걸린다(내장 UI 규칙 그대로): 바깥 툴바 자리와 에디터 안 자리 모두 숨어야 한다
    const hiddenSlot = (part: string): boolean =>
      (main.querySelector(`[data-erd-slot="${part}"]`) as HTMLElement).matches(
        `[data-erd-ui-hide~="${part}"] [data-erd-slot="${part}"]`,
      );
    check('ui-options-hide-minimap').click();
    expect(hiddenSlot('minimap')).toBe(true);
    check('ui-options-hide-toolbar').click();
    expect(hiddenSlot('toolbar')).toBe(true);
    check('ui-options-hide-minimap').click();
    check('ui-options-hide-toolbar').click();
    // 다시 보이기는 속성이 없어졌는지로 잰다(happy-dom은 조상 속성이 바뀌어도 matches 결과를 다시 계산하지 않는다)
    expect(main.querySelector('[data-erd-ui-hide]')).toBe(null);
    const width = main.querySelector('#ui-options-width') as HTMLInputElement;
    width.value = '220';
    width.dispatchEvent(new Event('input'));
    expect(frame.style.getPropertyValue('--erd-ui-inspector-width')).toBe('220px');
    cleanup();
    expect(outside.childElementCount).toBe(0);
    expect(frame.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
  });
});
