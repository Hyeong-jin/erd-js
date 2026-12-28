import { describe, expect, it } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf, mountEditor } from './runtime-support.js';

// AC-PLG-016 (SPEC-PLUGIN-001 REQ-PLG-016, design.md §6·S-25): 찾기·검사 → contribute(런타임마다 한 번) → attach(편집기마다).
// 붙이기 context에는 DOM·저장소·편집기 객체가 없다. 상태 저장소는 떼고 다시 붙여도 남는다. 편집기 없는 런타임은 attach를 부르지 않는다.
// 가장자리(acceptance.md §2 표): duplicate-id, requires-missing(optional이면 실림), undeclared-slot, contribute-threw, skip.

/** 차례를 기록하는 폴더 하나(메모리 호스트). 선언 파일을 읽을 때 'validate'를 남긴다 */
function recordingPlugin(log: string[]) {
  const module = {
    contribute(context: { state: { set(k: string, v: unknown): void } }) {
      log.push('contribute');
      context.state.set('count', 0);
      return {};
    },
    attach(context: {
      state: { get(k: string): unknown; set(k: string, v: unknown): void };
      on(name: string, fn: () => void): () => void;
    }) {
      const count = (context.state.get('count') as number) + 1;
      context.state.set('count', count);
      log.push(`attach(${count})`);
    },
  };
  const host = {
    readText: async (path: string): Promise<string> => {
      if (path.endsWith('erd-plugin.json')) {
        log.push('validate');
        return JSON.stringify(manifestOf('rec'));
      }
      return 'export {};';
    },
    importModule: async (): Promise<unknown> => module,
  };
  return host;
}

const EDITOR_CONTEXT_KEYS = [
  'apiVersion',
  'data',
  'execute',
  'find',
  'logicalTypes',
  'on',
  'pluginId',
  'schema',
  'state',
];

describe('세 단계 — AC-PLG-016', () => {
  it('validate → contribute → attach(1) → attach(2), contribute는 한 번, 뗐다 붙여도 상태 저장소가 남는다', async () => {
    const log: string[] = [];
    const runtime = await createPluginRuntime({
      plugins: [{ folder: 'rec' }],
      host: recordingPlugin(log),
    });
    const a = mountEditor();
    const b = mountEditor();
    const detachA = runtime.attach(a.editor);
    runtime.attach(b.editor);
    expect(log).toEqual(['validate', 'contribute', 'attach(1)', 'attach(2)']);
    detachA();
    runtime.attach(a.editor);
    expect(log).toEqual(['validate', 'contribute', 'attach(1)', 'attach(2)', 'attach(3)']);
    expect(runtime.plugins.map((p) => [p.id, p.source, p.reviewed])).toEqual([
      ['rec', 'local', false],
    ]);
    a.editor.release();
    b.editor.release();
  });

  it('붙이기 context의 키 목록은 고정이고 DOM 노드·저장소·편집기 객체가 없다', async () => {
    let seen: Record<string, unknown> | undefined;
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('keys'),
          module: {
            attach(context: Record<string, unknown>) {
              seen = context;
            },
          },
        },
      ],
    });
    const { editor, internals } = mountEditor();
    runtime.attach(editor);
    expect(Object.keys(seen ?? {}).sort()).toEqual(EDITOR_CONTEXT_KEYS);
    const values = Object.values(seen ?? {});
    expect(values).not.toContain(editor);
    expect(values).not.toContain(internals.store);
    expect(seen?.['apiVersion']).toBe('0.1.0');
    expect((seen?.['logicalTypes'] as readonly string[]).length).toBe(17);
    editor.release();
  });

  it('같은 편집기에 두 번 붙이면 같은 떼기 함수를 돌려주고 attach는 한 번이다', async () => {
    let calls = 0;
    const runtime = await createPluginRuntime({
      plugins: [{ manifest: manifestOf('once'), module: { attach: () => void calls++ } }],
    });
    const { editor } = mountEditor();
    const detach = runtime.attach(editor);
    expect(runtime.attach(editor)).toBe(detach);
    expect(calls).toBe(1);
    detach();
    detach();
    editor.release();
  });

  it('편집기 없는 런타임은 attach를 부르지 않는다(기여만)', async () => {
    const log: string[] = [];
    await createPluginRuntime({ plugins: [{ folder: 'rec' }], host: recordingPlugin(log) });
    expect(log).toEqual(['validate', 'contribute']);
  });
});

