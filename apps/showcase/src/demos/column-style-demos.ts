// 편집 가이드의 컬럼 꾸밈 조각 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-STYLE-001). 컬럼의 style 필드를 명령 하나로 바꾸고,
// .erd 텍스트에서 꾸밈이 들어간 @ext 줄을 꺼낸다. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import type { ColumnStyle, CommandResult, ErdEditor } from '@erd-js/core';
import type { Demo } from './demo';

export interface StyleResult {
  readonly result: CommandResult;
  /** 꾸밈을 담은 .erd 끝 구역 줄들 */
  readonly ext: readonly string[];
}

const style = {
  keyCalls: ['editor.execute({', "type: 'updateColumn'", 'set: { style }', ".serialize('erd')"],
  snippet: `import type { ColumnStyle } from '@erd-js/core';

// One undoable command. Colors are palette names, not values;
// style: undefined clears every style of the column
const style: ColumnStyle = { bold: true, color: 'blue', fill: 'yellow' };
editor.execute({
  type: 'updateColumn',
  tableId: 'orders',
  columnId: 'orders.ordered_at',
  set: { style },
});

// .erd keeps the style on an @ext line at the end, so a build
// that does not know styles still reads the file and keeps it
const ext = editor
  .serialize('erd')
  .split('\\n')
  .filter((line) => line.startsWith('@ext '));`,
  run(
    editor: ErdEditor,
    tableId: string,
    columnId: string,
    style: ColumnStyle | undefined,
  ): StyleResult {
    const result = editor.execute({ type: 'updateColumn', tableId, columnId, set: { style } });
    const ext = editor
      .serialize('erd')
      .split('\n')
      .filter((line) => line.startsWith('@ext '));
    return { result, ext };
  },
} satisfies Demo;

export const COLUMN_STYLE_DEMOS = { style };
