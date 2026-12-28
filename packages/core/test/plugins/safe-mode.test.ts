import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf } from './runtime-support.js';

// AC-PLG-019 (SPEC-PLUGIN-001 REQ-PLG-019, design.md §6 1단계·S-17): 안전 모드(`safeMode: true` 또는 ERD_JS_SAFE_MODE=1)에서는
// 모듈을 하나도 평가하지 않고 불러오기 함수를 부르지 않으며, 모든 플러그인을 safe-mode로 보고한다. 코드 등록도 기여를 부르지 않는다.

declare global {
  var __erdPluginEvaluated: boolean | undefined;
}

const fixture = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

function fileHost() {
  const importModule = vi.fn(
    async (path: string): Promise<unknown> => import(pathToFileURL(path).href),
  );
  return { readText: async (path: string) => readFile(path, 'utf8'), importModule };
}

const FOLDERS = [{ folder: fixture('safe-a') }, { folder: fixture('safe-b') }];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('안전 모드 — AC-PLG-019', () => {
  it('(1) safeMode: true — 불러오기 0회, 표시 undefined, 둘 다 safe-mode', async () => {
    globalThis.__erdPluginEvaluated = undefined;
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOLDERS, host, safeMode: true });
    expect(host.importModule).not.toHaveBeenCalled();
    expect(globalThis.__erdPluginEvaluated).toBeUndefined();
    expect(runtime.plugins).toEqual([]);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['safe-a', 'safe-mode'],
      ['safe-b', 'safe-mode'],
    ]);
  });

  it('(2) ERD_JS_SAFE_MODE=1 — 같은 결과', async () => {
    vi.stubEnv('ERD_JS_SAFE_MODE', '1');
    globalThis.__erdPluginEvaluated = undefined;
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOLDERS, host });
    expect(host.importModule).not.toHaveBeenCalled();
    expect(globalThis.__erdPluginEvaluated).toBeUndefined();
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['safe-a', 'safe-mode'],
      ['safe-b', 'safe-mode'],
    ]);
  });

  it('코드 등록도 안전 모드에서는 contribute를 부르지 않는다. 읽을 수 없는 선언 파일도 safe-mode로만 보고한다', async () => {
    const contribute = vi.fn();
    const runtime = await createPluginRuntime({
      plugins: [{ manifest: manifestOf('coded'), module: { contribute } }, { folder: 'nowhere' }],
      host: {
        readText: async () => {
          throw new Error('missing');
        },
        importModule: async () => ({}),
      },
      safeMode: true,
    });
    expect(contribute).not.toHaveBeenCalled();
    expect(runtime.rejected.map((r) => [r.pluginId, r.source, r.reason.code])).toEqual([
      ['coded', 'code', 'safe-mode'],
      [undefined, 'local', 'safe-mode'],
    ]);
  });

  it('안전 모드를 끄면 평가되어 표시가 true가 된다', async () => {
    vi.stubEnv('ERD_JS_SAFE_MODE', '0');
    globalThis.__erdPluginEvaluated = undefined;
    const host = fileHost();
    const runtime = await createPluginRuntime({ plugins: FOLDERS, host });
    expect(host.importModule).toHaveBeenCalledTimes(2);
    expect(globalThis.__erdPluginEvaluated).toBe(true);
    expect(runtime.plugins.map((p) => p.id)).toEqual(['safe-a', 'safe-b']);
  });
});
