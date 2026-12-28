import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { Command } from '../../src/model/commands/types.js';
import type { Schema } from '../../src/model/types.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf, mountEditor } from './runtime-support.js';

// AC-PLG-018 (SPEC-PLUGIN-001 REQ-PLG-018, design.md §6.1·S-9·S-22): 처리기가 던지면 런타임이 잡아 다른 플러그인·호스트 처리기는
// 모두 불리고, 그 플러그인은 그 편집기에서 떼어지고 실패 목록(handler-threw)에 남는다. 점검만 던지면 그 결과만 빠지고(check-threw)
// 떼지 않는다. 실패 목록을 넘겨 다시 만든 런타임은 그 플러그인을 싣지 않는다.

const command = (comment: string): Command => ({
  type: 'updateTable',
  tableId: 'T1',
  set: { comment },
});

type Ctx = { on(name: string, fn: () => void): () => void };

const finding = (id: string) => [{ code: `${id}:ok`, severity: 'info' as const, message: id }];

function pluginsXYZ(calls: Record<string, number>) {
  return [
    {
      manifest: manifestOf('x', ['checks']),
      module: {
        contribute: () => ({ checks: () => finding('x') }),
        attach(context: Ctx) {
          context.on('change', () => {
            calls['x'] = (calls['x'] ?? 0) + 1;
            if (calls['x'] === 2) throw new Error('x broke');
          });
        },
      },
    },
    {
      manifest: manifestOf('y'),
      module: {
        attach(context: Ctx) {
          context.on('change', () => void (calls['y'] = (calls['y'] ?? 0) + 1));
        },
      },
    },
    {
      manifest: manifestOf('z', ['checks']),
      module: {
        contribute: () => ({
          checks: () => {
            throw new Error('z check broke');
          },
        }),
        attach(context: Ctx) {
          context.on('change', () => void (calls['z'] = (calls['z'] ?? 0) + 1));
        },
      },
    },
  ];
}

describe('오류 가두기 — AC-PLG-018', () => {
  it('X가 둘째 change에서 던져도 Y·Z·호스트는 매번 불리고, X는 떼어져 handler-threw, Z는 check-threw만', async () => {
    const calls: Record<string, number> = {};
    const plugins = pluginsXYZ(calls);
    const runtime = await createPluginRuntime({ plugins });
    const { editor, internals } = mountEditor();
    let hostCalls = 0;
    editor.on('change', () => void hostCalls++);
    runtime.attach(editor);

    expect(editor.execute(command('one')).ok).toBe(true);
    expect(editor.execute(command('two')).ok).toBe(true);
    expect(hostCalls).toBe(2);
    expect(calls).toEqual({ x: 2, y: 2, z: 2 });
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['x', 'handler-threw'],
    ]);
    expect(runtime.failures()[0]?.reason.message).toContain('x broke');

    // X의 점검은 계속 결과를 내고, Z는 결과만 빠진다
    const run = runtime.runChecks(internals.store.getSchema());
    expect(run.findings.map((f) => f.code)).toEqual(['x:ok']);
    expect(run.failures.map((f) => [f.pluginId, f.reason.code])).toEqual([['z', 'check-threw']]);

    // 다음 명령: X는 더 불리지 않고, Z는 그대로 불리며 실패 목록에 Z가 없다
    expect(editor.execute(command('three')).ok).toBe(true);
    expect(calls).toEqual({ x: 2, y: 3, z: 3 });
    expect(hostCalls).toBe(3);
    expect(runtime.failures().map((f) => f.pluginId)).toEqual(['x']);

    // 실패 목록을 넘겨 다시 만든 런타임은 X를 싣지 않는다
    const next = await createPluginRuntime({ plugins, skip: runtime.failures() });
    expect(next.plugins.map((p) => p.id)).toEqual(['y', 'z']);
    expect(next.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['x', 'skipped-failed'],
    ]);
    editor.release();
  });

  it('runChecks의 시간 한도는 checkTimeLimitMs를 따른다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('slow', ['checks']),
          module: {
            contribute: () => ({
              checks: () => {
                const end = Date.now() + 15;
                while (Date.now() < end);
                return finding('slow');
              },
            }),
          },
        },
      ],
      checkTimeLimitMs: 1,
    });
    const schema = mountEditor().internals.store.getSchema();
    expect(runtime.runChecks(schema).failures.map((f) => f.reason.code)).toEqual(['check-timeout']);
  });

  it('복사 훅이 던지면 그 편집기에서 떼고 clipboard-hook-threw, 복사는 null이고 다음 복사는 그 플러그인 없이 된다', async () => {
    let handlerCalls = 0;
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('clip', ['clipboard']),
          module: {
            contribute: () => ({
              clipboard: {
                copy: () => {
                  throw new Error('copy broke');
                },
              },
            }),
            attach(context: Ctx) {
              context.on('change', () => void handlerCalls++);
            },
          },
        },
      ],
    });
    const { editor, internals } = mountEditor();
    runtime.attach(editor);
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    expect(editor.copySelection()).toBeNull();
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['clip', 'clipboard-hook-threw'],
    ]);
    expect(editor.copySelection()).not.toBeNull();
    // 떼어졌으므로 처리기도 더 불리지 않는다
    editor.execute(command('after'));
    expect(handlerCalls).toBe(0);
    editor.release();
  });

  it('editor 자리가 없는 clipboard 기여(headless만)는 편집기에 훅을 두지 않는다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: {
            ...manifestOf('headless-clip'),
            contributes: [{ slot: 'clipboard', scope: ['headless'] }],
            data: { version: 1 },
          },
          module: { contribute: () => ({ clipboard: { copy: () => 'never' } }) },
        },
      ],
    });
    const { editor, internals } = mountEditor();
    runtime.attach(editor);
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    expect(editor.copySelection()?.text).not.toContain('never');
    editor.release();
  });

  it('@erd-js/plugin-api 처리기 타입 주석에 가둘 수 없는 것을 적었다', async () => {
    const source = await readFile(
      new URL('../../../plugin-api/src/index.ts', import.meta.url),
      'utf8',
    );
    const at = source.indexOf('readonly on:');
    const comment = source.slice(source.lastIndexOf('/**', at), at);
    expect(comment).toContain('asynchronous errors');
    expect(comment).toContain('long synchronous work');
  });
});

