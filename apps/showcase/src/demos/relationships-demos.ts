// 편집 가이드의 관계 편집 조각 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-REL-001). 관계를 지우지 않고 고치는 명령 셋과 실행 취소,
// FK 제약 이름. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import type { CommandResult, ErdEditor } from '@erd-js/core';
import type { Demo } from './demo';

export type RelationshipCommand = 'reverse' | 'reconnect' | 'remap';

const commands = {
  keyCalls: [
    "type: 'reverseRelationship'",
    "type: 'reconnectRelationship'",
    "end: 'child'",
    "type: 'remapRelationship'",
    'childColumnId: null',
  ],
  snippet: `// relId: the customer → orders relationship. Each command
// keeps the relationship ID and its place, and undoes in one step

// Swap parent and child (non-identifying relationships only)
editor.execute({ type: 'reverseRelationship', id: relId });

// Move the child end to another table; the FK follows
editor.execute({
  type: 'reconnectRelationship',
  id: relId,
  end: 'child',
  tableId: 'order_item',
});

// Change the column pairs. childColumnId: null makes a new
// FK column that the relationship owns
editor.execute({
  type: 'remapRelationship',
  id: relId,
  pairs: [{ parentColumnId: 'customer.id', childColumnId: null }],
});`,
  run(editor: ErdEditor, id: string, command: RelationshipCommand): CommandResult {
    switch (command) {
      case 'reverse':
        return editor.execute({ type: 'reverseRelationship', id });
      case 'reconnect':
        return editor.execute({
          type: 'reconnectRelationship',
          id,
          end: 'child',
          tableId: 'order_item',
        });
      case 'remap':
        return editor.execute({
          type: 'remapRelationship',
          id,
          pairs: [{ parentColumnId: 'customer.id', childColumnId: null }],
        });
    }
  },
} satisfies Demo;

const undo = {
  keyCalls: ['editor.undo()'],
  snippet: `// true when something was undone
const undone = editor.undo();`,
  run(editor: ErdEditor): boolean {
    return editor.undo();
  },
} satisfies Demo;

export interface ConstraintResult {
  readonly result: CommandResult;
  /** 관계 확장 필드를 담은 .erd 끝 구역 줄들 */
  readonly ext: readonly string[];
}

const constraint = {
  keyCalls: [
    "type: 'updateRelationship'",
    'set: { constraintName }',
    ".serialize('erd')",
    "startsWith('@ext rel ')",
  ],
  snippet: `// The FK constraint name DDL export uses for this relationship
editor.execute({
  type: 'updateRelationship',
  relationshipId: relId,
  set: { constraintName },
});

// .erd keeps it on an @ext rel line and leaves the rel line alone,
// so older builds still read the file
const ext = editor
  .serialize('erd')
  .split('\\n')
  .filter((line) => line.startsWith('@ext rel '));`,
  run(editor: ErdEditor, relationshipId: string, constraintName: string): ConstraintResult {
    const result = editor.execute({
      type: 'updateRelationship',
      relationshipId,
      set: { constraintName },
    });
    const ext = editor
      .serialize('erd')
      .split('\n')
      .filter((line) => line.startsWith('@ext rel '));
    return { result, ext };
  },
} satisfies Demo;

export const RELATIONSHIP_DEMOS = { commands, undo, constraint };
