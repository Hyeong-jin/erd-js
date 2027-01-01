// 내장 UI 옵션 페이지의 데모 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-UI-002). 바깥 툴바·비었을 때 속성 패널 숨기기는 붙일 때 읽는
// 옵션이라 UI를 다시 붙이고, 숨김 속성과 자리 CSS 변수는 다시 붙이지 않고 바로 바꾼다. run과 snippet은 같은 호출을 한다.
import type { ErdEditor } from '@erd-js/core';
import { mountUi, type UiHandle, type UiLabels, type UiPartName } from '@erd-js/core/ui';
import type { Demo } from './demo';

export interface MountOptions {
  /** 바깥 툴바를 넣을 요소. null이면 툴바는 에디터 루트 안 */
  readonly toolbar: HTMLElement | null;
  readonly hideWhenEmpty: boolean;
  /** 영어 사이트의 내장 UI 문구 */
  readonly labels: UiLabels | undefined;
}

const mount = {
  keyCalls: ['.destroy()', 'mountUi(editor, {', 'toolbarContainer', 'inspectorWhenEmpty'],
  snippet: `import { mountUi } from '@erd-js/core/ui';

// Your own element for the toolbar (here a bar above the editor)
const bar = document.getElementById('erd-toolbar');

// Both options are read when the UI is mounted:
// to change them, mount the UI again
ui.destroy();
ui = mountUi(editor, {
  // Let the parts float over the canvas instead of docking to the edges
  arrangement: 'floating',
  // Put the toolbar at the end of that element, off the canvas.
  // Without it the toolbar stays inside the editor
  ...(bar ? { toolbarContainer: bar } : {}),
  // Hide the inspector while nothing is selected
  inspectorWhenEmpty: 'hide',
});`,
  run(editor: ErdEditor, previous: UiHandle | null, options: MountOptions): UiHandle {
    previous?.destroy();
    return mountUi(editor, {
      arrangement: 'floating',
      ...(options.toolbar ? { toolbarContainer: options.toolbar } : {}),
      inspectorWhenEmpty: options.hideWhenEmpty ? 'hide' : 'show',
      ...(options.labels ? { labels: options.labels } : {}),
    });
  },
} satisfies Demo;

const hide = {
  keyCalls: ["setAttribute('data-erd-ui-hide'", "removeAttribute('data-erd-ui-hide')"],
  snippet: `// Parts named here are not drawn inside this element.
// Takes effect at once; nothing is mounted again
root.setAttribute('data-erd-ui-hide', ['minimap'].join(' '));

// Show them again
root.removeAttribute('data-erd-ui-hide');`,
  run(root: HTMLElement, parts: readonly UiPartName[]): void {
    if (parts.length > 0) root.setAttribute('data-erd-ui-hide', parts.join(' '));
    else root.removeAttribute('data-erd-ui-hide');
  },
} satisfies Demo;

/** 속성 패널 폭을 바꿀 때 툴바 오른쪽 거리도 함께 맞춘다(폭 + 오른쪽 여백 8 + 사이 16) */
const TOOLBAR_GAP = 24;

const slots = {
  keyCalls: [
    "style.setProperty('--erd-ui-inspector-width'",
    "style.setProperty('--erd-ui-toolbar-right'",
  ],
  snippet: `// Slot positions and sizes are CSS variables. They inherit,
// so a stylesheet or a media query can set them too
root.style.setProperty('--erd-ui-inspector-width', \`\${width}px\`);
root.style.setProperty('--erd-ui-toolbar-right', \`\${width + 24}px\`);`,
  run(root: HTMLElement, width: number): void {
    root.style.setProperty('--erd-ui-inspector-width', `${width}px`);
    root.style.setProperty('--erd-ui-toolbar-right', `${width + TOOLBAR_GAP}px`);
  },
} satisfies Demo;

/** 페이지를 떠날 때(정리) 엔진을 놓는다(M4 F-10, 컬럼 꾸밈·Mermaid 페이지와 같은 꼴) */
const release = {
  keyCalls: ['editor.release()'],
  snippet: `// When you are done: remove the UI first, then give back the WebGL context
ui.destroy();
editor.release();`,
  run(editor: ErdEditor): void {
    editor.release();
  },
} satisfies Demo;

export const UI_OPTIONS_DEMOS = { mount, hide, slots, release };
