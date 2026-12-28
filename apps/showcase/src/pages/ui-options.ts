// 내장 UI 옵션 (SPEC-SITE-003 REQ-DOC-013 §3.4 /ui-options, 근거 SPEC-UI-002): toolbarContainer, inspectorWhenEmpty,
// data-erd-ui-hide, styleNonce, 자리 CSS 변수. 엔진은 그대로 두고 붙일 때 읽는 옵션은 UI만 다시 붙이며,
// 숨김 속성과 CSS 변수는 다시 붙이지 않고 바꾼다.
import type { UiHandle, UiPartName } from '@erd-js/core/ui';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createCheckGroup, createCheckbox } from '../components/controls';
import { createDemoLayout } from '../components/demo-block';
import { createDocSection, createRelated, docControls } from '../components/doc-section';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { STYLE_NONCE_SAMPLE } from '../content/ui-options-samples';
import { withUiLabels } from '../content/ui-label';
import { ENGINE_DEMOS } from '../demos/engine-demos';
import { startViewport } from '../demos/sample-schema';
import { THEME_DEMOS } from '../demos/theme-demos';
import { UI_OPTIONS_DEMOS } from '../demos/ui-options-demos';
import { uiLabelsFor } from '../demos/ui-labels-en';
import type { MessageKey } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/ui-options';
/** 숨김 속성 데모로 고를 수 있는 부품 */
const HIDEABLE: readonly UiPartName[] = ['toolbar', 'inspector', 'zoomButtons', 'minimap'];
/** 속성 패널 폭 조절 범위(CSS px). 기본값은 내장 UI의 300px */
const WIDTH = { min: 180, max: 360, step: 20, start: 300 } as const;

/** 체크 상자의 입력 요소에 id를 단다(시험·라벨 연결) */
const withInputId = (wrap: HTMLElement, id: string): HTMLElement => {
  const input = wrap.querySelector('input');
  if (input) input.id = id;
  return wrap;
};

const uiOptions: PageModule = {
  mount(container, { t, lang }) {
    const tl = (key: MessageKey): string => withUiLabels(t(key), lang);
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    // 바깥 툴바 자리: 편집기 바로 위의 보통 블록(DOM에서 에디터 루트보다 앞 — Tab이 툴바부터)
    const outside = document.createElement('div');
    outside.className = 'toolbar-outside';
    const frame = createErdFrame({ label: t('uiOptions.editorLabel'), size: 'panel' });
    // 숨김 속성은 그 요소 안의 자리에만 걸린다: 바깥 툴바 자리와 에디터 루트를 함께 감싼 요소에 단다
    const stage = document.createElement('div');
    stage.append(outside, frame.root);

    let ui: UiHandle | null = null;
    let state = { outsideToolbar: false, hideWhenEmpty: false };
    const remount = (next: typeof state): void => {
      state = next;
      ui = UI_OPTIONS_DEMOS.mount.run(editor, ui, {
        toolbar: state.outsideToolbar ? outside : null,
        hideWhenEmpty: state.hideWhenEmpty,
        labels: uiLabelsFor(lang),
      });
    };

    const hidden = new Set<UiPartName>();
    const hideSwitches = HIDEABLE.map((part) =>
      withInputId(
        createCheckbox({
          label: part,
          code: true,
          checked: false,
          onChange: (on) => {
            if (on) hidden.add(part);
            else hidden.delete(part);
            UI_OPTIONS_DEMOS.hide.run(
              stage,
              HIDEABLE.filter((p) => hidden.has(p)),
            );
          },
        }),
        `ui-options-hide-${part}`,
      ),
    );

    const width = document.createElement('input');
    width.id = 'ui-options-width';
    width.type = 'range';
    width.min = String(WIDTH.min);
    width.max = String(WIDTH.max);
    width.step = String(WIDTH.step);
    width.value = String(WIDTH.start);
    const widthLabel = document.createElement('label');
    widthLabel.className = 'demo-field';
    widthLabel.htmlFor = width.id;
    widthLabel.textContent = t('uiOptions.slots.label');
    const widthValue = document.createElement('output');
    widthValue.setAttribute('for', width.id);
    widthValue.textContent = `${WIDTH.start}px`;
    width.addEventListener('input', () => {
      UI_OPTIONS_DEMOS.slots.run(frame.root, Number(width.value));
      widthValue.textContent = `${width.value}px`;
    });

    const sections = [
      createDocSection({
        id: id('toolbar-container'),
        title: t('uiOptions.toolbarContainer.title'),
        body: [
          tl('uiOptions.toolbarContainer.text'),
          docControls([
            withInputId(
              createCheckbox({
                label: t('uiOptions.toolbarContainer.label'),
                checked: false,
                onChange: (on) => remount({ ...state, outsideToolbar: on }),
              }),
              'ui-options-outside',
            ),
          ]),
          t('uiOptions.toolbarContainer.note'),
          snippet(UI_OPTIONS_DEMOS.mount.snippet),
          // 페이지가 부르는 색 계획 따르기도 조각으로 보인다(REQ-DOC-014, sync 감사 F1)
          snippet(THEME_DEMOS.follow.snippet),
          snippet(UI_OPTIONS_DEMOS.release.snippet),
        ],
      }),
      createDocSection({
        id: id('inspector-empty'),
        title: t('uiOptions.inspectorEmpty.title'),
        body: [
          t('uiOptions.inspectorEmpty.text'),
          docControls([
            withInputId(
              createCheckbox({
                label: t('uiOptions.inspectorEmpty.label'),
                checked: false,
                onChange: (on) => remount({ ...state, hideWhenEmpty: on }),
              }),
              'ui-options-empty',
            ),
          ]),
        ],
      }),
      createDocSection({
        id: id('hide'),
        title: t('uiOptions.hide.title'),
        body: [
          t('uiOptions.hide.text'),
          createCheckGroup(t('uiOptions.hide.legend'), hideSwitches),
          snippet(UI_OPTIONS_DEMOS.hide.snippet),
        ],
      }),
      createDocSection({
        id: id('nonce'),
        title: t('uiOptions.nonce.title'),
        body: [t('uiOptions.nonce.text'), snippet(STYLE_NONCE_SAMPLE)],
      }),
      createDocSection({
        id: id('slots'),
        title: t('uiOptions.slots.title'),
        body: [
          t('uiOptions.slots.text'),
          docControls([widthLabel, width, widthValue]),
          snippet(UI_OPTIONS_DEMOS.slots.snippet),
        ],
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.uiOptions.title'),
        description: t('page.uiOptions.description'),
      }),
      createDemoLayout([stage], sections, true, { pinStageOnNarrow: true }),
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    // 엔진은 내장 UI 없이 만들고(엔진 API 페이지와 같은 생성), UI는 mountUi로 따로 붙인다
    const editor = ENGINE_DEMOS.create.run(frame.host, lang);
    remount(state);
    // 처음 붙인 뒤 한 번만: 내장 툴바가 알린 위쪽 보기 여백 아래에서 시작한다(SPEC-UI-005)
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
      ui?.destroy();
      scope.destroyAll();
      UI_OPTIONS_DEMOS.release.run(editor);
    };
  },
};

export default uiOptions;
