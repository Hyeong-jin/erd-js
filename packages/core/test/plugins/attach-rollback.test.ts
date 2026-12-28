import { describe, expect, it } from 'vitest';
import { pluginHost } from '../../src/editor/plugin-host.js';
import type { Command } from '../../src/model/commands/types.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf, mountEditor } from './runtime-support.js';

// AC-PLG-017 (SPEC-PLUGIN-001 REQ-PLG-017, design.md §6 3단계): 붙이기 도중 던지면 그 플러그인이 그 붙이기에서 등록한 것
// (복사 훅, 처리기 둘)을 등록 거꾸로 모두 되돌리고 attach-threw를 남긴다. 다른 플러그인과 편집기는 그대로 돈다.

const HOST: Command = { type: 'updateTable', tableId: 'T1', set: { comment: 'host' } };

type Ctx = { on(name: string, fn: () => void): () => void };

describe('붙이기 실패 되돌리기 — AC-PLG-017', () => {
  it('던진 플러그인의 처리기 둘은 0회, 복사 훅은 조각에 없고, 정상 플러그인 처리기는 1회, 명령은 성공한다', async () => {
    const calls = { bad: 0, good: 0 };
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('bad', ['clipboard']),
          module: {
            contribute: () => ({ clipboard: { copy: () => 'bad-copy' } }),
            attach(context: Ctx) {
              context.on('change', () => void calls.bad++);
              context.on('change', () => void calls.bad++);
              throw new Error('attach failed');
            },
          },
        },
        {
          manifest: manifestOf('good'),
          module: {
            attach: (context: Ctx) => {
              context.on('change', () => void calls.good++);
            },
          },
        },
      ],
    });
    const { editor, internals } = mountEditor();
    runtime.attach(editor);
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['bad', 'attach-threw'],
    ]);
    expect(runtime.failures()[0]?.reason.message).toContain('attach failed');
    expect(editor.execute(HOST).ok).toBe(true);
    expect(calls).toEqual({ bad: 0, good: 1 });
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    const copied = editor.copySelection();
    expect(copied).not.toBeNull();
    expect(copied?.text).not.toContain('bad-copy');
    expect(copied?.text).not.toContain('plugins');
    editor.release();
  });

  it('되돌리기는 등록의 거꾸로 차례(처리기 둘 → 복사 훅)이고, 앞서 돌려받은 해제 함수를 다시 불러도 안전하다', async () => {
    const order: string[] = [];
    let offs: (() => void)[] = [];
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('ordered', ['clipboard']),
          module: {
            contribute: () => ({ clipboard: { copy: () => 1 } }),
            attach(context: Ctx) {
              offs = [context.on('change', () => {}), context.on('selectionchange', () => {})];
              throw new Error('late failure');
            },
          },
        },
      ],
    });
    const { editor } = mountEditor();
    // 기록으로 되돌리기 차례를 본다: 편집기 on의 해제와 곁길의 훅 두기를 감싼다
    const realOn = editor.on.bind(editor);
    editor.on = ((type: string, fn: never) => {
      order.push(`on ${type}`);
      const off = realOn(type as never, fn);
      return () => {
        order.push(`off ${type}`);
        off();
      };
    }) as typeof editor.on;
    const host = pluginHost(editor);
    const realSet = host?.setClipboardHooks.bind(host);
    if (host && realSet) {
      host.setClipboardHooks = (hooks) => {
        order.push(hooks === null ? 'hooks cleared' : 'hooks set');
        realSet(hooks);
      };
    }
    runtime.attach(editor);
    expect(order).toEqual([
      'hooks set',
      'on change',
      'on selectionchange',
      'off selectionchange',
      'off change',
      'hooks cleared',
    ]);
    for (const off of offs) off();
    expect(order).toHaveLength(6);
    editor.release();
  });

  it('정상 플러그인의 반환 정리 함수는 떼기에서 거꾸로 불린다', async () => {
    const order: string[] = [];
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('cleanups'),
          module: {
            attach: () => [() => order.push('cleanup 1'), () => order.push('cleanup 2')],
          },
        },
      ],
    });
    const { editor } = mountEditor();
    runtime.attach(editor)();
    expect(order).toEqual(['cleanup 2', 'cleanup 1']);
    editor.release();
  });

  it('정리 함수가 던져도 나머지 정리는 모두 불린다', async () => {
    const order: string[] = [];
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('messy'),
          module: {
            attach: () => [
              () => order.push('first'),
              () => {
                throw new Error('cleanup threw');
              },
              () => order.push('third'),
            ],
          },
        },
        { manifest: manifestOf('single'), module: { attach: () => () => order.push('single') } },
      ],
    });
    const { editor } = mountEditor();
    runtime.attach(editor)();
    expect(order).toEqual(['single', 'third', 'first']);
    editor.release();
  });
});
