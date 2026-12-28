import { describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { setBeforeAutoCommit } from '../../src/editor/ui-host.js';
import type { Command } from '../../src/model/commands/types.js';
import type { Column } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { s0Schema } from '../ui/kit.js';

// SPEC-EDIT-001 M1 편집 묶음 API(design.md §5, REQ-EDIT-017, AC-EDIT-017).
// 내장 UI 없는 에디터에서 beginTransaction 손잡이의 알림·기록 규칙과, 자동 확정 직전 내부 알림(U16, design.md §5.4)을 본다.

const newColumn = (id: string): Column => ({
  id: `member.${id}`,
  physicalName: id,
  dataType: 'VARCHAR',
  length: 255,
  nullable: true,
  primaryKey: false,
});
const addColumn: Command = { type: 'addColumn', tableId: 'member', column: newColumn('column_1') };
const renameColumn: Command = {
  type: 'updateColumn',
  tableId: 'member',
  columnId: 'member.column_1',
  set: { logicalName: '별명' },
};
const addTable: Command = {
  type: 'addTable',
  table: { id: 't9', physicalName: 't9', position: { x: 900, y: 900 }, columns: [] },
};

interface Mounted {
  readonly editor: ErdEditor;
  /** change 알림의 원인 목록 */
  readonly changes: string[];
}

function mount(options: { readOnly?: boolean; webgl2?: boolean } = {}): Mounted {
  const host = createFakeDomHost(options.webgl2 === false ? { webgl2: false } : {});
  const editor = createErd(host.container, {
    schema: s0Schema(),
    readOnly: options.readOnly === true,
    fonts: { webFonts: [] },
  });
  const changes: string[] = [];
  editor.on('change', (e) => changes.push(e.cause));
  return { editor, changes };
}

/** 실행 취소 단계 수: 모두 되돌려 세고 다시 실행해 원래대로 둔다(열린 묶음이 없을 때만 쓴다) */
function undoDepth(editor: ErdEditor): number {
  let n = 0;
  while (editor.undo()) n++;
  for (let i = 0; i < n; i++) editor.redo();
  return n;
}

const json = (editor: ErdEditor): string => editor.serialize('json');
const otherNotation = (editor: ErdEditor) =>
  editor.getView().notation === 'ie' ? ('idef1x' as const) : ('ie' as const);

describe('AC-EDIT-017 beginTransaction 계약', () => {
  it('(1) 손잡이 execute는 명령마다 change를 내고 기록은 남기지 않는다', () => {
    const { editor, changes } = mount();
    const t = editor.beginTransaction();
    expect(t.execute(addColumn).ok).toBe(true);
    expect(t.execute(renameColumn).ok).toBe(true);
    expect(changes).toEqual(['command', 'command']);
    expect(t.open).toBe(true);
    t.cancel();
    expect(undoDepth(editor)).toBe(0);
  });

  it('(2) commit은 true, change 없음, 기록 한 단계, 닫힘', () => {
    const { editor, changes } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    changes.length = 0;
    expect(t.commit()).toBe(true);
    expect(changes).toEqual([]);
    expect(t.open).toBe(false);
    expect(undoDepth(editor)).toBe(1);
  });

  it('(3) cancel은 true, change 한 번, 직렬화가 묶음 전과 같고 기록 없음', () => {
    const { editor, changes } = mount();
    const before = json(editor);
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    changes.length = 0;
    expect(t.cancel()).toBe(true);
    expect(changes).toEqual(['command']);
    expect(json(editor)).toBe(before);
    expect(t.open).toBe(false);
    expect(undoDepth(editor)).toBe(0);
  });

  it('(4) 열린 동안 execute: 묶음이 먼저 기록되어 단계 둘', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    expect(editor.execute(addTable).ok).toBe(true);
    expect(t.open).toBe(false);
    expect(undoDepth(editor)).toBe(2);
  });

  it('(5) 열린 동안 undo: 묶음 전체가 되돌아가 단계 0', () => {
    const { editor } = mount();
    const before = json(editor);
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    expect(editor.undo()).toBe(true);
    expect(json(editor)).toBe(before);
    expect(t.open).toBe(false);
    expect(editor.undo()).toBe(false);
  });

  it('(6) 열린 동안 beginTransaction: 앞 묶음이 기록되고 닫힘', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    const t2 = editor.beginTransaction();
    expect(t.open).toBe(false);
    expect(t2.open).toBe(true);
    expect(t2.commit()).toBe(false);
    expect(undoDepth(editor)).toBe(1);
  });

  it('(7) 명령 없는 commit은 false, 기록 없음', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    expect(t.commit()).toBe(false);
    expect(t.open).toBe(false);
    expect(undoDepth(editor)).toBe(0);
  });

  it('(8) 닫힌 손잡이: execute는 실행하지 않고 ok false, cancel은 false', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.commit();
    const after = json(editor);
    const r = t.execute(addTable);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.code).toBe('INVALID_VALUE');
    expect(json(editor)).toBe(after);
    expect(t.cancel()).toBe(false);
    expect(undoDepth(editor)).toBe(1);
  });

  it('(9) 두 번째 명령이 거절되면 거절을 돌려주고 첫 명령은 남는다', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    const r = t.execute({ ...renameColumn, columnId: 'member.nope' } as Command);
    expect(r.ok).toBe(false);
    expect(t.open).toBe(true);
    expect(JSON.parse(json(editor)).tables[0].columns.map((c: Column) => c.id)).toContain(
      'member.column_1',
    );
    expect(t.commit()).toBe(true);
    expect(undoDepth(editor)).toBe(1);
  });

  it('(10) 읽기 전용 에디터에서도 (1)(2)와 같다', () => {
    const { editor, changes } = mount({ readOnly: true });
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    expect(changes).toEqual(['command', 'command']);
    expect(t.open).toBe(true);
    changes.length = 0;
    expect(t.commit()).toBe(true);
    expect(changes).toEqual([]);
    expect(undoDepth(editor)).toBe(1);
  });

  it('(11) 열린 동안 setView: 묶음이 먼저 기록되고, undo 한 번은 setView만 되돌린다', () => {
    const { editor } = mount();
    const notation = otherNotation(editor);
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.execute(renameColumn);
    expect(editor.setView({ notation }).ok).toBe(true);
    expect(t.open).toBe(false);
    expect(undoDepth(editor)).toBe(2);
    expect(editor.undo()).toBe(true);
    expect(editor.getView().notation).not.toBe(notation);
    expect(JSON.parse(json(editor)).tables[0].columns.map((c: Column) => c.id)).toContain(
      'member.column_1',
    );
  });

  it('손잡이 execute 성공은 다시 실행 목록을 비운다', () => {
    const { editor } = mount();
    editor.execute(addTable);
    editor.undo();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    t.commit();
    expect(editor.redo()).toBe(false);
  });

  it('release: 열린 묶음은 알림 없이 닫히고 그 뒤 손잡이 호출은 아무것도 하지 않는다', () => {
    const { editor, changes } = mount();
    const t = editor.beginTransaction();
    t.execute(addColumn);
    changes.length = 0;
    expect(() => editor.release()).not.toThrow();
    expect(t.open).toBe(false);
    expect(t.execute(addTable).ok).toBe(false);
    expect(t.commit()).toBe(false);
    expect(t.cancel()).toBe(false);
    expect(changes).toEqual([]);
  });

  it('WebGL2가 없는 에디터도 같은 규칙이다', () => {
    const { editor, changes } = mount({ webgl2: false });
    const before = json(editor);
    const t = editor.beginTransaction();
    t.execute(addColumn);
    expect(changes).toEqual(['command']);
    expect(t.cancel()).toBe(true);
    expect(json(editor)).toBe(before);
    const t2 = editor.beginTransaction();
    t2.execute(addColumn);
    editor.execute(addTable);
    expect(t2.open).toBe(false);
    expect(undoDepth(editor)).toBe(2);
  });
});

