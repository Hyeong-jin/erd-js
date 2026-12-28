import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf } from './runtime-support.js';

// AC-PLG-020 (a)(b) (SPEC-PLUGIN-001 REQ-PLG-020, design.md S-16): 해시·무결성 칸 없는 빌드된 폴더를 호스트 함수로 싣는다
// (source 'local', reviewed false). 같은 플러그인을 선언 객체·모듈 객체로 코드 등록한다(source 'code').

const folder = fileURLToPath(new URL('./fixtures/local-ok', import.meta.url));

describe('로컬 폴더·코드 등록 — AC-PLG-020 (a)(b)', () => {
  it('(a) 폴더를 readText·importModule로 싣는다: source local, reviewed false, 무결성 칸 없음', async () => {
    const manifestText = await readFile(`${folder}/erd-plugin.json`, 'utf8');
    expect(manifestText).not.toMatch(/integrity|sha256|hash/i);
    const importModule = vi.fn(
      async (path: string): Promise<unknown> => import(pathToFileURL(path).href),
    );
    const runtime = await createPluginRuntime({
      plugins: [{ folder }],
      host: { readText: (path) => readFile(path, 'utf8'), importModule },
    });
    expect(importModule).toHaveBeenCalledWith(`${folder}/core.mjs`);
    expect(runtime.plugins).toEqual([
      { id: 'local-ok', version: '1.0.0', source: 'local', reviewed: false },
    ]);
    const contributeOk = runtime.exportsOf('local-ok')?.['contributeOk'] as () => string;
    expect(contributeOk()).toBe('local-ok contribute ok');
  });

  it('(b) 같은 플러그인을 선언 객체·모듈 객체로 코드 등록한다: source code', async () => {
    const manifest: unknown = JSON.parse(await readFile(`${folder}/erd-plugin.json`, 'utf8'));
    const module: unknown = await import(pathToFileURL(`${folder}/core.mjs`).href);
    const runtime = await createPluginRuntime({ plugins: [{ manifest, module }] });
    expect(runtime.plugins).toEqual([
      { id: 'local-ok', version: '1.0.0', source: 'code', reviewed: false },
    ]);
    expect(runtime.exportsOf('local-ok')).toBeDefined();
  });

  it('선언 글(JSON 문자열)로도 코드 등록할 수 있다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [{ manifest: JSON.stringify(manifestOf('texty')), module: {} }],
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['texty']);
  });

  it('부분 파일이 없거나 불러오기가 실패하면 거절하고 다른 플러그인은 실린다', async () => {
    const runtime = await createPluginRuntime({
      plugins: [{ folder: 'gone' }, { folder: 'throws' }, { folder }],
      host: {
        readText: async (path) => {
          if (path.startsWith(folder)) return readFile(path, 'utf8');
          if (path === 'gone/erd-plugin.json') return JSON.stringify(manifestOf('gone'));
          if (path === 'throws/erd-plugin.json') return JSON.stringify(manifestOf('throws'));
          if (path === 'throws/core.mjs') return '';
          throw new Error('no file');
        },
        importModule: async (path) => {
          if (path === 'throws/core.mjs') throw new Error('syntax');
          return import(pathToFileURL(path).href);
        },
      },
    });
    expect(runtime.plugins.map((p) => p.id)).toEqual(['local-ok']);
    expect(runtime.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['gone', 'part-missing'],
      ['throws', 'import-failed'],
    ]);
  });
});
