// 엔진 API 페이지의 데모 (SPEC-SITE-001 REQ-SITE-005, AC-SITE-005). 내장 UI 없이 공개 API만 부른다.
// 각 데모의 run과 snippet은 같은 호출을 한다(test/snippets.test.ts). 페이지(pages/engine-api.ts)는 run만 부른다.
import { createErd } from '@erd-js/core';
import type { CommandResult, ErdEditor, Notation } from '@erd-js/core';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { loadSampleSchema, startViewport } from './sample-schema';

// core 루트 진입점은 ThemeName·ViewResult 타입을 내보내지 않는다(progress.md §E.2 M2 공개 API 메모). 메서드 타입에서 꺼낸다
export type ThemeName = ReturnType<ErdEditor['getTheme']>;
type ViewResult = ReturnType<ErdEditor['setView']>;
/** 자동 배치 범위('all' | 'selection' | 'overlaps'). 루트 진입점이 RelayoutTarget을 내보내지 않아 메서드에서 꺼낸다 */
export type RelayoutTarget = Parameters<ErdEditor['relayout']>[0];

/** 컬럼을 더할 테이블: 선택한 요소 가운데 처음 나오는 테이블, 없으면 fallback */
export function columnTarget(
  selection: readonly string[],
  tableIds: readonly string[],
  fallback: string,
): string {
  return selection.find((id) => tableIds.includes(id)) ?? fallback;
}

/** 선택 자동 배치를 돌릴 수 있는지: 선택한 요소 가운데 테이블이 하나라도 있는가(core는 테이블이 없으면 아무것도 하지 않는다) */
export function hasSelectedTable(
  selection: readonly string[],
  tableIds: readonly string[],
): boolean {
  return selection.some((id) => tableIds.includes(id));
}

const create = {
  keyCalls: [
    'createErd(host, { schema',
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
  ],
  snippet: `import { createErd } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';

// No ui option: only the canvas,
// driven from your code
const { schema } = loadSchema(erdText, erdAdapter);
const editor = createErd(host, {
  schema,
  fonts: { webFonts: [] },
});

// It opens fitted to the whole diagram. In a
// small frame that zoom draws column rows as
// bars, so start at 100% from the top left:
// the content's top-left (group titles
// included) 24 px inside the canvas
const bounds = editor.getContentBounds();
if (bounds) {
  editor.setViewport({
    x: bounds.x - editor.getViewInsets().left - 24,
    y: bounds.y - editor.getViewInsets().top - 24,
    zoom: 1,
  });
}`,
  /** 내장 UI 페이지도 이 생성을 같이 쓰고, 처음 mountUi 뒤 툴바 여백으로 처음 화면을 다시 계산한다(pages/built-in-ui.ts) */
  run(host: HTMLElement, lang: Lang): ErdEditor {
    const editor = createErd(host, { schema: loadSampleSchema(lang), fonts: { webFonts: [] } });
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      host.clientWidth,
    );
    if (start) editor.setViewport(start);
    return editor;
  },
} satisfies Demo;

const addTable = {
  keyCalls: ['editor.execute({', "type: 'addTable'"],
  snippet: `// A table without a position is placed
// by auto-layout
editor.execute({
  type: 'addTable',
  table: {
    id: 'note_1',
    physicalName: 'note_1',
    columns: [
      {
        id: 'note_1.id',
        physicalName: 'id',
        dataType: 'BIGINT',
        nullable: false,
        primaryKey: true,
      },
    ],
  },
});`,
  run(editor: ErdEditor, n: number): CommandResult {
    const id = `note_${n}`;
    return editor.execute({
      type: 'addTable',
      table: {
        id,
        physicalName: id,
        columns: [
          {
            id: `${id}.id`,
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    });
  },
} satisfies Demo;

const addColumn = {
  keyCalls: ['editor.getSelection()', 'editor.execute({', "type: 'addColumn'"],
  snippet: `// Add to the selected table, or to customer
// when no table is selected
const selected = editor.getSelection();
const tableId =
  selected.find((id) => tableIds.includes(id)) ??
  'customer';
editor.execute({
  type: 'addColumn',
  tableId,
  column: {
    id: \`\${tableId}.memo_1\`,
    physicalName: 'memo_1',
    dataType: 'VARCHAR',
    length: 200,
    nullable: true,
    primaryKey: false,
  },
});`,
  run(editor: ErdEditor, n: number, tableIds: readonly string[], fallback: string): CommandResult {
    const tableId = columnTarget(editor.getSelection(), tableIds, fallback);
    return editor.execute({
      type: 'addColumn',
      tableId,
      column: {
        id: `${tableId}.memo_${n}`,
        physicalName: `memo_${n}`,
        dataType: 'VARCHAR',
        length: 200,
        nullable: true,
        primaryKey: false,
      },
    });
  },
} satisfies Demo;

const theme = {
  keyCalls: ['editor.setTheme('],
  snippet: `editor.setTheme('dark'); // or 'light'`,
  run(editor: ErdEditor, next: ThemeName): void {
    editor.setTheme(next);
  },
} satisfies Demo;

const notation = {
  keyCalls: ['editor.setView({ notation'],
  snippet: `// Stored in the model's view settings:
// one undo step. Use 'ie' to switch back
editor.setView({ notation: 'idef1x' });`,
  run(editor: ErdEditor, notation: Notation): ViewResult {
    return editor.setView({ notation });
  },
} satisfies Demo;

const layout = {
  keyCalls: ['editor.relayout(target)'],
  snippet: `// Runs in a Web Worker and applies the result
// as one undoable command.
// 'all': every table, 'selection': only the
// selected tables (neighbours they would cover
// are pushed aside), 'overlaps': move only the
// tables that overlap
const target = 'selection';
editor.relayout(target);`,
  run(editor: ErdEditor, target: RelayoutTarget): void {
    editor.relayout(target);
  },
} satisfies Demo;

const readOnly = {
  keyCalls: [
    "editor.serialize('erd')",
    'editor.release()',
    'createErd(host, { readOnly',
    "editor.load({ format: 'erd', text })",
  ],
  snippet: `import { createErd } from '@erd-js/core';

// readOnly blocks edits made with the mouse and
// keyboard only: calls from your code such as
// editor.execute() still run.
// It is a creation option, so keep the model,
// view and theme and create the editor again
const text = editor.serialize('erd');
const viewport = editor.getViewport();
const theme = editor.getTheme();
editor.release();
editor = createErd(host, {
  readOnly: true,
  theme,
  fonts: { webFonts: [] },
});
editor.load({ format: 'erd', text });
editor.setViewport(viewport);`,
  run(editor: ErdEditor, host: HTMLElement, readOnly: boolean): ErdEditor {
    const text = editor.serialize('erd');
    const viewport = editor.getViewport();
    const theme = editor.getTheme();
    editor.release();
    editor = createErd(host, { readOnly, theme, fonts: { webFonts: [] } });
    editor.load({ format: 'erd', text });
    editor.setViewport(viewport);
    return editor;
  },
} satisfies Demo;

export const ENGINE_DEMOS = { create, addTable, addColumn, theme, notation, layout, readOnly };
