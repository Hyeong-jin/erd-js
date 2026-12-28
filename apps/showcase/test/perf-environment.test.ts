// 환경 탐침 (SPEC-SITE-002 REQ-PERF-010·012, AC-PERF-015). 가짜 캔버스로 WebGL2 유무와 확장 유무를 흉내 낸다.
import { describe, expect, it, vi } from 'vitest';
import {
  UNMASKED_RENDERER_WEBGL,
  probeEnvironment,
  type ProbeCanvas,
  type ProbeContext,
} from '../src/perf/environment';

interface FakeOptions {
  readonly webgl2: boolean;
  readonly debugInfo: boolean;
  readonly renderer?: string;
}

function fakeCanvas(options: FakeOptions) {
  const loseContext = vi.fn();
  const getContext = vi.fn((type: string): ProbeContext | null => {
    if (type !== 'webgl2' || !options.webgl2) return null;
    return {
      getExtension: (name: string) => {
        if (name === 'WEBGL_debug_renderer_info' && options.debugInfo)
          return { UNMASKED_RENDERER_WEBGL };
        if (name === 'WEBGL_lose_context') return { loseContext };
        return null;
      },
      getParameter: (parameter: number) =>
        parameter === UNMASKED_RENDERER_WEBGL ? (options.renderer ?? '') : null,
    };
  });
  const canvas: ProbeCanvas = { getContext };
  return { canvas, getContext, loseContext };
}

describe('environment probe (AC-PERF-015)', () => {
  it('(a) WebGL2 with WEBGL_debug_renderer_info reports the unmasked renderer and loses the context', () => {
    const fake = fakeCanvas({ webgl2: true, debugInfo: true, renderer: 'ANGLE (Intel UHD 620)' });
    const info = probeEnvironment(() => fake.canvas, 2);
    expect(info).toEqual({ webgl2: true, renderer: 'ANGLE (Intel UHD 620)', devicePixelRatio: 2 });
    expect(fake.getContext).toHaveBeenCalledWith('webgl2');
    expect(fake.loseContext).toHaveBeenCalledTimes(1);
  });

  it('(b) WebGL2 without the extension reports renderer null and still loses the context', () => {
    const fake = fakeCanvas({ webgl2: true, debugInfo: false });
    const info = probeEnvironment(() => fake.canvas, 1.5);
    expect(info).toEqual({ webgl2: true, renderer: null, devicePixelRatio: 1.5 });
    expect(fake.loseContext).toHaveBeenCalledTimes(1);
  });

  it('an empty renderer string counts as unavailable (null), not as an empty string', () => {
    const fake = fakeCanvas({ webgl2: true, debugInfo: true, renderer: '' });
    expect(probeEnvironment(() => fake.canvas, 1).renderer).toBeNull();
  });

  it('(c) no WebGL2 reports webgl2 false and passes the device pixel ratio through', () => {
    const fake = fakeCanvas({ webgl2: false, debugInfo: false });
    expect(probeEnvironment(() => fake.canvas, 3)).toEqual({
      webgl2: false,
      renderer: null,
      devicePixelRatio: 3,
    });
    expect(fake.loseContext).not.toHaveBeenCalled();
  });

  it('a context without WEBGL_lose_context is read without throwing', () => {
    const canvas: ProbeCanvas = {
      getContext: () => ({ getExtension: () => null, getParameter: () => null }),
    };
    expect(probeEnvironment(() => canvas, 1)).toEqual({
      webgl2: true,
      renderer: null,
      devicePixelRatio: 1,
    });
  });

  it('defaults to a document canvas and window.devicePixelRatio (happy-dom has no WebGL2)', () => {
    const info = probeEnvironment();
    expect(info.webgl2).toBe(false);
    expect(info.renderer).toBeNull();
    expect(info.devicePixelRatio).toBe(window.devicePixelRatio);
  });
});
