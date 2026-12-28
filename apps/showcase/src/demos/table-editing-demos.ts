// 편집 가이드의 표 편집 조각 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-UI-003). 편집기는 홈과 같은 내장 UI 편집기(HOME_DEMO.run)이고,
// 여기 데모는 칸 편집 공개 API를 부른다. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import type { CellRect, ErdEditor } from '@erd-js/core';
import type { Demo } from './demo';

type ScreenRect = NonNullable<ReturnType<ErdEditor['getElementRect']>>;

export interface Rects {
  readonly cell: CellRect | null;
  readonly table: ScreenRect | null;
}

const cellApi = {
  keyCalls: ['editor.getCellRect(', "'type')", 'editor.getElementRect('],
  snippet: `// Screen rectangles in CSS px from the canvas's top-left.
// null when the row is not drawn (zoomed out, collapsed,
// hidden by a subject-area filter)
const cell = editor.getCellRect('orders.ordered_at', 'type');
const table = editor.getElementRect('orders');

// A default or comment cell without a place in the row is
// virtual: it lies just right of the row
if (cell?.virtual) {
  // open your editor there
}`,
  run(editor: ErdEditor, columnId: string, tableId: string): Rects {
    const cell = editor.getCellRect(columnId, 'type');
    const table = editor.getElementRect(tableId);
    return { cell, table };
  },
} satisfies Demo;

/** 알림을 받은 뒤 페이지가 할 일(상태 줄에 적기) */
export type EditRequestReport = (type: string, field: string | null) => void;
export type ThemeReport = (theme: string) => void;

/** 알림 데모가 페이지에 돌려주는 것: 테마 단추가 부를 바꾸기와 듣기 끝내기 */
export interface EventsDemo {
  readonly toggleTheme: () => void;
  readonly stop: () => void;
}

const events = {
  keyCalls: [
    "editor.on('editrequest'",
    "editor.on('themechange'",
    'request.type',
    'editor.getTheme()',
    'editor.setTheme(',
  ],
  snippet: `// The engine never edits a cell by itself: it asks.
// The built-in inline editor listens to the same notification
const offEdit = editor.on('editrequest', (request) => {
  if (request.type === 'cell') {
    console.log(request.columnId, request.field, request.seed);
  }
});

// Once each time setTheme really changes the theme
const offTheme = editor.on('themechange', (theme) => {
  console.log(theme);
});

// Switch between light and dark: themechange follows
editor.setTheme(editor.getTheme() === 'dark' ? 'light' : 'dark');

// Later
offEdit();
offTheme();`,
  run(editor: ErdEditor, onEdit: EditRequestReport, onTheme: ThemeReport): EventsDemo {
    const offEdit = editor.on('editrequest', (request) => {
      onEdit(request.type, request.type === 'cell' ? request.field : null);
    });
    const offTheme = editor.on('themechange', (theme) => {
      onTheme(theme);
    });
    return {
      toggleTheme: () => editor.setTheme(editor.getTheme() === 'dark' ? 'light' : 'dark'),
      stop: () => {
        offEdit();
        offTheme();
      },
    };
  },
} satisfies Demo;

export const TABLE_EDITING_DEMOS = { cellApi, events };
