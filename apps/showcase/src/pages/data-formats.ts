// 데이터 형식 (REQ-SITE-007, AC-SITE-007): 같은 스키마를 .erd 텍스트·JSON·YAML 세 칸에 보이고, 한 칸을 고치면
// 입력을 멈춘 뒤 나머지 두 칸과 다이어그램을 바꾼다. 읽지 못하면 그 칸에 오류를 보이고 다른 칸과 다이어그램은 그대로 둔다.
// 변환은 demos/format-demos.ts(syncFormats·nextPaneTexts), 다이어그램은 같은 편집기에 load로 다시 넣는다(편집기를 새로 만들지 않는다).
import { createCodeSnippet } from '../components/code-snippet';
import { createCodeViewer, createViewerScope, type CodeViewer } from '../components/code-viewer';
import { createDebouncer } from '../components/debounce';
import { createDemoBlock, createDemoLayout, createStatusLine } from '../components/demo-block';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { ENGINE_DEMOS } from '../demos/engine-demos';
import {
  FORMAT_DEMOS,
  FORMAT_LABELS,
  FORMAT_NAMES,
  formatErrorKey,
  nextPaneTexts,
  syncFormats,
  type FormatFailure,
  type FormatName,
} from '../demos/format-demos';
import { sampleErd } from '../demos/sample-schema';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill, type MessageKey, type Translate } from '../i18n/i18n';
import type { PageModule } from '../page';

/** 입력을 멈춘 뒤 변환하기까지 기다리는 시간 */
const SYNC_DELAY_MS = 300;

const PANE_KEYS: Readonly<Record<FormatName, MessageKey>> = {
  erd: 'formats.pane.erd',
  json: 'formats.pane.json',
  yaml: 'formats.pane.yaml',
};

interface Pane {
  readonly root: HTMLElement;
  /** 고칠 수 있는 코드 편집기(SPEC-SITE-003 REQ-DOC-002). 언어 이름은 형식 이름과 같다(erd·json·yaml) */
  readonly viewer: CodeViewer;
  readonly error: HTMLElement;
}

function createPane(
  name: FormatName,
  t: Translate,
  value: string,
  onChange: (text: string) => void,
): Pane {
  const root = document.createElement('div');
  root.className = 'format-pane';
  const label = document.createElement('label');
  label.id = `format-${name}-label`;
  label.className = 'format-pane-label';
  label.htmlFor = `format-${name}`;
  label.textContent = t(PANE_KEYS[name]);
  const viewer = createCodeViewer({
    doc: value,
    language: name,
    readOnly: false,
    wrap: false,
    rows: 18,
    id: `format-${name}`,
    labelledBy: label.id,
    describedBy: `format-${name}-error`,
    onChange,
  });
  const error = document.createElement('div');
  error.id = `format-${name}-error`;
  error.className = 'format-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  root.append(label, viewer.root, error);
  return { root, viewer, error };
}

/** 번역한 한 문장 + 라이브러리가 준 상세(영어, 그렇다고 밝힌다) */
function showError(pane: Pane, failure: FormatFailure, t: Translate): void {
  const head = document.createElement('p');
  head.textContent = `${t(formatErrorKey(failure.code))} ${t('formats.error.keep')}`;
  const details = document.createElement('p');
  details.textContent = t('formats.error.details');
  const list = document.createElement('ul');
  const lines =
    failure.issues.length > 0
      ? failure.issues.map((issue) =>
          fill(t('formats.error.issue'), {
            line: issue.line,
            column: issue.column,
            message: issue.message,
          }),
        )
      : [failure.message];
  for (const line of lines) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  pane.error.replaceChildren(head, details, list);
  pane.error.hidden = false;
  pane.viewer.setInvalid(true);
}

function clearError(pane: Pane): void {
  pane.error.replaceChildren();
  pane.error.hidden = true;
  pane.viewer.setInvalid(false);
}

