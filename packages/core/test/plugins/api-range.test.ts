// AC-PLG-002(REQ-PLG-002): API 범위가 0.1.0을 담지 않으면 api-range, 받지 않는 꼴이면 api-range-invalid.
// 어느 쪽이든 부분을 하나도 불러오지 않는다(D-8).
import { describe, expect, it, vi } from 'vitest';
import { checkApiRange, parseRange, rangeIncludes } from '../../src/plugins/range.js';
import { loadPluginFolder, type PluginFolderHost } from '../../src/plugins/loader.js';

function manifestWithApi(api: string): string {
  return JSON.stringify({
    manifestVersion: 1,
    id: 'range-probe',
    version: '1.0.0',
    api,
    parts: { core: 'core.mjs' },
    contributes: [],
  });
}

/** 선언 파일과 부분 파일을 메모리에 두는 호스트. 모듈 불러오기는 스파이다 */
function memoryHost(files: Record<string, string>) {
  const importModule = vi.fn(async (path: string) => ({ loadedFrom: path }));
  const readText = vi.fn(async (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error(`ENOENT ${path}`);
    return text;
  });
  const host: PluginFolderHost = { readText, importModule };
  return { host, importModule, readText };
}

describe('API 범위로 싣기 — AC-PLG-002', () => {
  const cases: [string, 'loaded' | 'api-range' | 'api-range-invalid'][] = [
    ['^0.1.0', 'loaded'],
    ['~0.1.0', 'loaded'],
    ['0.1.0', 'loaded'],
    ['^0.2.0', 'api-range'],
    ['>=0.1.0', 'api-range-invalid'],
    ['0.x', 'api-range-invalid'],
  ];
  for (const [api, expected] of cases) {
    it(`api "${api}" → ${expected}`, async () => {
      const { host, importModule } = memoryHost({
        'p/erd-plugin.json': manifestWithApi(api),
        'p/core.mjs': 'export {};',
      });
      const result = await loadPluginFolder('p', host);
      if (expected === 'loaded') {
        expect(result.ok).toBe(true);
        expect(importModule).toHaveBeenCalledTimes(1);
        expect(importModule).toHaveBeenCalledWith('p/core.mjs');
        expect(result.ok && result.core).toEqual({ loadedFrom: 'p/core.mjs' });
      } else {
        expect(result.ok).toBe(false);
        expect(result.ok ? [] : result.violations).toEqual([
          { path: 'api', reason: expected, message: expect.any(String) },
        ]);
        expect(importModule).toHaveBeenCalledTimes(0);
      }
    });
  }
});

describe('범위 문법 — design.md §2.4', () => {
  it('받는 꼴은 X.Y.Z, ^X.Y.Z, ~X.Y.Z뿐이다', () => {
    for (const text of ['0.1.0', '^0.1.0', '~0.1.0', '^1.2.3', '~10.0.0']) {
      expect(parseRange(text), text).not.toBeNull();
    }
    for (const text of [
      '',
      ' 0.1.0',
      '0.1',
      '^0.1',
      '01.0.0',
      '0.1.0-beta',
      '*',
      'latest',
      '^^0.1.0',
      '=0.1.0',
    ]) {
      expect(parseRange(text), text).toBeNull();
    }
  });

  it('^0.Y.Z는 >=0.Y.Z <0.(Y+1).0, ^X.Y.Z(X≥1)는 <(X+1).0.0, ~는 <X.(Y+1).0, 맨 버전은 같을 때만', () => {
    const inRange = (range: string, version: string) => {
      const parsed = parseRange(range);
      if (parsed === null) throw new Error(range);
      return rangeIncludes(parsed, version);
    };
    expect(inRange('^0.1.0', '0.1.0')).toBe(true);
    expect(inRange('^0.1.0', '0.1.9')).toBe(true);
    expect(inRange('^0.1.0', '0.2.0')).toBe(false);
    expect(inRange('^0.1.2', '0.1.1')).toBe(false);
    expect(inRange('^1.2.3', '1.9.0')).toBe(true);
    expect(inRange('^1.2.3', '2.0.0')).toBe(false);
    expect(inRange('^1.2.3', '1.2.2')).toBe(false);
    expect(inRange('~1.2.3', '1.2.9')).toBe(true);
    expect(inRange('~1.2.3', '1.3.0')).toBe(false);
    expect(inRange('~0.1.0', '0.1.5')).toBe(true);
    expect(inRange('0.1.0', '0.1.0')).toBe(true);
    expect(inRange('0.1.0', '0.1.1')).toBe(false);
    // 비교할 버전이 X.Y.Z 꼴이 아니면 담지 않는다
    expect(inRange('^0.1.0', 'abc')).toBe(false);
  });

  it('checkApiRange는 런타임 API 0.1.0으로 판정한다', () => {
    expect(checkApiRange('^0.1.0')).toBeNull();
    expect(checkApiRange('^0.2.0')).toBe('api-range');
    expect(checkApiRange('^1.0.0')).toBe('api-range');
    expect(checkApiRange('>=0.1.0')).toBe('api-range-invalid');
  });
});
