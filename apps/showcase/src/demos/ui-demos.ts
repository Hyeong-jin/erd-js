// 내장 UI 페이지의 데모 (SPEC-SITE-001 REQ-SITE-006, AC-SITE-006): 부품 켜기·끄기, 호스트 부품으로 바꾸기, 영어 문구.
// 옵션은 UI를 붙일 때 정해지므로, 엔진은 그대로 두고 UI만 떼었다가(destroy) 새 옵션으로 다시 붙인다(mountUi).
import {
  UI_PART_NAMES,
  mountUi,
  type UiHandle,
  type UiOptions,
  type UiPartFactory,
  type UiPartName,
} from '@erd-js/core/ui';
import type { ErdEditor } from '@erd-js/core';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { uiLabelsFor } from './ui-labels-en';

export type PartSwitches = Readonly<Record<UiPartName, boolean>>;

export const ALL_PARTS_ON: PartSwitches = Object.fromEntries(
  UI_PART_NAMES.map((part) => [part, true]),
) as Record<UiPartName, boolean>;

/** 부품 하나만 바꾼 새 상태 */
export function setPart(parts: PartSwitches, part: UiPartName, on: boolean): PartSwitches {
  return { ...parts, [part]: on };
}

export interface UiDemoState {
  readonly parts: PartSwitches;
  /** 속성 패널 자리를 호스트 부품(선택 요약)으로 바꾼다. 속성 패널을 끄면 효과가 없다 */
  readonly customInspector: boolean;
  /** 내장 부품 문구 언어 */
  readonly labels: Lang;
}

/** 데모 상태 → mountUi 옵션 */
export function uiOptionsFor(state: UiDemoState, summaryPart: UiPartFactory): UiOptions {
  const labels = uiLabelsFor(state.labels);
  return {
    ...state.parts,
    inspector: state.parts.inspector && state.customInspector ? summaryPart : state.parts.inspector,
    ...(labels ? { labels } : {}),
  };
}

/** 지금 UI를 떼고 새 옵션으로 다시 붙인다 */
export function remountUi(
  editor: ErdEditor,
  previous: UiHandle | null,
  options: UiOptions,
): UiHandle {
  previous?.destroy();
  return mountUi(editor, options);
}

/** 호스트 부품: 선택한 요소 수를 보인다. format이 사이트 언어로 문장을 만든다 */
export function selectionSummaryPart(format: (count: number) => string): UiPartFactory {
  return (slot, editor, subscribe) => {
    const badge = slot.ownerDocument.createElement('p');
    badge.className = 'selection-summary';
    badge.textContent = format(editor.getSelection().length);
    slot.append(badge);
    const off = subscribe('selectionchange', (ids) => {
      badge.textContent = format(ids.length);
    });
    return () => {
      off();
      badge.remove();
    };
  };
}

const parts = {
  keyCalls: ['.destroy()', 'mountUi(editor, '],
  snippet: `import { createErd } from '@erd-js/core';
import { erdUi, mountUi } from '@erd-js/core/ui';

// Choose parts when the editor is created: true (built-in), false (off) or a factory
const editor = createErd(host, { ui: erdUi({ minimap: false }) });

// To change parts later, mount the UI yourself and mount it again with new options
let ui = mountUi(editor, { minimap: false });
ui.destroy();
ui = mountUi(editor, { minimap: true, zoomButtons: false });`,
  run: remountUi,
} satisfies Demo;

const customPart = {
  keyCalls: ["subscribe('selectionchange'", 'editor.getSelection()', '.remove()'],
  snippet: `import { mountUi, type UiPartFactory } from '@erd-js/core/ui';

// A host part receives its slot, the editor API and a subscribe function,
// and returns a function that removes it
const selectionSummary: UiPartFactory = (slot, editor, subscribe) => {
  const badge = slot.ownerDocument.createElement('p');
  badge.textContent = \`\${editor.getSelection().length} selected\`;
  slot.append(badge);
  const off = subscribe('selectionchange', (ids) => {
    badge.textContent = \`\${ids.length} selected\`;
  });
  return () => {
    off();
    badge.remove();
  };
};

mountUi(editor, { inspector: selectionSummary });`,
  run: selectionSummaryPart,
} satisfies Demo;

const labels = {
  keyCalls: ['labels'],
  snippet: `import { mountUi, type UiLabels } from '@erd-js/core/ui';

// The built-in labels are Korean. Pass only the keys you want to change;
// UI_LABELS lists every key
const labels: Partial<UiLabels> = {
  addTable: 'Add table',
  undo: 'Undo',
  redo: 'Redo',
  inspector: 'Properties',
  noSelection: 'Nothing selected',
};

mountUi(editor, { labels });`,
  run: uiOptionsFor,
} satisfies Demo;

export const UI_DEMOS = { parts, customPart, labels };
