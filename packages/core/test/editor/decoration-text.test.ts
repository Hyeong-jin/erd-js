// AC-PLG2-013 (SPEC-PLUGIN-002 REQ-PLG2-013, design.md §6.3): 장식 글은 getHoverInfo 컬럼 꼴의 notes(플러그인 id 차례, 글이 있을 때만)와
// 단독 선택 설명 끝 ". 장식: a; b"로 읽힌다. 글이 없는 요소는 지금과 같다. 공개 메서드·알림 수는 그대로다(40/12).
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { describeSelectionText } from '../../src/editor/api-overlay.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

type Ctx = { ui: { decorate(list: readonly unknown[]): void } };

const note = (id: string, text: string, kind: 'column' | 'table' = 'column') => ({
  target: { kind, id },
  kind: 'badge',
  token: 'info',
  text,
});

async function setup() {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const plugin = (id: string, list: unknown[]) => ({
    manifest: manifestOf(id, ['decoration'], { parts: { web: 'web.mjs' } }),
    module: {},
    web: {
      attach(c: Ctx) {
        c.ui.decorate(list);
      },
    },
  });
  const runtime = await createPluginRuntime({
    web: true,
    // 싣는 차례와 상관없이 플러그인 id 차례(a.test → b.test)로 합친다
    plugins: [
      plugin('b.test', [note('c1', 'B')]),
      plugin('a.test', [note('c1', 'A'), note('T1', 'T', 'table')]),
    ],
  });
  runtime.attach(editor);
  return { editor, internals: internals as EditorInternals };
}

describe('장식 글 — AC-PLG2-013', () => {
  it('getHoverInfo: 장식한 컬럼은 notes가 플러그인 id 차례, 장식 없는 컬럼은 notes 키가 없다', async () => {
    const { editor } = await setup();
    const c1 = editor.getHoverInfo('c1');
    expect(c1?.kind === 'column' ? c1.notes : undefined).toEqual(['A', 'B']);
    expect(editor.getHoverInfo('c2')).not.toHaveProperty('notes');
  });

  it('describeSelection: 단독 선택에 글이 있으면 ". 장식: a; b"를 붙이고, 없으면 그대로다', async () => {
    const { editor, internals } = await setup();
    const schema = keyboardSchema();
    internals.interaction.select([{ kind: 'column', id: 'c1', tableId: 'T1' }]);
    const c1 = describeSelectionText(schema, [{ kind: 'column', id: 'c1', tableId: 'T1' }]);
    expect(editor.describeSelection()).toBe(`${c1}. 장식: A; B`);
    internals.interaction.select([{ kind: 'table', id: 'T1' }]);
    expect(editor.describeSelection()).toMatch(/\. 장식: T$/);
    internals.interaction.select([{ kind: 'column', id: 'c2', tableId: 'T1' }]);
    expect(editor.describeSelection()).toBe(
      describeSelectionText(schema, [{ kind: 'column', id: 'c2', tableId: 'T1' }]),
    );
  });

  it('describeSelectionText는 notes 인자가 없거나 글이 없으면 지금 문장과 같고, 여럿 선택에는 붙이지 않는다', () => {
    const schema = keyboardSchema();
    const one = [{ kind: 'column', id: 'c1', tableId: 'T1' }] as const;
    const base = describeSelectionText(schema, one);
    expect(describeSelectionText(schema, one, () => [])).toBe(base);
    expect(describeSelectionText(schema, one, () => ['x', 'y'])).toBe(`${base}. 장식: x; y`);
    const two = [...one, { kind: 'column', id: 'c2', tableId: 'T1' }] as const;
    expect(describeSelectionText(schema, two, () => ['x'])).toBe(
      describeSelectionText(schema, two),
    );
  });
});
