// 좁은 화면에서 데모 단추가 다이어그램과 멀다(SPEC-SITE-003 M4 F-09). 단추가 많은 쪽은 편집기 칸을 머리 아래에 붙여 둔다.
// 붙이는 규칙은 CSS(styles-contract.test.ts)이고, 여기서는 어느 쪽이 붙이는지와 초점 스크롤 여백에 쓰는 높이 알림을 잰다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoLayout } from '../src/components/demo-block';
import { translate } from '../src/i18n/i18n';
import { resetLoader, useStoppedLoader } from './viewer-loaders';
import { loadPageModule } from './page-modules';

afterEach(() => {
  resetLoader();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.documentElement.style.removeProperty('--pinned-stage-height');
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
});

/** M4 점검 distance.log의 쪽 가운데 남은 것(375 px에서 단추가 다이어그램 아래 멀리 있음) */
const PINNED = ['/engine-api', '/fit-view', '/ui-options'] as const;
/** 같은 배치를 쓰지만 붙이지 않는 쪽. 성능 쪽은 다이어그램 크기가 측정에 들어가므로 바꾸지 않는다 */
const NOT_PINNED = [
  '/ai-command',
  '/built-in-ui',
  '/data-formats',
  '/db-ddl',
  '/performance',
] as const;

const mount = async (path: string): Promise<{ main: HTMLElement; cleanup: () => void }> => {
  const page = await loadPageModule(path);
  const main = document.createElement('main');
  document.body.append(main);
  const cleanup = page.mount(main, {
    lang: 'en',
    t: (key) => translate('en', key),
    navigate: () => undefined,
  });
  return { main, cleanup };
};

describe('which pages pin the editor stage on narrow screens', () => {
  for (const path of PINNED) {
    it(`${path} pins it`, async () => {
      useStoppedLoader();
      const { main, cleanup } = await mount(path);
      expect(main.querySelectorAll('.demo-layout.demo-layout--pin')).toHaveLength(1);
      cleanup();
    });
  }
  for (const path of NOT_PINNED) {
    it(`${path} keeps its layout`, async () => {
      useStoppedLoader();
      const { main, cleanup } = await mount(path);
      expect(main.querySelector('.demo-layout')).not.toBe(null);
      expect(main.querySelector('.demo-layout--pin')).toBe(null);
      cleanup();
    });
  }
});

describe('createDemoLayout pinStageOnNarrow', () => {
  it('reports the pinned stage height on <html> for the focus scroll padding, and stops when the stage leaves', () => {
    let notify: ((entries: { target: Element }[]) => void) | null = null;
    const observed = new Set<Element>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: (entries: { target: Element }[]) => void) {
          notify = callback;
        }
        observe(el: Element): void {
          observed.add(el);
        }
        unobserve(el: Element): void {
          observed.delete(el);
        }
        disconnect(): void {
          observed.clear();
        }
      },
    );
    const frame = document.createElement('div');
    const layout = createDemoLayout([frame], [], false, { pinStageOnNarrow: true });
    document.body.append(layout);
    const stage = layout.querySelector('.demo-stage') as HTMLElement;
    expect(layout.classList.contains('demo-layout--pin')).toBe(true);
    expect(observed.has(stage)).toBe(true);
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ height: 312.4 } as DOMRect);
    (notify as ((entries: { target: Element }[]) => void) | null)?.([{ target: stage }]);
    expect(document.documentElement.style.getPropertyValue('--pinned-stage-height')).toBe('313px');
    // 페이지를 떠나 칸이 문서에서 떨어지면 관찰을 멈춘다
    layout.remove();
    (notify as ((entries: { target: Element }[]) => void) | null)?.([{ target: stage }]);
    expect(observed.has(stage)).toBe(false);
  });

  it('is off by default', () => {
    const layout = createDemoLayout([document.createElement('div')], []);
    expect(layout.classList.contains('demo-layout--pin')).toBe(false);
    expect(createDemoLayout([], [], true).className).toBe('demo-layout demo-layout--stacked');
  });
});
