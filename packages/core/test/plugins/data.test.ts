// AC-PLG-005(REQ-PLG-005·007): 플러그인 데이터 이름 공간과 합쳐 쓰기(design.md §4, S-21).
// 쓰기는 자기 키만 바꾸는 `batch` 하나이고, 한 번 부름 안의 같은 대상 쓰기는 대상마다 명령 하나로 합친다.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Command, Schema } from '../../src/model/index.js';
import { pluginDataCommands } from '../../src/plugins/index.js';
import { readPluginData } from '../../src/plugins/data.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

/** 호스트 키 `author`와 플러그인 `a`의 데이터가 있는 문서 */
function base(): Schema {
  const s = schema(
    [
      table('member', [
        column('member', 'id', 'INT', {
          primaryKey: true,
          nullable: false,
          extra: { x: 1, plugins: { a: { version: 1, value: 'col-a' } } },
        }),
      ]),
      table('orders', [column('orders', 'member_id', 'INT')]),
    ],
    [rel('member', ['member.id'], 'orders', ['orders.member_id'])],
  );
  return { ...s, meta: { author: 'kim', plugins: { a: { version: 1, value: { doc: 'a' } } } } };
}

/** 명령 하나를 꺼낸다(성공이 아니면 시험 실패) */
function commandOf(result: ReturnType<typeof pluginDataCommands>): Command {
  if (!result.ok) throw new Error(`expected ok, got ${result.reason.code}`);
  return result.command;
}

/** batch 안 명령 종류 목록 */
function typesOf(command: Command): string[] {
  if (command.type !== 'batch') return [command.type];
  return command.commands.map((c) => c.type);
}

