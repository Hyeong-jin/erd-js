// AC-PLG-006(REQ-PLG-006): 데이터 형식 버전. 옛 판은 읽을 때 이관하고 쓰지 않는다. 새 판은 읽기 전용, 쓰기는 data-newer.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { JsonValue, Schema } from '../../src/model/index.js';
import { pluginDataCommands } from '../../src/plugins/index.js';
import { readPluginData } from '../../src/plugins/data.js';
import { column, schema, table } from '../commands/fixtures.js';

/** 선언 판 2, `{ n }` → `{ count: n }` */
const plugin = {
  id: 'p',
  version: 2,
  migrate: (value: JsonValue, from: number): JsonValue => {
    expect(from).toBe(1);
    return { count: (value as { n: number }).n };
  },
};

/** 문서·컬럼 데이터의 저장 판이 `stored`인 문서 */
function docAt(stored: number, value: JsonValue): Schema {
  const s = schema([
    table('t', [
      column('t', 'id', 'INT', { extra: { plugins: { p: { version: stored, value } } } }),
    ]),
  ]);
  return { ...s, meta: { plugins: { p: { version: stored, value } } } };
}

describe('AC-PLG-006 형식 버전', () => {
  it('판 1은 migrate 결과로 돌려받고 문서는 바뀌지 않는다(쓰기 명령 0개)', () => {
    const s = docAt(1, { n: 3 });
    const store = createStore(s);
    const initial = store.getSchema();
    let commands = 0;
    store.subscribe(() => {
      commands += 1;
    });
    expect(readPluginData(store.getSchema(), plugin, 'document')).toEqual({
      ok: true,
      value: { count: 3 },
      readOnly: false,
    });
    expect(readPluginData(store.getSchema(), plugin, 'column', 't.id')).toEqual({
      ok: true,
      value: { count: 3 },
      readOnly: false,
    });
    expect(commands).toBe(0);
    expect(store.getSchema()).toBe(initial);
  });

  it('판 2는 그대로', () => {
    expect(readPluginData(docAt(2, { count: 5 }), plugin, 'document')).toEqual({
      ok: true,
      value: { count: 5 },
      readOnly: false,
    });
  });

  it('판 3은 readOnly, 쓰기는 data-newer로 거절되고 저장소 판이 그대로', () => {
    const s = docAt(3, { future: true });
    const store = createStore(s);
    const initial = store.getSchema();
    expect(readPluginData(s, plugin, 'document')).toEqual({
      ok: true,
      value: { future: true },
      readOnly: true,
    });
    expect(readPluginData(s, plugin, 'column', 't.id')).toMatchObject({ readOnly: true });
    for (const write of [
      { pluginId: 'p', scope: 'document', value: 1 },
      { pluginId: 'p', scope: 'column', id: 't.id', value: 1 },
    ] as const) {
      const result = pluginDataCommands(s, [write], { p: 2 });
      expect(result).toMatchObject({ ok: false, reason: { code: 'data-newer' } });
    }
    expect(store.getSchema()).toBe(initial);
    expect(
      (store.getSchema().meta?.['plugins'] as Record<string, { version: number }>)['p']?.version,
    ).toBe(3);
  });

  it('migrate가 던지면 그 읽기만 migrate-threw', () => {
    const throwing = {
      id: 'p',
      version: 2,
      migrate: (): JsonValue => {
        throw new Error('boom');
      },
    };
    expect(readPluginData(docAt(1, { n: 1 }), throwing, 'document')).toMatchObject({
      ok: false,
      reason: { code: 'migrate-threw', message: expect.stringContaining('boom') as string },
    });
  });

  it('migrate가 없으면 옛 판 값을 그대로, 값 없는 표시만 있으면 migrate를 부르지 않는다', () => {
    expect(readPluginData(docAt(1, { n: 1 }), { id: 'p', version: 2 }, 'document')).toEqual({
      ok: true,
      value: { n: 1 },
      readOnly: false,
    });
    const markerOnly: Schema = { ...schema([]), meta: { plugins: { p: { version: 1 } } } };
    expect(readPluginData(markerOnly, plugin, 'document')).toEqual({
      ok: true,
      value: undefined,
      readOnly: false,
    });
  });

  it('판이 바르지 않은 항목(객체 아님, 판이 양의 정수 아님)은 값 없음으로 본다', () => {
    for (const entry of [3, { version: 0, value: 1 }, { version: 'x', value: 1 }, null]) {
      const s: Schema = { ...schema([]), meta: { plugins: { p: entry } } };
      expect(readPluginData(s, plugin, 'document')).toEqual({
        ok: true,
        value: undefined,
        readOnly: false,
      });
    }
  });
});
