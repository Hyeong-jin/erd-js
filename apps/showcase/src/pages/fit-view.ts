// 화면 맞춤 (SPEC-SITE-003 REQ-DOC-013 §3.4 /fit-view, 근거 SPEC-UI-005): 여백을 피하는 화면 맞춤, getContentBounds,
// setViewInsets·getViewInsets, 처음 한 번 다시 맞춤. 내장 UI 없는 엔진 위에 위쪽 여백 띠를 그려 가려진 칸을 보인다.
import type { ViewInsets } from '@erd-js/core';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createButton } from '../components/controls';
import { createDemoLayout, createStatusLine } from '../components/demo-block';
import { createDocSection, createRelated, docControls } from '../components/doc-section';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { FIT_VIEW_DEMOS } from '../demos/fit-view-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/fit-view';
/** 위쪽 여백 조절 범위(CSS px) */
const TOP_MAX = 200;
const TOP_STEP = 8;

const fitView: PageModule = {
  mount(container, { t, lang }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    const frame = createErdFrame({ label: t('fitView.editorLabel'), size: 'panel' });
    frame.root.classList.add('erd-frame--insets');
    // 여백 띠: 호스트의 막대가 캔버스 위쪽을 덮는다고 치고 그 자리를 칠한다(포인터를 받지 않음)
    const band = document.createElement('div');
    band.className = 'inset-band';
    band.setAttribute('aria-hidden', 'true');
    band.style.height = '0px';
    frame.root.append(band);

    const insetStatus = createStatusLine();
    const showInsets = (insets: ViewInsets): void => {
      insetStatus.textContent = fill(t('fitView.insets.status'), { ...insets });
    };
    const range = document.createElement('input');
    range.id = 'fit-view-top';
    range.type = 'range';
    range.min = '0';
    range.max = String(TOP_MAX);
    range.step = String(TOP_STEP);
    range.value = '0';
    const rangeLabel = document.createElement('label');
    rangeLabel.className = 'demo-field';
    rangeLabel.htmlFor = range.id;
    rangeLabel.textContent = t('fitView.insets.label');
    range.addEventListener('input', () => {
      const top = Number(range.value);
      band.style.height = `${top}px`;
      showInsets(FIT_VIEW_DEMOS.insets.run(editor, top));
    });

    const boundsStatus = createStatusLine();
    const readBounds = createButton(t('fitView.bounds.button'), () => {
      const bounds = FIT_VIEW_DEMOS.bounds.run(editor);
      boundsStatus.textContent = bounds
        ? fill(t('fitView.bounds.status'), {
            x: Math.round(bounds.x),
            y: Math.round(bounds.y),
            width: Math.round(bounds.width),
            height: Math.round(bounds.height),
          })
        : t('fitView.bounds.none');
    });
    const fitButton = createButton(t('fitView.fit.button'), () => editor.fitAll());

    const sections = [
      createDocSection({
        id: id('fit'),
        title: t('fitView.fit.title'),
        body: [
          t('fitView.fit.text'),
          docControls([fitButton]),
          snippet(FIT_VIEW_DEMOS.create.snippet),
          // 페이지가 부르는 색 계획 따르기도 조각으로 보인다(REQ-DOC-014, sync 감사 F1)
          snippet(THEME_DEMOS.follow.snippet),
          snippet(FIT_VIEW_DEMOS.release.snippet),
        ],
      }),
      createDocSection({
        id: id('content-bounds'),
        title: t('fitView.bounds.title'),
        body: [
          t('fitView.bounds.text'),
          docControls([readBounds]),
          boundsStatus,
          snippet(FIT_VIEW_DEMOS.bounds.snippet),
        ],
      }),
      createDocSection({
        id: id('insets'),
        title: t('fitView.insets.title'),
        body: [
          t('fitView.insets.text'),
          docControls([rangeLabel, range]),
          insetStatus,
          snippet(FIT_VIEW_DEMOS.insets.snippet),
        ],
      }),
      createDocSection({
        id: id('refit'),
        title: t('fitView.refit.title'),
        body: [t('fitView.refit.text'), t('fitView.refit.moved')],
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.fitView.title'),
        description: t('page.fitView.description'),
      }),
      createDemoLayout([frame.root], sections, false, { pinStageOnNarrow: true }),
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    const editor = FIT_VIEW_DEMOS.create.run(frame.host, lang);
    showInsets(editor.getViewInsets());
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    return () => {
      stopTheme();
      scope.destroyAll();
      FIT_VIEW_DEMOS.release.run(editor);
    };
  },
};

export default fitView;
