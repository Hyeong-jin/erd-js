// AI 명령창: 말로 그리고 고치기, 브라우저 쪽과 서버 쪽 코드.
// 이 페이지의 AI는 정해진 답만 하는 가짜다(src/demos/ai-command-demos.ts).
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createButton } from '../components/controls';
import { createDemoLayout } from '../components/demo-block';
import { createDocSection, createRelated, docControls } from '../components/doc-section';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { AI_COMMAND_DEMOS, SERVER_SAMPLE } from '../demos/ai-command-demos';
import { ENGINE_DEMOS } from '../demos/engine-demos';
import { startViewport } from '../demos/sample-schema';
import { THEME_DEMOS } from '../demos/theme-demos';
import { UI_OPTIONS_DEMOS } from '../demos/ui-options-demos';
import { uiLabelsFor } from '../demos/ui-labels-en';
import type { PageModule } from '../page';

const PATH = '/ai-command';
const REQUESTS = ['aiCommand.try.coupon', 'aiCommand.try.phone', 'aiCommand.try.shipping'] as const;

const aiCommand: PageModule = {
  mount(container, { t, lang }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });
    const frame = createErdFrame({ label: t('aiCommand.editorLabel'), size: 'panel' });

    const requests = REQUESTS.map((key) =>
      createButton(t(key), () => AI_COMMAND_DEMOS.ask.run(ai, t(key))),
    );
    const sections = [
      createDocSection({
        id: id('try'),
        title: t('aiCommand.try.title'),
        body: [t('aiCommand.try.text'), docControls(requests), t('aiCommand.try.demo')],
      }),
      createDocSection({
        id: id('browser'),
        title: t('aiCommand.browser.title'),
        body: [
          t('aiCommand.browser.text'),
          t('aiCommand.browser.install'),
          snippet(AI_COMMAND_DEMOS.mount.snippet),
          snippet(THEME_DEMOS.follow.snippet),
          snippet(AI_COMMAND_DEMOS.release.snippet),
        ],
      }),
      createDocSection({
        id: id('server'),
        title: t('aiCommand.server.title'),
        body: [t('aiCommand.server.text'), t('aiCommand.server.limits'), snippet(SERVER_SAMPLE)],
      }),
      createDocSection({
        id: id('privacy'),
        title: t('aiCommand.privacy.title'),
        body: [t('aiCommand.privacy.text'), t('aiCommand.privacy.history')],
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.aiCommand.title'),
        description: t('page.aiCommand.description'),
      }),
      createDemoLayout([frame.root], sections, true),
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    const editor = ENGINE_DEMOS.create.run(frame.host, lang);
    const ui = UI_OPTIONS_DEMOS.mount.run(editor, null, {
      toolbar: null,
      hideWhenEmpty: true,
      labels: uiLabelsFor(lang),
    });
    // 처음에는 내장 툴바 아래에서 시작한다(SPEC-UI-005)
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      frame.root.clientWidth,
    );
    if (start) editor.setViewport(start);
    const ai = AI_COMMAND_DEMOS.mount.run(editor, frame.host, lang);
    const stopTheme = THEME_DEMOS.follow.run(editor);
    return () => {
      stopTheme();
      scope.destroyAll();
      ui.destroy();
      AI_COMMAND_DEMOS.release.run(ai, editor);
    };
  },
};

export default aiCommand;
