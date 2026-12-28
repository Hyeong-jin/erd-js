// AC-PLG-003(REQ-PLG-003) 앞부분: 부분 파일 이름은 폴더 안 상대 경로의 .mjs만 받는다. 이 SPEC은 core만 평가하고
// web·host는 이름과 있음만 본다. 선언된 부분 파일이 없으면 플러그인 전체를 part-missing으로 거절하고 아무것도 평가하지 않는다.
// 도메인 core.mjs 자기 완결 검사는 M6(packages/plugin-domain/test/self-contained.test.ts) 몫이다.
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPluginFolder, type PluginFolderHost } from '../../src/plugins/loader.js';
import { isValidPartName } from '../../src/plugins/parts.js';

const fixture = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

declare global {
  var __erdPluginPartsCore: number | undefined;
  var __erdPluginPartsWeb: boolean | undefined;
  var __erdPluginMissingCore: boolean | undefined;
}

/** 실제 파일을 읽고 실제로 평가하는 호스트. 모듈 불러오기는 스파이로 센다 */
function fileHost() {
  const importModule = vi.fn(
    async (path: string): Promise<unknown> => import(pathToFileURL(path).href),
  );
  const readText = vi.fn(async (path: string) => readFile(path, 'utf8'));
  const host: PluginFolderHost = { readText, importModule };
  return { host, importModule, readText };
}

function memoryHost(manifest: unknown) {
  const importModule = vi.fn(async (): Promise<unknown> => ({}));
  const readText = vi.fn(async (path: string) => {
    if (path.endsWith('erd-plugin.json')) return JSON.stringify(manifest);
    return 'export {};';
  });
  return { host: { readText, importModule } satisfies PluginFolderHost, importModule };
}

const withCore = (core: unknown, web?: string) => ({
  manifestVersion: 1,
  id: 'parts-probe',
  version: '1.0.0',
  api: '^0.1.0',
  parts: web === undefined ? { core } : { core, web },
  contributes: [],
});

afterEach(() => {
  globalThis.__erdPluginPartsCore = undefined;
  globalThis.__erdPluginPartsWeb = undefined;
  globalThis.__erdPluginMissingCore = undefined;
});

describe('부분 파일 이름과 평가 — AC-PLG-003', () => {
  for (const name of ['core.js', '../x.mjs', '/abs.mjs']) {
    it(`parts.core "${name}"는 part-name으로 거절되고 불러오기 0회`, async () => {
      const { host, importModule } = memoryHost(withCore(name));
      const result = await loadPluginFolder('p', host);
      expect(result.ok).toBe(false);
      expect(result.ok ? [] : result.violations.map((v) => [v.path, v.reason])).toEqual([
        ['parts.core', 'part-name'],
      ]);
      expect(importModule).toHaveBeenCalledTimes(0);
    });
  }

  it('core.mjs만 평가하고, 있는 web.mjs는 평가하지 않는다', async () => {
    const { host, importModule, readText } = fileHost();
    const dir = fixture('parts-web');
    const result = await loadPluginFolder(dir, host);
    expect(result.ok).toBe(true);
    expect(importModule).toHaveBeenCalledTimes(1);
    expect(importModule).toHaveBeenCalledWith(`${dir}/core.mjs`);
    expect(globalThis.__erdPluginPartsCore).toBe(1);
    expect(globalThis.__erdPluginPartsWeb).toBeUndefined();
    // web.mjs는 있음만 확인했다(읽기는 했지만 평가하지 않음)
    expect(readText).toHaveBeenCalledWith(`${dir}/web.mjs`);
    expect(result.ok && result.parts).toEqual({ core: `${dir}/core.mjs`, web: `${dir}/web.mjs` });
    expect(result.ok && (result.core as { marker?: string }).marker).toBe('core');
  });

  it('선언된 web.mjs가 없으면 part-missing으로 거절하고 core.mjs도 평가하지 않는다', async () => {
    const { host, importModule } = fileHost();
    const dir = fixture('parts-web-missing');
    const result = await loadPluginFolder(dir, host);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.violations.map((v) => [v.path, v.reason])).toEqual([
      ['parts.web', 'part-missing'],
    ]);
    expect(result.ok ? undefined : result.id).toBe('parts-missing-probe');
    expect(importModule).toHaveBeenCalledTimes(0);
    expect(globalThis.__erdPluginMissingCore).toBeUndefined();
  });

  it('core 부분이 없는 플러그인은 불러오기 없이 실리고 core는 null이다', async () => {
    const { host, importModule } = memoryHost({
      ...withCore('x.mjs'),
      parts: { web: 'web.mjs' },
    });
    const result = await loadPluginFolder('p', host);
    expect(result.ok).toBe(true);
    expect(result.ok && result.core).toBeNull();
    expect(importModule).toHaveBeenCalledTimes(0);
  });

  it('선언 파일을 읽지 못하면 manifest-json', async () => {
    const importModule = vi.fn(async (): Promise<unknown> => ({}));
    const readText = vi.fn(async (): Promise<string> => {
      throw new Error('ENOENT');
    });
    const result = await loadPluginFolder('nowhere', { readText, importModule });
    expect(result.ok ? [] : result.violations.map((v) => [v.path, v.reason])).toEqual([
      ['', 'manifest-json'],
    ]);
    expect(importModule).toHaveBeenCalledTimes(0);
  });

  it('core 불러오기가 던지면 import-failed', async () => {
    const importModule = vi.fn(async (): Promise<unknown> => {
      throw new SyntaxError('bad module');
    });
    const readText = vi.fn(async (path: string) =>
      path.endsWith('erd-plugin.json') ? JSON.stringify(withCore('core.mjs')) : '',
    );
    const result = await loadPluginFolder('p/', { readText, importModule });
    expect(result.ok ? [] : result.violations.map((v) => [v.path, v.reason])).toEqual([
      ['parts.core', 'import-failed'],
    ]);
    // 폴더 끝의 / 하나는 겹치지 않는다
    expect(importModule).toHaveBeenCalledWith('p/core.mjs');
  });
});

describe('isValidPartName — design.md §2.2 parts 규칙', () => {
  it('폴더 안 상대 경로의 .mjs를 받는다', () => {
    for (const name of ['core.mjs', './core.mjs', 'dist/core.mjs', 'a/b/c.mjs']) {
      expect(isValidPartName(name), name).toBe(true);
    }
  });

  it('확장자·절대 경로·위로 가기·역슬래시·빈 마디·드라이브·URL을 거절한다', () => {
    for (const name of [
      '',
      '.mjs',
      'core.js',
      'core.MJS',
      'core.mjs.txt',
      '/abs.mjs',
      '../x.mjs',
      'a/../../x.mjs',
      'a/../x.mjs',
      'a\\b.mjs',
      'a//b.mjs',
      'a/.mjs',
      'C:/x.mjs',
      'file:x.mjs',
      'dir/',
      7,
      null,
    ]) {
      expect(isValidPartName(name), String(name)).toBe(false);
    }
  });
});
