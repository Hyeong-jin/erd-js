// Markdown (REQ-SITE-010, AC-SITE-010): 원문 칸과 미리 보기를 나란히 둔다. 미리 보기는 markdown-it + erd 어댑터로 HTML을 만들고
// renderErdBlocks가 erd 블록을 다이어그램으로 바꾼다. 원문을 고치면 입력을 멈춘 뒤 이전 손잡이를 해제하고 다시 그린다.
// 엔진은 블록 수와 상관없이 maxEngines(2)개까지만 붙는다.
import { createCodeSnippet } from '../components/code-snippet';
import { createCodeViewer, createViewerScope } from '../components/code-viewer';
import { createDebouncer } from '../components/debounce';
import { createDemoBlock, createStatusLine } from '../components/demo-block';
import { createPageHead } from '../components/page-head';
import type { ThemeName } from '../demos/engine-demos';
import { MARKDOWN_DEMOS, sampleMarkdown } from '../demos/markdown-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';
import type { BlockChangeHandler, ErdBlocks } from '@erd-js/markdown';

/** 입력을 멈춘 뒤 다시 그리기까지 기다리는 시간(다시 그릴 때마다 WebGL 컨텍스트를 새로 만든다) */
const RENDER_DELAY_MS = 400;

const markdown: PageModule = {
  mount(container, { t }) {
    const md = MARKDOWN_DEMOS.parser.run();
    const debouncer = createDebouncer(RENDER_DELAY_MS);
    const status = createStatusLine();
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    const sourcePane = document.createElement('div');
    sourcePane.className = 'md-pane';
    const sourceLabel = document.createElement('label');
    sourceLabel.id = 'md-source-label';
    sourceLabel.className = 'md-pane-label';
    sourceLabel.htmlFor = 'md-source';
    sourceLabel.textContent = t('markdown.sourceLabel');
    // 고칠 수 있는 Markdown 편집기(SPEC-SITE-003 REQ-DOC-002). 사용자가 고치면 입력을 멈춘 뒤 다시 그린다
    const source = scope.track(
      createCodeViewer({
        doc: sampleMarkdown(t),
        language: 'markdown',
        readOnly: false,
        wrap: false,
        rows: 24,
        id: 'md-source',
        labelledBy: sourceLabel.id,
        onChange: (text) => debouncer.schedule(() => render(text)),
      }),
    );
    sourcePane.append(sourceLabel, source.root);

    const previewPane = document.createElement('section');
    previewPane.className = 'md-pane';
    previewPane.setAttribute('aria-labelledby', 'md-preview-label');
    const previewLabel = document.createElement('h2');
    previewLabel.id = 'md-preview-label';
    previewLabel.className = 'md-pane-label';
    previewLabel.textContent = t('markdown.previewLabel');
    const preview = document.createElement('div');
    preview.className = 'md-preview';
    previewPane.append(previewLabel, preview);

    const hint = document.createElement('p');
    hint.className = 'demo-hint';
    hint.textContent = t('markdown.hint');
    const workbench = document.createElement('div');
    workbench.className = 'md-workbench';
    workbench.append(sourcePane, previewPane);
    const stage = document.createElement('section');
    stage.className = 'md-stage';
    stage.setAttribute('aria-label', t('page.markdown.title'));
    stage.append(hint, workbench, status);

    const blocks = document.createElement('div');
    blocks.className = 'md-blocks';
    blocks.append(
      createDemoBlock({
        id: 'markdown-parser',
        title: t('markdown.parser.title'),
        description: t('markdown.parser.description'),
        snippet: snippet(MARKDOWN_DEMOS.parser.snippet),
      }),
      createDemoBlock({
        id: 'markdown-render',
        title: t('markdown.render.title'),
        description: t('markdown.render.description'),
        snippet: snippet(MARKDOWN_DEMOS.render.snippet),
      }),
    );

    // 클릭 활성화 데모(SPEC-MDVIEW-001 REQ-MDV-024): 같은 원문을 읽기 전용 클릭 방식으로 그린다
    const clickPreview = document.createElement('div');
    clickPreview.className = 'md-preview md-click-preview';
    const clickLabels = {
      image: t('markdown.click.label.image'),
      expand: t('markdown.click.label.expand'),
      close: t('markdown.click.label.close'),
      dialog: t('markdown.click.label.dialog'),
    };
    blocks.append(
      createDemoBlock({
        id: 'markdown-click',
        title: t('markdown.click.title'),
        description: t('markdown.click.description'),
        body: [clickPreview],
        snippet: snippet(MARKDOWN_DEMOS.clickView.snippet),
      }),
    );

    container.append(
      createPageHead({
        title: t('page.markdown.title'),
        description: t('page.markdown.description'),
      }),
      stage,
      blocks,
    );

    let handle: ErdBlocks | null = null;
    let clickHandle: ErdBlocks | null = null;
    const onChange: BlockChangeHandler = (_block, _text, { line }) => {
      status.textContent = fill(t('markdown.status.edited'), { line: line ?? '?' });
    };
    /** 블록 엔진의 테마: 페이지 색 계획(밝음·어두움)을 따른다(SPEC-SITE-003 F-06) */
    let theme: ThemeName = 'light';
    const render = (text: string): void => {
      handle = MARKDOWN_DEMOS.render.run(md, preview, text, handle, onChange, theme);
      status.textContent = fill(t('markdown.status.rendered'), { count: handle.blocks.length });
      clickHandle = MARKDOWN_DEMOS.clickView.run(
        md,
        clickPreview,
        text,
        clickHandle,
        clickLabels,
        theme,
      );
    };
    // 색 계획을 따른다. 블록 엔진은 renderErdBlocks가 만들고 테마는 엔진 옵션이므로, 바뀌면 지금 원문으로 다시 그린다.
    // 첫 적용(마운트 때)은 테마 값만 정하고 아래 첫 그리기가 그 값을 쓴다
    let rendered = false;
    const stopTheme = THEME_DEMOS.follow.run({
      setTheme: (next) => {
        theme = next;
        if (rendered) render(source.getText());
      },
    });
    // 미리 보기가 문서에 붙은 뒤 그린다: renderErdBlocks가 원문 높이와 화면 위치를 잰다
    render(source.getText());
    rendered = true;

    return () => {
      // 정리 뒤에 예약된 다시 그리기가 오지 않게 먼저 버린다
      debouncer.cancel();
      stopTheme();
      scope.destroyAll();
      handle?.release();
      handle = null;
      clickHandle?.release();
      clickHandle = null;
    };
  },
};

export default markdown;