const dataFormats: PageModule = {
  mount(container, { t, lang }) {
    const frame = createErdFrame({ label: t('formats.editorLabel'), size: 'panel' });
    const status = createStatusLine();
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });
    const debouncer = createDebouncer(SYNC_DELAY_MS);

    // 예제는 늘 올바른 .erd 텍스트다. 만에 하나 읽지 못하면 다른 칸은 비워 둔다
    const first = syncFormats('erd', sampleErd(lang));
    let texts: Readonly<Record<FormatName, string>> = first.ok
      ? first.texts
      : { erd: sampleErd(lang), json: '', yaml: '' };

    // 사용자가 칸을 고치면 입력을 멈춘 뒤 변환한다(setText로 바꾼 글은 onChange를 부르지 않는다)
    const panes = Object.fromEntries(
      FORMAT_NAMES.map((name) => [
        name,
        createPane(name, t, texts[name], (text) => debouncer.schedule(() => apply(name, text))),
      ]),
    ) as Record<FormatName, Pane>;
    for (const name of FORMAT_NAMES) scope.track(panes[name].viewer);

    const apply = (source: FormatName, text: string): void => {
      const next = nextPaneTexts(texts, source, text);
      texts = next.texts;
      const label = FORMAT_LABELS[source];
      if (!next.result.ok) {
        showError(panes[source], next.result.failure, t);
        status.textContent = fill(t('formats.status.failed'), { source: label });
        return;
      }
      for (const name of FORMAT_NAMES) {
        clearError(panes[name]);
        // 고친 칸은 입력 중인 글이므로 다시 쓰지 않는다(조합 입력 중인 칸을 건드리지 않는 규칙, REQ-DOC-010)
        if (name !== source && panes[name].viewer.getText() !== texts[name]) {
          panes[name].viewer.setText(texts[name]);
        }
      }
      const loaded = FORMAT_DEMOS.reload.run(editor, next.result.texts.json);
      status.textContent = loaded.ok
        ? fill(t('formats.status.synced'), { source: label })
        : fill(t('formats.status.reloadFailed'), { code: loaded.reason.code });
    };

    const panesSection = document.createElement('section');
    panesSection.className = 'format-panes';
    panesSection.setAttribute('aria-label', t('formats.panesLabel'));
    const hint = document.createElement('p');
    hint.className = 'demo-hint';
    hint.textContent = t('formats.hint');
    const grid = document.createElement('div');
    grid.className = 'format-grid';
    grid.append(...FORMAT_NAMES.map((name) => panes[name].root));
    panesSection.append(hint, grid, status);

    const blocks = [
      createDemoBlock({
        id: 'formats-from-erd',
        title: t('formats.fromErd.title'),
        description: t('formats.fromErd.description'),
        snippet: snippet(FORMAT_DEMOS.fromErd.snippet),
      }),
      createDemoBlock({
        id: 'formats-from-json',
        title: t('formats.fromJson.title'),
        description: t('formats.fromJson.description'),
        snippet: snippet(FORMAT_DEMOS.fromJson.snippet),
      }),
      createDemoBlock({
        id: 'formats-from-yaml',
        title: t('formats.fromYaml.title'),
        description: t('formats.fromYaml.description'),
        snippet: snippet(FORMAT_DEMOS.fromYaml.snippet),
      }),
      createDemoBlock({
        id: 'formats-reload',
        title: t('formats.reload.title'),
        description: t('formats.reload.description'),
        snippet: snippet(FORMAT_DEMOS.reload.snippet),
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.dataFormats.title'),
        description: t('page.dataFormats.description'),
      }),
      panesSection,
      createDemoLayout([frame.root], blocks),
    );

    // 엔진 API 페이지와 같은 생성(내장 UI 없음, 100%로 시작). 칸이 바뀌면 이 편집기에 load한다
    const editor = ENGINE_DEMOS.create.run(frame.host, lang);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    return () => {
      // 정리 뒤에 예약된 변환이 도착하지 않게 먼저 버린다
      debouncer.cancel();
      stopTheme();
      scope.destroyAll();
      editor.release();
    };
  },
};

export default dataFormats;