describe('AC-PLG-005 이름 공간과 합쳐 쓰기', () => {
  it('플러그인 b가 문서와 컬럼에 쓰면 batch 하나, 다른 키는 그대로, 되돌리기 한 번이면 원래대로', () => {
    const before = base();
    const store = createStore(before);
    const command = commandOf(
      pluginDataCommands(
        before,
        [
          { pluginId: 'b', scope: 'document', value: { doc: 'b' } },
          { pluginId: 'b', scope: 'column', id: 'member.id', value: 'col-b' },
        ],
        { b: 1 },
      ),
    );
    expect(command.type).toBe('batch');
    expect(store.execute(command).ok).toBe(true);
    const after = store.getSchema();
    expect(after.meta?.['author']).toBe('kim');
    expect(after.meta?.['plugins']).toEqual({
      a: { version: 1, value: { doc: 'a' } },
      b: { version: 1, value: { doc: 'b' } },
    });
    const col = after.tables[0]?.columns[0];
    expect(col?.extra).toEqual({
      x: 1,
      plugins: { a: { version: 1, value: 'col-a' }, b: { version: 1, value: 'col-b' } },
    });
    // 엔진 필드는 그대로
    expect({ ...col, extra: undefined }).toEqual({
      ...before.tables[0]?.columns[0],
      extra: undefined,
    });
    store.undo();
    expect(store.getSchema()).toEqual(before);
  });

  it('쓰기 목록 하나에 c·d가 같은 컬럼과 문서에 쓰면 updateColumn·updateSchema가 하나씩, set도 같은 명령에 든다', () => {
    const before = base();
    const store = createStore(before);
    const command = commandOf(
      pluginDataCommands(
        before,
        [
          {
            pluginId: 'd',
            scope: 'column',
            id: 'member.id',
            value: 'col-d',
            set: { dataType: 'VARCHAR', length: 20 },
          },
          { pluginId: 'c', scope: 'column', id: 'member.id', value: 'col-c' },
          { pluginId: 'd', scope: 'document', value: 'doc-d' },
          { pluginId: 'c', scope: 'document', value: 'doc-c' },
        ],
        { c: 1, d: 2 },
      ),
    );
    expect(typesOf(command).sort()).toEqual(['updateColumn', 'updateSchema']);
    expect(store.execute(command).ok).toBe(true);
    const after = store.getSchema();
    const plugins = after.meta?.['plugins'] as Record<string, unknown>;
    expect(plugins['c']).toEqual({ version: 1, value: 'doc-c' });
    expect(plugins['d']).toEqual({ version: 2, value: 'doc-d' });
    expect(plugins['a']).toEqual({ version: 1, value: { doc: 'a' } });
    const col = after.tables[0]?.columns[0];
    expect(col?.dataType).toBe('VARCHAR');
    expect(col?.length).toBe(20);
    expect(col?.extra?.['plugins']).toEqual({
      a: { version: 1, value: 'col-a' },
      c: { version: 1, value: 'col-c' },
      d: { version: 2, value: 'col-d' },
    });
  });

  it('set에 extra나 meta를 넣은 쓰기는 data-engine-key로 거절한다', () => {
    for (const set of [{ extra: {} }, { meta: {} }]) {
      const result = pluginDataCommands(base(), [
        { pluginId: 'b', scope: 'column', id: 'member.id', value: 1, set },
      ]);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason.code).toBe('data-engine-key');
    }
  });

  it('대상 요소가 없으면 명령 없이 data-target-missing', () => {
    for (const write of [
      { pluginId: 'b', scope: 'column', id: 'nope', value: 1 },
      { pluginId: 'b', scope: 'table', id: 'nope', value: 1 },
      { pluginId: 'b', scope: 'relationship', id: 'nope', value: 1 },
      { pluginId: 'b', scope: 'table', value: 1 },
    ] as const) {
      const result = pluginDataCommands(base(), [write]);
      expect(result).toMatchObject({ ok: false, reason: { code: 'data-target-missing' } });
    }
  });

  it('meta가 없는 문서에 처음 쓰면 meta.plugins.<id>만 생긴다(테이블·관계도 같은 규칙)', () => {
    const plain = schema(
      [table('t', [column('t', 'id', 'INT')]), table('u', [column('u', 'tid', 'INT')])],
      [rel('t', ['t.id'], 'u', ['u.tid'])],
    );
    const store = createStore(plain);
    const relId = plain.relationships[0]?.id ?? '';
    const command = commandOf(
      pluginDataCommands(plain, [
        { pluginId: 'p', scope: 'table', id: 't', value: [1] },
        { pluginId: 'p', scope: 'relationship', id: relId, value: true },
      ]),
    );
    expect(store.execute(command).ok).toBe(true);
    const after = store.getSchema();
    expect(after.meta).toEqual({ plugins: { p: { version: 1 } } });
    expect(after.tables[0]?.extra).toEqual({ plugins: { p: { version: 1, value: [1] } } });
    expect(after.relationships[0]?.extra).toEqual({ plugins: { p: { version: 1, value: true } } });
  });

  it('value 없는 항목은 플러그인 키를 바꾸지 않고 set만 보탠다. 같은 엔진 필드는 뒤 항목이 남는다', () => {
    const before = base();
    const store = createStore(before);
    const command = commandOf(
      pluginDataCommands(before, [
        { pluginId: 'b', scope: 'column', id: 'member.id', set: { comment: 'one' } },
        { pluginId: 'b', scope: 'column', id: 'member.id', set: { comment: 'two' } },
      ]),
    );
    expect(typesOf(command)).toEqual(['updateColumn']);
    expect(store.execute(command).ok).toBe(true);
    const col = store.getSchema().tables[0]?.columns[0];
    expect(col?.comment).toBe('two');
    expect(col?.extra).toEqual(before.tables[0]?.columns[0]?.extra);
    expect(store.getSchema().meta).toEqual(before.meta);
  });

  it('빈 쓰기 목록은 빈 batch', () => {
    expect(pluginDataCommands(base(), [])).toEqual({
      ok: true,
      command: { type: 'batch', commands: [] },
    });
  });

  it('plugins 값이 객체가 아니면 읽기는 값 없음, 쓰기는 새 이름 공간으로 바꾼다', () => {
    const odd: Schema = { ...base(), meta: { author: 'kim', plugins: 3 } };
    const plugin = { id: 'a', version: 1 };
    expect(readPluginData(odd, plugin, 'document')).toEqual({
      ok: true,
      value: undefined,
      readOnly: false,
    });
    const store = createStore(odd);
    expect(
      store.execute(
        commandOf(pluginDataCommands(odd, [{ pluginId: 'a', scope: 'document', value: 1 }])),
      ).ok,
    ).toBe(true);
    expect(store.getSchema().meta).toEqual({
      author: 'kim',
      plugins: { a: { version: 1, value: 1 } },
    });
  });

  it('읽기: 테이블·컬럼·관계·문서의 자기 값, 없는 요소는 data-target-missing', () => {
    const s = base();
    const a = { id: 'a', version: 1 };
    expect(readPluginData(s, a, 'document')).toEqual({
      ok: true,
      value: { doc: 'a' },
      readOnly: false,
    });
    expect(readPluginData(s, a, 'column', 'member.id')).toEqual({
      ok: true,
      value: 'col-a',
      readOnly: false,
    });
    expect(readPluginData(s, a, 'table', 'member')).toEqual({
      ok: true,
      value: undefined,
      readOnly: false,
    });
    expect(readPluginData(s, a, 'relationship', s.relationships[0]?.id)).toEqual({
      ok: true,
      value: undefined,
      readOnly: false,
    });
    expect(readPluginData(s, a, 'column', 'nope')).toMatchObject({
      ok: false,
      reason: { code: 'data-target-missing' },
    });
  });
});
