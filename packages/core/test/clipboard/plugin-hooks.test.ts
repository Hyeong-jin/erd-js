import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readClipboardFragment } from '../../src/clipboard/index.js';
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { serializeErd } from '../../src/formats/erd/serialize.js';
import type { Command } from '../../src/model/commands/types.js';
import type { JsonValue, Schema } from '../../src/model/types.js';
import { attachClipboardPlugins, type ClipboardPlugin } from '../../src/plugins/clipboard.js';
import { parseErd as parseOld } from '../formats/fixtures/parse-e9c0fbf/parse.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// AC-PLG-014 (SPEC-PLUGIN-001 REQ-PLG-014, design.md §5.3·§6.1)

const EMPTY: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
const sha = (value: string): string => createHash('sha256').update(value).digest('hex');
/** 기준 커밋 50976b0(엔진 변경 전)에서 잰 sha256: keyboardSchema의 T1·T2 복사 → 빈 문서 (100, 50)에 붙여넣기 */
const BASE = {
  text: 'ef552c2ba799f538c58bd25842ef87497225eb1b4982e1e5d4920477e43e9824',
  json: '0079cf2c2b57cda49ad5bb567f339b0ebeeb9488657fa7083e6542ef986b4d6b',
  commands: '6546bdff258f3895f6ea3a187c0c511466fbf8ec728f5dc7aadbb9d074e88902',
};

function mount(schema: Schema) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const inner = internals as EditorInternals;
  const store = inner.store;
  const executed: Command[] = [];
  const execute = store.execute;
  store.execute = (command) => {
    executed.push(command);
    return execute(command);
  };
  const select = (...ids: string[]): void => {
    inner.interaction.selection.replace(ids.map((id) => ({ kind: 'table' as const, id })));
  };
  return { editor, store, executed, select, interaction: inner.interaction };
}

describe('훅 없음: 기준 커밋과 바이트까지 같음', () => {
  it('조각 text·json과 붙여넣기 명령이 기준 커밋(50976b0) 결과와 같다', () => {
    const source = mount(keyboardSchema());
    source.select('T1', 'T2');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    const target = mount(EMPTY);
    const pasted = target.editor.paste(copied.text, { x: 100, y: 50 });
    expect(pasted.ok).toBe(true);
    expect(target.executed).toHaveLength(1);
    expect({
      text: sha(copied.text),
      json: sha(copied.json),
      commands: sha(JSON.stringify(target.executed)),
    }).toEqual(BASE);
    source.editor.release();
    target.editor.release();
  });

  it('훅을 붙였다가 떼면 다시 바이트까지 같다', () => {
    const source = mount(keyboardSchema());
    const detach = attachClipboardPlugins(source.editor, [marker('p')], () => {});
    detach();
    source.select('T1', 'T2');
    const copied = source.editor.copySelection();
    expect(copied && { text: sha(copied.text), json: sha(copied.json) }).toEqual({
      text: BASE.text,
      json: BASE.json,
    });
    source.editor.release();
  });
});

/** 복사 훅이 `{ marker: 1 }`(또는 받은 값)을 싣고 붙여넣기 훅이 받은 값을 문서 데이터로 쓰는 플러그인 */
function marker(id: string, value: JsonValue = { marker: 1 }): ClipboardPlugin {
  return {
    id,
    version: 1,
    hooks: {
      copy: () => value,
      paste: (_schema, payload) => [{ scope: 'document', value: payload }],
    },
  };
}

const pluginsOf = (schema: Schema): unknown => schema.meta?.['plugins'];

