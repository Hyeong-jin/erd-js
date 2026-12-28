// activate 반환값 조립 시험 (SPEC-VSCODE-001 design.md §5.4). 시험 도우미는 시험 모드(3)에서만 만들어 돌려주고,
// 운영(1)·개발(2) 모드에서는 만들지 않고 undefined를 돌려준다. 마크다운 미리보기는 erd-js-markdown 확장이 맡는다.
import { describe, expect, it, vi } from 'vitest';
import { EXTENSION_MODE_TEST, testModeApi } from '../src/logic/extension-api.ts';

describe('testModeApi (design.md §5.4)', () => {
  it.each([
    ['Production', 1],
    ['Development', 2],
  ])('returns nothing and builds no helpers in %s mode (%i)', (_name, mode) => {
    const helpers = vi.fn(() => ({ whenReady: () => Promise.resolve() }));
    expect(testModeApi(mode, helpers)).toBeUndefined();
    expect(helpers).not.toHaveBeenCalled();
  });

  it('builds the test helpers once in test mode and returns them as they are', () => {
    const api = { whenReady: () => Promise.resolve(), readyCount: () => 0 };
    const helpers = vi.fn(() => api);
    expect(testModeApi(EXTENSION_MODE_TEST, helpers)).toBe(api);
    expect(helpers).toHaveBeenCalledTimes(1);
    expect(EXTENSION_MODE_TEST).toBe(3);
  });
});
