// AC-PLG-007(REQ-PLG-007): 의존 표시와 빠진 플러그인 경고.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { missingPlugins, pluginDataCommands } from '../../src/plugins/index.js';
import { column, schema, table } from '../commands/fixtures.js';

describe('AC-PLG-007 의존 표시와 경고', () => {
  it('컬럼 데이터만 써도 meta.plugins.p.version이 생긴다', () => {
    const s = schema([table('t', [column('t', 'id', 'INT')])]);
    const store = createStore(s);
    const result = pluginDataCommands(
      s,
      [{ pluginId: 'p', scope: 'column', id: 't.id', value: 1 }],
      {
        p: 4,
      },
    );
    if (!result.ok) throw new Error(result.reason.code);
    expect(store.execute(result.command).ok).toBe(true);
    expect(store.getSchema().meta).toEqual({ plugins: { p: { version: 4 } } });
  });

  it('이미 있는 문서 표시는 그대로 둔다(문서 값의 판을 바꾸지 않음)', () => {
    const s: Schema = {
      ...schema([table('t', [column('t', 'id', 'INT')])]),
      meta: { plugins: { p: { version: 1, value: 'old' } } },
    };
    const result = pluginDataCommands(
      s,
      [{ pluginId: 'p', scope: 'column', id: 't.id', value: 1 }],
      {
        p: 2,
      },
    );
    if (!result.ok) throw new Error(result.reason.code);
    expect(result.command).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'updateColumn',
          tableId: 't',
          columnId: 't.id',
          set: { extra: { plugins: { p: { version: 2, value: 1 } } } },
        },
      ],
    });
  });

  it('빠진 목록은 UTF-16 차례 [c, p]이고 경고 글은 plan.md §I와 바이트까지 같다', () => {
    const s: Schema = {
      ...schema([]),
      meta: { plugins: { p: { version: 1 }, a: { version: 1 }, c: { version: 1 } } },
    };
    expect(missingPlugins(s, ['a'])).toEqual([
      {
        id: 'c',
        message:
          'This document uses plugin c, which is not loaded; output does not include its content.',
      },
      {
        id: 'p',
        message:
          'This document uses plugin p, which is not loaded; output does not include its content.',
      },
    ]);
  });

  it('차례는 로캘이 아닌 코드 단위(대문자·@ 앞섬), 집합도 받는다', () => {
    const s: Schema = {
      ...schema([]),
      meta: { plugins: { b: {}, '@x/y': {}, B: {}, 'a-b': {} } },
    };
    expect(missingPlugins(s, new Set(['b'])).map((m) => m.id)).toEqual(['@x/y', 'B', 'a-b']);
  });

  it('meta·plugins가 없거나 객체가 아니면 빈 목록', () => {
    expect(missingPlugins(schema([]), [])).toEqual([]);
    expect(missingPlugins({ ...schema([]), meta: { plugins: [1] } }, [])).toEqual([]);
  });
});