describe('U16 자동 확정 직전 내부 알림 (design.md §5.4)', () => {
  const cases: [string, (editor: ErdEditor) => void][] = [
    ['setView', (e) => e.setView({ notation: otherNotation(e) })],
    ['execute', (e) => e.execute(addTable)],
    ['beginTransaction', (e) => e.beginTransaction()],
  ];
  for (const [name, outside] of cases) {
    it(`${name}: 바깥 변경의 change보다 먼저 한 번, 손잡이가 열린 채로 불리고 그 안의 명령은 같은 단계에 든다`, () => {
      const { editor } = mount();
      const log: string[] = [];
      editor.on('change', (e) => log.push(`change:${e.cause}`));
      const t = editor.beginTransaction();
      t.execute(addColumn);
      setBeforeAutoCommit(editor, () => {
        log.push(`hook:${t.open}`);
        t.execute(renameColumn);
      });
      log.length = 0;
      outside(editor);
      expect(log[0]).toBe('hook:true');
      expect(log.filter((x) => x.startsWith('hook'))).toHaveLength(1);
      expect(t.open).toBe(false);
      // 묶음(컬럼 + 이름) 한 단계를 되돌리면 이름도 함께 사라진다
      const expected = name === 'beginTransaction' ? 1 : 2;
      expect(undoDepth(editor)).toBe(expected);
      const schema = JSON.parse(json(editor));
      expect(
        schema.tables[0].columns.find((c: Column) => c.id === 'member.column_1'),
      ).toMatchObject({ logicalName: '별명' });
    });
  }

  it('commit·cancel·release에서는 불리지 않고, 등록을 지우면 불리지 않는다', () => {
    const { editor } = mount();
    let calls = 0;
    setBeforeAutoCommit(editor, () => calls++);
    const a = editor.beginTransaction();
    a.execute(addColumn);
    a.commit();
    const b = editor.beginTransaction();
    b.execute({ ...addColumn, column: newColumn('column_2') });
    b.cancel();
    expect(calls).toBe(0);
    const c = editor.beginTransaction();
    c.execute({ ...addColumn, column: newColumn('column_3') });
    setBeforeAutoCommit(editor, null);
    editor.execute(addTable);
    expect(calls).toBe(0);
    const d = editor.beginTransaction();
    d.execute({ ...addColumn, column: newColumn('column_4') });
    setBeforeAutoCommit(editor, () => calls++);
    editor.release();
    expect(calls).toBe(0);
  });
});

describe('EditTransaction 공개 키', () => {
  it('손잡이 객체의 키는 정확히 open·execute·commit·cancel이다', () => {
    const { editor } = mount();
    const t = editor.beginTransaction();
    expect(Object.keys(t).sort()).toEqual(['cancel', 'commit', 'execute', 'open']);
  });
});
