import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command, ErdEditor } from '@erd-js/core';

type ThemeName = ReturnType<ErdEditor['getTheme']>;

// 읽기 전용 전환은 에디터를 새로 만든다. 시험 환경에는 WebGL2가 없으므로 createErd를 가짜로 바꾼다
const created: { host: HTMLElement; options: object; editor: FakeEditor }[] = [];
vi.mock('@erd-js/core', () => ({
  createErd: (host: HTMLElement, options: object) => {
    const editor = fakeEditor();
    created.push({ host, options, editor });
    return editor;
  },
}));

const { ENGINE_DEMOS, columnTarget, hasSelectedTable } = await import('../src/demos/engine-demos');
const { loadSampleSchema } = await import('../src/demos/sample-schema');

/** SPEC-UI-005 AC-FIT-011: 그룹이 있는 대역 범위(테이블 y 0, 그룹 제목 띠 48). 엔진 API 데모는 내장 UI가 없어 여백 0 */
const BG = { x: 0, y: -48, width: 600, height: 500 };

type FakeEditor = ErdEditor & { readonly commands: Command[]; readonly calls: string[] };

function fakeEditor(selection: string[] = []): FakeEditor {
  const commands: Command[] = [];
  const calls: string[] = [];
  let theme: ThemeName = 'light';
  const record =
    (name: string, result?: unknown) =>
    (...args: unknown[]): unknown => {
      calls.push(`${name}(${args.map((a) => JSON.stringify(a)).join(', ')})`);
      return result;
    };
  return {
    commands,
    calls,
    execute: (command: Command) => {
      commands.push(command);
      return { ok: true };
    },
    getSelection: () => [...selection],
    getTheme: () => theme,
    setTheme: (next: ThemeName) => {
      theme = next;
      calls.push(`setTheme(${next})`);
    },
    setView: record('setView', { ok: true }),
    relayout: record('relayout'),
    serialize: record('serialize', 'erd 1\n'),
    load: record('load', { ok: true, errors: [] }),
    getViewport: () => ({ x: 10, y: 20, zoom: 1.5 }),
    setViewport: record('setViewport'),
    getContentBounds: () => ({ ...BG }),
    getViewInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    release: record('release'),
  } as unknown as FakeEditor;
}

beforeEach(() => {
  created.length = 0;
});

describe('columnTarget', () => {
  it('uses the first selected element that is a table', () => {
    expect(columnTarget(['orders.id', 'product'], ['customer', 'product'], 'customer')).toBe(
      'product',
    );
  });

  it('falls back when nothing selected is a table', () => {
    expect(columnTarget(['orders.id'], ['customer', 'orders'], 'orders')).toBe('orders');
    expect(columnTarget([], ['customer'], 'customer')).toBe('customer');
  });
});

describe('hasSelectedTable', () => {
  it('is true only when a selected element is a table', () => {
    expect(hasSelectedTable(['orders.id', 'product'], ['customer', 'product'])).toBe(true);
    expect(hasSelectedTable(['orders.id'], ['customer', 'orders'])).toBe(false);
    expect(hasSelectedTable([], ['customer'])).toBe(false);
  });
});

describe('Engine API demos (REQ-SITE-005, AC-SITE-005)', () => {
  it('creates an editor without the built-in UI, with the sample schema and system fonts', () => {
    const host = document.createElement('div');
    const editor = ENGINE_DEMOS.create.run(host, 'en');
    expect(created).toHaveLength(1);
    expect(editor).toBe(created[0]?.editor);
    expect(created[0]?.host).toBe(host);
    const options = created[0]?.options as Record<string, unknown>;
    expect(options.ui).toBeUndefined();
    expect(options.fonts).toEqual({ webFonts: [] });
    expect(options.schema).toEqual(loadSampleSchema('en'));
    // AC-FIT-011 (2): 100%로, 그룹 제목 띠를 넣은 내용의 왼쪽 위를 캔버스 안 24 px에서 연다(화면 y 24 ≥ 0)
    expect((editor as FakeEditor).calls).toEqual(['setViewport({"x":-24,"y":-72,"zoom":1})']);
  });

  it('adds a table through one addTable command with a fresh id', () => {
    const editor = fakeEditor();
    ENGINE_DEMOS.addTable.run(editor, 1);
    ENGINE_DEMOS.addTable.run(editor, 2);
    const ids = editor.commands.map((c) => (c.type === 'addTable' ? c.table.id : null));
    expect(ids).toEqual(['note_1', 'note_2']);
    const [first] = editor.commands;
    expect(first?.type === 'addTable' && first.table.position).toBeUndefined();
    expect(first?.type === 'addTable' && first.table.columns[0]?.primaryKey).toBe(true);
  });

  it('adds a column to the selected table, or to the fallback table', () => {
    const selected = fakeEditor(['product']);
    ENGINE_DEMOS.addColumn.run(selected, 1, ['customer', 'product'], 'customer');
    const none = fakeEditor();
    ENGINE_DEMOS.addColumn.run(none, 2, ['customer', 'product'], 'customer');
    const target = (editor: FakeEditor): [string, string] | null => {
      const command = editor.commands[0];
      return command?.type === 'addColumn' ? [command.tableId, command.column.id] : null;
    };
    expect(target(selected)).toEqual(['product', 'product.memo_1']);
    expect(target(none)).toEqual(['customer', 'customer.memo_2']);
  });

  it('switches the theme with setTheme', () => {
    const editor = fakeEditor();
    ENGINE_DEMOS.theme.run(editor, 'dark');
    expect(editor.getTheme()).toBe('dark');
  });

  it('switches the notation with setView', () => {
    const editor = fakeEditor();
    expect(ENGINE_DEMOS.notation.run(editor, 'idef1x')).toEqual({ ok: true });
    expect(editor.calls).toEqual(['setView({"notation":"idef1x"})']);
  });

  it('runs auto-layout for every table, the selection or only the overlaps', () => {
    const editor = fakeEditor();
    ENGINE_DEMOS.layout.run(editor, 'all');
    ENGINE_DEMOS.layout.run(editor, 'selection');
    ENGINE_DEMOS.layout.run(editor, 'overlaps');
    expect(editor.calls).toEqual([
      'relayout("all")',
      'relayout("selection")',
      'relayout("overlaps")',
    ]);
  });

  it('toggles read-only by recreating the editor and carrying over model, view and theme', () => {
    const host = document.createElement('div');
    const before = fakeEditor();
    before.setTheme('dark');
    const after = ENGINE_DEMOS.readOnly.run(before, host, true) as FakeEditor;
    expect(before.calls).toContain('serialize("erd")');
    expect(before.calls.at(-1)).toBe('release()');
    expect(created).toHaveLength(1);
    expect(created[0]?.host).toBe(host);
    expect(created[0]?.options).toEqual({ readOnly: true, theme: 'dark', fonts: { webFonts: [] } });
    expect(after).toBe(created[0]?.editor);
    expect(after.calls).toEqual([
      'load({"format":"erd","text":"erd 1\\n"})',
      'setViewport({"x":10,"y":20,"zoom":1.5})',
    ]);
  });
});
