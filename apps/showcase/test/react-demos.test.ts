// React 데모 둘의 처음 화면 (SPEC-UI-005 REQ-FIT-011, AC-FIT-011 (7)).
// 자식 ErdEditor가 엔진을 만든 뒤 부모 effect가 내용 범위와 보기 여백으로 처음 화면을 계산한다. happy-dom에는 WebGL2가 없으므로
// @erd-js/react의 ErdEditor를 ref로 대역 에디터를 내주는 컴포넌트로 바꾼다(그리기는 브라우저 확인 대상).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

/** 그룹이 있는 예제 스키마의 대역 범위(테이블 y 0, 그룹 제목 띠 48). React 데모는 내장 UI가 없어 여백 0 */
const BG = { x: 0, y: -48, width: 600, height: 500 };
const setViewport = vi.fn();
const setTheme = vi.fn();
const fakeEditor = {
  setViewport,
  setTheme,
  getContentBounds: () => ({ ...BG }),
  getViewInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
};

vi.mock('@erd-js/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    ErdEditor: forwardRef(function FakeErdEditor(_props: object, ref) {
      useImperativeHandle(ref, () => fakeEditor, []);
      return null;
    }),
  };
});

const { REACT_DEMOS } = await import('../src/demos/react-demos');
const { loadSampleSchema } = await import('../src/demos/sample-schema');

// React act 환경 표시(경고 없이 act로 effect를 끝까지 돌린다)
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  setViewport.mockClear();
  setTheme.mockClear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

// SPEC-SITE-003 M4 F-06 나머지: React 데모 편집기도 페이지의 밝음·어두움 색 계획을 따른다(다른 12쪽과 같은 호출)
describe('React demos follow the colour scheme (SPEC-SITE-003 F-06)', () => {
  for (const name of ['controlled', 'uncontrolled'] as const) {
    it(`${name}: opens dark on a dark page, follows changes, and stops on unmount`, async () => {
      let listener: (() => void) | null = null;
      const mql = {
        matches: true,
        addEventListener: (_type: string, fn: () => void) => {
          listener = fn;
        },
        removeEventListener: (_type: string, fn: () => void) => {
          if (listener === fn) listener = null;
        },
      };
      const matchMedia = vi
        .spyOn(window, 'matchMedia')
        .mockReturnValue(mql as unknown as MediaQueryList);
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      await act(async () => {
        root.render(
          createElement(REACT_DEMOS[name].run, {
            initial: loadSampleSchema('en'),
            t: (key: string) => key,
          }),
        );
      });
      expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
      expect(setTheme.mock.calls).toEqual([['dark']]);
      mql.matches = false;
      (listener as (() => void) | null)?.();
      expect(setTheme).toHaveBeenLastCalledWith('light');
      await act(async () => root.unmount());
      expect(listener).toBe(null);
    });
  }
});

describe('React demos start view (SPEC-UI-005 AC-FIT-011 (7))', () => {
  for (const name of ['controlled', 'uncontrolled'] as const) {
    it(`${name}: opens at 100% with the group title band 24 px inside the canvas, once`, async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      await act(async () => {
        root.render(
          createElement(REACT_DEMOS[name].run, {
            initial: loadSampleSchema('en'),
            t: (key: string) => key,
          }),
        );
      });
      expect(setViewport.mock.calls).toEqual([[{ x: -24, y: -72, zoom: 1 }]]);
      await act(async () => root.unmount());
    });
  }
});
