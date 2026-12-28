// 내장 UI (REQ-SITE-006, AC-SITE-006): 엔진 하나에 내장 UI를 붙이고, 컨트롤이 바뀔 때마다 UI만 떼었다가 새 옵션으로 다시 붙인다.
// 부품 켜기·끄기, 속성 패널을 호스트 부품으로 바꾸기, 문구 언어를 보인다. 엔진(모델·화면 위치)은 그대로다.
import { UI_PART_NAMES, type UiHandle } from '@erd-js/core/ui';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createCheckGroup, createCheckbox, createRadioGroup } from '../components/controls';
import { createDemoBlock, createDemoLayout } from '../components/demo-block';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { ENGINE_DEMOS } from '../demos/engine-demos';
import { startViewport } from '../demos/sample-schema';
import { THEME_DEMOS } from '../demos/theme-demos';
import {
  ALL_PARTS_ON,
  UI_DEMOS,
  remountUi,
  selectionSummaryPart,
  setPart,
  uiOptionsFor,
  type UiDemoState,
} from '../demos/ui-demos';
import { fill, type Lang } from '../i18n/i18n';
import type { PageModule } from '../page';

const builtInUi: PageModule = {
  mount(container, { t, lang }) {
    const frame = createErdFrame({ label: t('ui.editorLabel'), size: 'panel' });
    const hint = document.createElement('p');
    hint.className = 'demo-hint';
    hint.textContent = t('demo.editorHint');
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });
    const summaryPart = selectionSummaryPart((n) => fill(t('ui.custom.summary'), { n }));

    // 문구 언어의 처음 값은 사이트 언어다
    let state: UiDemoState = { parts: ALL_PARTS_ON, customInspector: false, labels: lang };
    let ui: UiHandle | null = null;
    const update = (next: UiDemoState): void => {
      state = next;
      ui = remountUi(editor, ui, uiOptionsFor(state, summaryPart));
    };

    const partSwitches = UI_PART_NAMES.map((part) =>
      createCheckbox({
        label: part,
        code: true,
        checked: true,
        onChange: (on) => update({ ...state, parts: setPart(state.parts, part, on) }),
      }),
    );

    const blocks = [
      createDemoBlock({
        id: 'ui-parts',
        title: t('ui.parts.title'),
        description: t('ui.parts.description'),
        controls: [createCheckGroup(t('ui.parts.legend'), partSwitches)],
        snippet: snippet(UI_DEMOS.parts.snippet),
      }),
      createDemoBlock({
        id: 'ui-custom',
        title: t('ui.custom.title'),
        description: t('ui.custom.description'),
        controls: [
          createCheckbox({
            label: t('ui.custom.label'),
            checked: false,
            onChange: (on) => update({ ...state, customInspector: on }),
          }),
        ],
        snippet: snippet(UI_DEMOS.customPart.snippet),
      }),
      createDemoBlock({
        id: 'ui-labels',
        title: t('ui.labels.title'),
        description: t('ui.labels.description'),
        controls: [
          createRadioGroup<Lang>({
            legend: t('ui.labels.legend'),
            name: 'ui-labels',
            options: [
              { value: 'ko', label: t('lang.ko') },
              { value: 'en', label: t('lang.en') },
            ],
            value: lang,
            onChange: (labels) => update({ ...state, labels }),
          }),
        ],
        snippet: snippet(UI_DEMOS.labels.snippet),
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.builtInUi.title'),
        description: t('page.builtInUi.description'),
      }),
      // 속성 패널(240px)과 다이어그램이 함께 보이도록 편집기를 본문 폭 전체로 둔다
      createDemoLayout([frame.root, hint], blocks, true),
    );

    // 엔진은 내장 UI 없이 만들고(엔진 API 페이지와 같은 생성), UI는 mountUi로 따로 붙인다
    const editor = ENGINE_DEMOS.create.run(frame.host, lang);
    update(state);
    // 처음 붙인 뒤 한 번만: 내장 툴바가 알린 위쪽 보기 여백 아래에서 시작한다(SPEC-UI-005 REQ-FIT-011).
    // 부품을 켜고 끄며 다시 붙일 때는 화면을 그대로 둔다
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      frame.root.clientWidth,
    );
    if (start) editor.setViewport(start);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    return () => {
      stopTheme();
      scope.destroyAll();
      ui?.destroy();
      editor.release();
    };
  },
};

export default builtInUi;
