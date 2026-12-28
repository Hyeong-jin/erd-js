import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateErdOptions } from '@erd-js/core';

const setViewport = vi.fn();
const created: { host: HTMLElement; options: CreateErdOptions }[] = [];
/** 시험이 정하는 대역 값: 내용 범위와 보기 여백(SPEC-UI-005 AC-FIT-011) */
const fake: {
  bounds: { x: number; y: number; width: number; height: number } | null;
  top: number;
} = { bounds: null, top: 0 };
vi.mock('@erd-js/core', () => ({
  createErd: (host: HTMLElement, options: CreateErdOptions) => {
    created.push({ host, options });
    return {
      release: vi.fn(),
      setViewport,
      getContentBounds: () => (fake.bounds ? { ...fake.bounds } : null),
      getViewInsets: () => ({ top: fake.top, right: 0, bottom: 0, left: 0 }),
    };
  },
}));

const { HOME_DEMO } = await import('../src/demos/home-demo');
const { loadSampleSchema } = await import('../src/demos/sample-schema');

/** 그룹이 있는 예제 스키마의 대역 범위(테이블 y 0, 그룹 제목 띠 48) */
const BG = { x: 0, y: -48, width: 600, height: 500 };

beforeEach(() => {
  created.length = 0;
  setViewport.mockClear();
});

describe('home editor (REQ-SITE-004, AC-SITE-004)', () => {
  it('creates one editor with the sample schema, the built-in UI and system fonts', () => {
    fake.bounds = BG;
    fake.top = 46;
    const host = document.createElement('div');
    document.createElement('div').append(host);
    HOME_DEMO.run(host, 'ko');
    expect(created).toHaveLength(1);
    const options = created[0]?.options;
    expect(created[0]?.host).toBe(host);
    expect(options?.schema).toEqual(loadSampleSchema('ko'));
    expect(typeof options?.ui).toBe('function');
    expect(options?.fonts).toEqual({ webFonts: [] });
  });

  it('AC-FIT-011 (1): starts at 100% with the group title band 24 px below the toolbar coverage', () => {
    fake.bounds = BG;
    fake.top = 46;
    HOME_DEMO.run(document.createElement('div'), 'en');
    expect(setViewport).toHaveBeenLastCalledWith({ x: -24, y: -118, zoom: 1 });
    // 내용 위 끝의 화면 y = −48 − (−118) = 70 = 46 + 24
    expect(BG.y - (setViewport.mock.lastCall?.[0] as { y: number }).y).toBe(46 + 24);
  });

  it('AC-FIT-011 (5): keeps the engine view when there are no content bounds', () => {
    fake.bounds = null;
    fake.top = 46;
    HOME_DEMO.run(document.createElement('div'), 'en');
    expect(setViewport).not.toHaveBeenCalled();
  });
});