describe('복사·붙여넣기 훅', () => {
  it('(나) 조각 @meta에 플러그인 값이 실리고, 붙인 뒤 문서 데이터가 생기며 되돌리기 한 번에 함께 사라진다', () => {
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [marker('p')], () => {});
    source.select('T1', 'T2');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    expect(copied.text.split('\n').filter((line) => line.startsWith('@meta'))).toHaveLength(1);
    const envelope = JSON.parse(copied.json) as { schema: { meta: Record<string, unknown> } };
    expect(envelope.schema.meta).toEqual({ plugins: { p: { version: 1, value: { marker: 1 } } } });
    const read = readClipboardFragment(copied.text);
    expect(read.ok && pluginsOf(read.fragment.schema)).toEqual({
      p: { version: 1, value: { marker: 1 } },
    });
    // 옛 빌드 파서로 읽어도 오류가 없다
    expect(parseOld(copied.text).errors).toEqual([]);

    const target = mount(EMPTY);
    attachClipboardPlugins(target.editor, [marker('p')], () => {});
    const pasted = target.editor.paste(copied.text, { x: 0, y: 0 });
    expect(pasted.ok).toBe(true);
    expect(target.executed).toHaveLength(1);
    const after = target.store.getSchema();
    expect(after.tables).toHaveLength(2);
    expect(pluginsOf(after)).toEqual({ p: { version: 1, value: { marker: 1 } } });
    expect(target.editor.undo()).toBe(true);
    const undone = target.store.getSchema();
    expect(undone.tables).toHaveLength(0);
    expect(undone.meta).toBeUndefined();
    expect(target.editor.undo()).toBe(false);
    source.editor.release();
    target.editor.release();
  });

  it('(다) 두 플러그인의 쓰기는 updateSchema 하나로 합쳐지고 호스트 키는 남는다', () => {
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [marker('p2', 2), marker('p1', 1)], () => {});
    source.select('T1', 'T2');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');

    const target = mount({ ...EMPTY, meta: { author: 'me' } });
    attachClipboardPlugins(target.editor, [marker('p1'), marker('p2')], () => {});
    expect(target.editor.paste(copied.text, { x: 0, y: 0 }).ok).toBe(true);
    const batch = target.executed[0] as Extract<Command, { type: 'batch' }>;
    const flat = (c: Command): Command[] => (c.type === 'batch' ? c.commands.flatMap(flat) : [c]);
    expect(flat(batch).filter((c) => c.type === 'updateSchema')).toHaveLength(1);
    const meta = target.store.getSchema().meta;
    expect(meta?.['author']).toBe('me');
    expect(pluginsOf(target.store.getSchema())).toEqual({
      p1: { version: 1, value: 1 },
      p2: { version: 1, value: 2 },
    });
    expect(target.editor.undo()).toBe(true);
    const undone = target.store.getSchema();
    expect(undone.tables).toHaveLength(0);
    expect(undone.meta).toEqual({ author: 'me' });
    source.editor.release();
    target.editor.release();
  });

  it('(라) 복사 훅이 던지면 null, 붙여넣기 훅이 던지면 REJECTED이고 문서·기록 그대로. 던진 플러그인은 떼어진다', () => {
    const failures: { pluginId: string; code: string }[] = [];
    const record = (pluginId: string): void => {
      failures.push({ pluginId, code: 'clipboard-hook-threw' });
    };
    const copyThrows: ClipboardPlugin = {
      id: 'copy-bad',
      version: 1,
      hooks: {
        copy: () => {
          throw new Error('copy boom');
        },
      },
    };
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [marker('p'), copyThrows], record);
    source.select('T1', 'T2');
    expect(source.editor.copySelection()).toBeNull();
    // 던진 플러그인은 떼어졌으므로 다음 복사는 된다(남은 플러그인 값만 실림)
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    expect(JSON.parse(copied.json).schema.meta).toEqual({
      plugins: { p: { version: 1, value: { marker: 1 } } },
    });

    // 조각에 실린 p의 값을 받는 붙여넣기 훅이 던진다
    const pasteThrows: ClipboardPlugin = {
      id: 'p',
      version: 1,
      hooks: {
        paste: () => {
          throw new Error('paste boom');
        },
      },
    };
    const target = mount(EMPTY);
    attachClipboardPlugins(target.editor, [pasteThrows], record);
    const before = target.store.getSchema();
    const rejected = target.editor.paste(copied.text, { x: 0, y: 0 });
    expect(rejected).toMatchObject({ ok: false, reason: { code: 'REJECTED' } });
    expect(target.store.getSchema()).toBe(before);
    expect(target.editor.undo()).toBe(false);
    expect(failures).toEqual([
      { pluginId: 'copy-bad', code: 'clipboard-hook-threw' },
      { pluginId: 'p', code: 'clipboard-hook-threw' },
    ]);
    // 다시 붙이면 성공한다
    expect(target.editor.paste(copied.text, { x: 0, y: 0 }).ok).toBe(true);
    source.editor.release();
    target.editor.release();
  });

  it('공개 API와 사용자 붙여넣기(controller) 두 길 모두 훅을 쓴다', () => {
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [marker('p')], () => {});
    source.select('T1');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    const target = mount(EMPTY);
    attachClipboardPlugins(target.editor, [marker('p')], () => {});
    target.interaction.paste(copied.text);
    expect(pluginsOf(target.store.getSchema())).toEqual({
      p: { version: 1, value: { marker: 1 } },
    });
    source.editor.release();
    target.editor.release();
  });

  it('값을 싣지 않은 플러그인·남의 값·잘못된 항목은 건너뛰고, 실을 것이 없으면 @meta가 없다', () => {
    const silent: ClipboardPlugin = { id: 's', version: 1, hooks: { copy: () => undefined } };
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [silent], () => {});
    source.select('T1', 'T2');
    const copied = source.editor.copySelection();
    expect(copied && sha(copied.text)).toBe(BASE.text);
    // 다른 플러그인 값만 든 조각, plugins가 객체가 아닌 조각: 붙여넣기 훅을 부르지 않는다
    let calls = 0;
    const counting: ClipboardPlugin = {
      id: 'c',
      version: 1,
      hooks: {
        paste: () => {
          calls++;
          return [];
        },
      },
    };
    for (const meta of [
      { plugins: { other: { version: 1, value: 1 } } },
      { plugins: 'x' },
      { plugins: { c: 'not-entry' } },
    ]) {
      const target = mount(EMPTY);
      attachClipboardPlugins(target.editor, [counting], () => {});
      const text = serializeErd({ ...keyboardSchema(), meta: meta as Record<string, JsonValue> });
      expect(target.editor.paste(text, { x: 0, y: 0 }).ok).toBe(true);
      target.editor.release();
    }
    expect(calls).toBe(0);
    source.editor.release();
  });

  it('붙여넣기 쓰기가 거절되면(data-target-missing) 붙여넣기 전체가 REJECTED', () => {
    const source = mount(keyboardSchema());
    attachClipboardPlugins(source.editor, [marker('p')], () => {});
    source.select('T1');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    const bad: ClipboardPlugin = {
      id: 'p',
      version: 1,
      hooks: { paste: () => [{ scope: 'table', id: 'missing', value: 1 }] },
    };
    const target = mount(EMPTY);
    attachClipboardPlugins(target.editor, [bad], () => {});
    expect(target.editor.paste(copied.text, { x: 0, y: 0 })).toMatchObject({
      ok: false,
      reason: { code: 'REJECTED' },
    });
    expect(target.store.getSchema().tables).toHaveLength(0);
    source.editor.release();
    target.editor.release();
  });

  it('createErd로 만들지 않은 편집기 객체는 받지 않는다', () => {
    expect(() => attachClipboardPlugins({} as ErdEditor, [], () => {})).toThrow(TypeError);
  });
});
