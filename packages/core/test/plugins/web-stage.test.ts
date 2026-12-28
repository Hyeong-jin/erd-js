// AC-PLG2-001 (SPEC-PLUGIN-002 REQ-PLG2-001, design.md §2): web 단계. `web: true`면 parts.web을 런타임마다 한 번 불러오고 core.attach 바로 뒤
// 같은 등록 기록에서 web.attach를 부른다. 불러오기·web 붙이기가 실패하면 core 몫까지 기록 전체를 거꾸로 되돌린다.
// `web`이 없거나 안전 모드면 web.mjs는 불리지 않는다(불러오기 0회).
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Command } from '../../src/model/commands/types.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { mountEditor } from './runtime-support.js';

declare global {
  var __erdWebOrder: string[] | undefined;
  var __erdWebChanges: number | undefined;
  var __erdWebThrowsChanges: number | undefined;
  var __erdWebMissingChanges: number | undefined;
  var __erdWebMarker: boolean | undefined;
}

const fixture = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

function fileHost() {
  const importModule = vi.fn(
    async (path: string): Promise<unknown> => import(pathToFileURL(path).href),
  );
  return { readText: async (path: string) => readFile(path, 'utf8'), importModule };
}

const webImports = (host: ReturnType<typeof fileHost>): string[] =>
  host.importModule.mock.calls.map((c) => c[0]).filter((p) => p.endsWith('web.mjs'));

const FOUR = ['web-ok', 'web-throws', 'web-missing-import', 'web-marker'].map((name) => ({
  folder: fixture(name),
}));

const HOST: Command = { type: 'updateTable', tableId: 'T1', set: { comment: 'host' } };

afterEach(() => {
  globalThis.__erdWebOrder = undefined;
  globalThis.__erdWebChanges = undefined;
  globalThis.__erdWebThrowsChanges = undefined;
  globalThis.__erdWebMissingChanges = undefined;
  globalThis.__erdWebMarker = undefined;
});

describe('web 단계 — AC-PLG2-001', () => {
  it('web: true — web-ok는 core 뒤 web 차례로 붙고 처리기·섹션이 남는다. 던진 web과 못 불러온 web은 core 몫까지 거둔다', async () => {
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOUR, host, web: true });
    expect(webImports(host)).toHaveLength(4);
    const { editor } = mountEditor();
    runtime.attach(editor);
    expect(globalThis.__erdWebOrder).toEqual(['web-ok:core', 'web-ok:web']);
    expect(globalThis.__erdWebMarker).toBe(true);
    // 섹션은 web-ok 것 하나만 남는다(web-throws가 던지기 전에 한 등록은 거둬졌다)
    expect(pluginUi(editor).sections.map((s) => `${s.pluginId}/${s.id}`)).toEqual(['web-ok/probe']);
    expect(editor.execute(HOST).ok).toBe(true);
    expect(globalThis.__erdWebChanges).toBe(1);
    expect(globalThis.__erdWebThrowsChanges).toBeUndefined();
    expect(globalThis.__erdWebMissingChanges).toBeUndefined();
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['web-missing-import', 'import-failed'],
      ['web-throws', 'attach-threw'],
    ]);
    // 두 번째 편집기에도 같은 모듈을 쓴다(불러오기는 런타임마다 한 번)
    runtime.attach(mountEditor().editor);
    expect(webImports(host)).toHaveLength(4);
  });

  it('web 옵션이 없으면 web.mjs 불러오기 0회, 표시 없음, web-ok의 web 붙이기도 없다', async () => {
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOUR, host });
    const { editor } = mountEditor();
    runtime.attach(editor);
    expect(webImports(host)).toEqual([]);
    expect(globalThis.__erdWebMarker).toBeUndefined();
    expect(globalThis.__erdWebOrder).toEqual(['web-ok:core']);
    expect(pluginUi(editor).sections).toEqual([]);
    expect(runtime.failures()).toEqual([]);
  });

  it('안전 모드 + web: true — 불러오기 0회, 넷 모두 safe-mode', async () => {
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOUR, host, web: true, safeMode: true });
    expect(host.importModule).not.toHaveBeenCalled();
    expect(globalThis.__erdWebMarker).toBeUndefined();
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['web-ok', 'safe-mode'],
      ['web-throws', 'safe-mode'],
      ['web-missing-import', 'safe-mode'],
      ['web-marker', 'safe-mode'],
    ]);
  });

  it('loaded()는 실린 플러그인을 id 차례로, warnings()는 빈 목록으로 돌려준다', async () => {
    const runtime = await createPluginRuntime({ plugins: FOUR, host: fileHost(), web: true });
    expect(runtime.loaded()).toEqual([
      { id: 'web-marker', version: '1.0.0', source: 'local', reviewed: false },
      { id: 'web-missing-import', version: '1.0.0', source: 'local', reviewed: false },
      { id: 'web-ok', version: '1.0.0', source: 'local', reviewed: false },
      { id: 'web-throws', version: '1.0.0', source: 'local', reviewed: false },
    ]);
    expect(runtime.warnings()).toEqual([]);
  });

  it('코드 등록의 web 모듈 객체도 core 뒤에 붙는다. 실패하면 다음 런타임의 skip으로 빠진다', async () => {
    const order: string[] = [];
    const manifest = {
      manifestVersion: 1,
      id: 'coded-web',
      version: '1.0.0',
      api: '^0.1.0',
      parts: { core: 'core.mjs', web: 'web.mjs' },
      contributes: [],
    };
    const runtime = await createPluginRuntime({
      web: true,
      plugins: [
        {
          manifest,
          module: { attach: () => void order.push('core') },
          web: {
            attach() {
              order.push('web');
              throw new Error('boom');
            },
          },
        },
      ],
    });
    runtime.attach(mountEditor().editor);
    expect(order).toEqual(['core', 'web']);
    const failed = runtime.failures();
    expect(failed.map((f) => f.reason.code)).toEqual(['attach-threw']);
    const next = await createPluginRuntime({
      web: true,
      skip: failed,
      plugins: [{ manifest, module: {}, web: {} }],
    });
    expect(next.rejected.map((r) => r.reason.code)).toEqual(['skipped-failed']);
  });
});