describe('붙이기 context의 데이터·실행', () => {
  it('data.set은 합치기 batch 하나를 실행하고 data.get은 그 값을 읽는다. 문서 표시도 생긴다', async () => {
    type DataCtx = {
      data: {
        get(scope: string, id?: string): unknown;
        set(scope: string, id: string | undefined, value: unknown): unknown;
      };
      execute(command: Command): unknown;
    };
    let ctx: DataCtx | undefined;
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('d', ['data']),
          module: {
            attach: (context: DataCtx) => {
              ctx = context;
            },
          },
        },
      ],
    });
    const { editor, internals } = mountEditor();
    runtime.attach(editor);
    if (!ctx) throw new Error('not attached');
    expect(ctx.data.set('table', 'T1', { tag: 1 })).toMatchObject({ ok: true });
    expect(ctx.data.set('document', undefined, { doc: true })).toMatchObject({ ok: true });
    expect(ctx.data.get('table', 'T1')).toEqual({ ok: true, value: { tag: 1 }, readOnly: false });
    expect(ctx.data.get('document')).toEqual({ ok: true, value: { doc: true }, readOnly: false });
    const schema: Schema = internals.store.getSchema();
    expect(schema.meta?.['plugins']).toEqual({ d: { version: 1, value: { doc: true } } });
    expect(ctx.data.set('table', 'nope', 1)).toMatchObject({
      ok: false,
      reason: { code: 'data-target-missing' },
    });
    expect(ctx.execute(command('ctx'))).toMatchObject({ ok: true });
    editor.release();
  });

  it('기여 context data.read·data.commands는 자기 id와 선언 판으로 읽고 쓰며 migrate를 거친다', async () => {
    type ContribCtx = {
      data: {
        read(schema: unknown, scope: string, id?: string): unknown;
        commands(schema: unknown, writes: readonly unknown[]): { ok: boolean; command?: Command };
      };
    };
    let ctx: ContribCtx | undefined;
    const runtime = await createPluginRuntime({
      plugins: [
        {
          manifest: manifestOf('m', ['data'], { data: { version: 2 } }),
          module: {
            contribute: (context: ContribCtx) => {
              ctx = context;
              return { migrate: (value: unknown) => ({ migrated: value }) };
            },
          },
        },
      ],
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['m']);
    const { editor, internals } = mountEditor();
    if (!ctx) throw new Error('not contributed');
    const made = ctx.data.commands(internals.store.getSchema(), [
      { scope: 'table', id: 'T1', value: 'v2' },
    ]);
    expect(made.ok).toBe(true);
    editor.execute(made.command as Command);
    const schema = internals.store.getSchema();
    expect(ctx.data.read(schema, 'table', 'T1')).toEqual({
      ok: true,
      value: 'v2',
      readOnly: false,
    });
    // 옛 판(1)으로 적힌 값은 migrate를 거친다
    const table = schema.tables.find((t) => t.id === 'T1');
    const withOld = {
      ...schema,
      tables: [{ ...table, extra: { plugins: { m: { version: 1, value: 'v1' } } } }],
    };
    expect(ctx.data.read(withOld, 'table', 'T1')).toEqual({
      ok: true,
      value: { migrated: 'v1' },
      readOnly: false,
    });
    editor.release();
  });

  it('ddlOptions는 ddl 기여와 실린 id 전부를 준다', async () => {
    const ddl = { before: () => [] };
    const runtime = await createPluginRuntime({
      plugins: [
        { manifest: manifestOf('withddl', ['ddl']), module: { contribute: () => ({ ddl }) } },
        { manifest: manifestOf('plain'), module: {} },
      ],
    });
    const options = runtime.ddlOptions();
    expect(options.loadedPluginIds).toEqual(['plain', 'withddl']);
    expect(options.extensions).toHaveLength(1);
    expect(options.extensions[0]?.pluginId).toBe('withddl');
    expect(options.extensions[0]?.before).toBe(ddl.before);
  });
});