describe('찾기·검사·기여의 가장자리 — AC-PLG-016', () => {
  it('같은 id 둘은 둘째를 duplicate-id로 거절한다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        { manifest: manifestOf('dup'), module: {} },
        { manifest: manifestOf('dup'), module: {} },
      ],
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['dup']);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['dup', 'duplicate-id'],
    ]);
  });

  it('requires의 필수 플러그인이 없거나 판이 맞지 않으면 requires-missing, optional이면 실린다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        { manifest: manifestOf('needs', [], { requires: [{ id: 'absent' }] }), module: {} },
        {
          manifest: manifestOf('old', [], { requires: [{ id: 'base', version: '^2.0.0' }] }),
          module: {},
        },
        {
          manifest: manifestOf('soft', [], { requires: [{ id: 'absent', optional: true }] }),
          module: {},
        },
        {
          manifest: manifestOf('fits', [], { requires: [{ id: 'base', version: '^1.0.0' }] }),
          module: {},
        },
        { manifest: manifestOf('base'), module: {} },
      ],
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['base', 'fits', 'soft']);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['needs', 'requires-missing'],
      ['old', 'requires-missing'],
    ]);
  });

  it('contribute가 선언하지 않은 자리를 돌려주면 undeclared-slot, 그 플러그인 기여 없음', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        { manifest: manifestOf('sneaky'), module: { contribute: () => ({ checks: () => [] }) } },
        { manifest: manifestOf('weird'), module: { contribute: () => ({ unknown: 1 }) } },
      ],
    });
    expect(runtime.plugins).toEqual([]);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['sneaky', 'undeclared-slot'],
      ['weird', 'undeclared-slot'],
    ]);
    expect(runtime.runChecks({ tables: [], relationships: [] } as never).findings).toEqual([]);
  });

  it('contribute가 던지거나 객체가 아닌 값을 돌려주면 contribute-threw이고 실패 목록에 남는다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('boom'),
          module: {
            contribute: () => {
              throw new Error('bad');
            },
          },
        },
        { manifest: manifestOf('odd'), module: { contribute: () => 42 } },
        { manifest: manifestOf('fine'), module: { contribute: () => undefined } },
      ],
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['fine']);
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['boom', 'contribute-threw'],
      ['odd', 'contribute-threw'],
    ]);
  });

  it('모듈 모양이 틀리면(contribute·attach가 함수가 아님) import-failed', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        { manifest: manifestOf('shape'), module: { contribute: 'nope' } },
        { manifest: manifestOf('none'), module: null },
      ],
    });
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['none', 'import-failed'],
      ['shape', 'import-failed'],
    ]);
  });

  it('선언 파일이 틀리면 위반 목록과 함께 거절, 폴더인데 호스트가 없으면 manifest-json', async () => {
    const runtime = await createPluginRuntime({
      plugins: [{ manifest: { id: 'BAD' }, module: {} }, { folder: 'x' }],
    });
    expect(runtime.rejected.map((r) => [r.pluginId, r.source, r.reason.code])).toEqual([
      [undefined, 'code', 'manifest-field'],
      [undefined, 'local', 'manifest-json'],
    ]);
    expect(runtime.rejected[0]?.violations.length).toBeGreaterThan(1);
  });

  it('skip에 든 플러그인은 skipped-failed로 싣지 않고 불러오지도 않는다', async () => {
    let imported = 0;
    const runtime = await createPluginRuntime({
      plugins: [{ folder: 'skipme' }],
      host: {
        readText: async (path) =>
          path.endsWith('erd-plugin.json') ? JSON.stringify(manifestOf('skipme')) : '',
        importModule: async () => {
          imported++;
          return {};
        },
      },
      skip: [{ pluginId: 'skipme', reason: { code: 'handler-threw', message: 'x' } }],
    });
    expect(imported).toBe(0);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['skipme', 'skipped-failed'],
    ]);
  });

  it('exportsOf는 실린 플러그인의 공개 기능, 없으면 undefined', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('ex', ['data']),
          module: { contribute: () => ({ exports: { a: 1 } }) },
        },
      ],
    });
    expect(runtime.exportsOf('ex')).toEqual({ a: 1 });
    expect(runtime.exportsOf('nobody')).toBeUndefined();
  });
});
