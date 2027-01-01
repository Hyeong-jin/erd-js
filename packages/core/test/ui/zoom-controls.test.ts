// @vitest-environment happy-dom
// SPEC-VIEW-001 M4 보기 도구 줄 (REQ-VIEW-011, design.md §3.3·§3.5): 로그 대응 확대 막대, ×1.25 / ×0.8 단계, 범위 끝 aria-disabled,
// 확대 비율 단추, 전체 화면 단추(happy-dom에는 전체 화면 API가 없어 흉내 낸다). 실제 브라우저 판정은 e2e/view-card.spec.ts가 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM } from '../../src/render/view.js';
import { LABELS } from '../../src/ui/labels.js';
import { zoomPercent } from '../../src/ui/zoom.js';
import { key, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
const restores: (() => void)[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  for (const restore of restores.splice(0)) restore();
  vi.restoreAllMocks();
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const row = (k: Kit): HTMLElement => k.part('zoomButtons');
const control = (k: Kit, label: string): HTMLElement =>
  row(k).querySelector<HTMLElement>(`[aria-label="${label}"]`) as HTMLElement;
const slider = (k: Kit): HTMLInputElement =>
  row(k).querySelector<HTMLInputElement>('input[type="range"]') as HTMLInputElement;
const ratio = (k: Kit): HTMLButtonElement =>
  row(k).querySelector<HTMLButtonElement>('[data-erd-zoom-ratio]') as HTMLButtonElement;
const zooms = (k: Kit): number[] =>
  k.calls.filter((c) => c.name === 'zoomBy').map((c) => c.args[0] as number);
const setZoom = (k: Kit, zoom: number): void => k.editor.setViewport({ x: 0, y: 0, zoom });

/** document에 전체 화면 API 흉내를 건다(happy-dom 21에는 없다). 되돌리기는 afterEach */
function fakeFullscreen(enabled: boolean): { element: Element | null } {
  const state: { element: Element | null } = { element: null };
  const define = (target: object, name: string, desc: PropertyDescriptor): void => {
    const before = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, ...desc });
    restores.push(() => {
      if (before) Object.defineProperty(target, name, before);
      else Reflect.deleteProperty(target, name);
    });
  };
  define(document, 'fullscreenEnabled', { get: () => enabled });
  define(document, 'fullscreenElement', { get: () => state.element });
  define(document, 'exitFullscreen', {
    value: vi.fn(() => {
      state.element = null;
      return Promise.resolve();
    }),
  });
  return state;
}

describe('AC-VIEW-011 확대 막대 (design.md §3.3)', () => {
  it('범위는 log2(MIN_ZOOM)~log2(MAX_ZOOM), step any, 값은 log2(배율)이고 이름은 zoomLevel이다', () => {
    const k = kit();
    const s = slider(k);
    expect(Number(s.min)).toBeCloseTo(Math.log2(MIN_ZOOM), 10);
    expect(Number(s.min)).toBeCloseTo(-7.6439, 4);
    expect(Number(s.max)).toBe(Math.log2(MAX_ZOOM));
    expect(s.step).toBe('any');
    expect(Number(s.value)).toBe(0);
    expect(s.getAttribute('aria-label')).toBe(LABELS.zoomLevel);
    expect(s.getAttribute('aria-valuetext')).toBe('100%');
  });

  it('→·↑는 zoomBy(1.25), ←·↓는 zoomBy(0.8)이고 기본 동작을 막는다. Home·End는 범위 끝으로', () => {
    const k = kit();
    const s = slider(k);
    for (const name of ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown']) {
      expect(key(s, name).defaultPrevented, name).toBe(true);
    }
    expect(zooms(k)).toEqual([1.25, 1.25, 0.8, 0.8]);
    setZoom(k, 2);
    key(s, 'Home');
    expect(zooms(k).at(-1)).toBeCloseTo(MIN_ZOOM / 2, 12);
    setZoom(k, 2);
    key(s, 'End');
    expect(zooms(k).at(-1)).toBeCloseTo(MAX_ZOOM / 2, 12);
  });

  it('input 사건이면 zoomBy(2^값 / 지금 배율)', () => {
    const k = kit();
    setZoom(k, 2);
    const s = slider(k);
    s.value = '-1';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    expect(zooms(k).at(-1)).toBeCloseTo(0.25, 12);
  });

  it('viewportchange 뒤 값·aria-valuetext·비율 글자가 새 배율을 따른다', async () => {
    const k = kit();
    setZoom(k, 1.25);
    await k.frame();
    expect(Number(slider(k).value)).toBeCloseTo(Math.log2(1.25), 6);
    expect(slider(k).getAttribute('aria-valuetext')).toBe('125%');
    expect(ratio(k).textContent).toBe('125%');
  });
});

describe('AC-VIEW-011 축소·확대 범위 끝 (design.md §3.3)', () => {
  it('배율 = MIN_ZOOM이면 축소, MAX_ZOOM이면 확대가 aria-disabled이고 누름은 아무것도 하지 않는다', async () => {
    const k = kit();
    const zoomOut = control(k, LABELS.zoomOut);
    const zoomIn = control(k, LABELS.zoomIn);
    setZoom(k, MIN_ZOOM);
    await k.frame();
    expect(zoomOut.getAttribute('aria-disabled')).toBe('true');
    expect(zoomIn.getAttribute('aria-disabled')).not.toBe('true');
    zoomOut.click();
    zoomIn.click();
    expect(zooms(k)).toEqual([1.25]);
    setZoom(k, MAX_ZOOM);
    await k.frame();
    expect(zoomIn.getAttribute('aria-disabled')).toBe('true');
    expect(zoomOut.getAttribute('aria-disabled')).not.toBe('true');
    zoomIn.click();
    zoomOut.click();
    expect(zooms(k)).toEqual([1.25, 0.8]);
    // disabled 속성은 쓰지 않는다(초점을 지킨다)
    expect((zoomIn as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('AC-VIEW-011 확대 비율 단추 (design.md §3.3)', () => {
  it('글자는 floor(배율×100+0.5)%, 이름은 글자 + zoomReset, title은 zoomReset이고 누르면 zoomBy(1/배율)', async () => {
    expect([0.005, 0.00625, 1, 1.25, 3.2, 4].map(zoomPercent)).toEqual([
      '1%',
      '1%',
      '100%',
      '125%',
      '320%',
      '400%',
    ]);
    const k = kit();
    expect(ratio(k).textContent).toBe('100%');
    expect(ratio(k).getAttribute('aria-label')).toBe(`100% ${LABELS.zoomReset}`);
    expect(ratio(k).title).toBe(LABELS.zoomReset);
    setZoom(k, 2);
    await k.frame();
    expect(ratio(k).getAttribute('aria-label')).toBe(`200% ${LABELS.zoomReset}`);
    ratio(k).click();
    expect(zooms(k).at(-1)).toBe(0.5);
  });
});

describe('AC-VIEW-011 줄 차례 (design.md §3.2)', () => {
  it('접기, 축소, 막대, 확대, 비율, 전체 화면 차례이고 컨테이너는 role=group, 이름 zoom이다', () => {
    const k = kit();
    expect(row(k).getAttribute('role')).toBe('group');
    expect(row(k).getAttribute('aria-label')).toBe(LABELS.zoom);
    const names = [...row(k).querySelectorAll('button, input')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(names).toEqual([
      LABELS.minimapToggle,
      LABELS.zoomOut,
      LABELS.zoomLevel,
      LABELS.zoomIn,
      `100% ${LABELS.zoomReset}`,
      LABELS.fullscreenEnter,
    ]);
    expect(control(k, LABELS.minimapToggle).getAttribute('aria-expanded')).toBe('true');
  });

  it('미니맵을 끄면 접기 토글이 hidden이다', () => {
    const k = kit({ ui: { minimap: false } });
    expect(control(k, LABELS.minimapToggle).hidden).toBe(true);
  });
});

describe('AC-VIEW-014 전체 화면 단추 (design.md §3.5)', () => {
  it('fullscreenEnabled가 거짓이면 단추가 hidden이다', () => {
    fakeFullscreen(false);
    const k = kit();
    expect(control(k, LABELS.fullscreenEnter).hidden).toBe(true);
  });

  it('누르면 루트 requestFullscreen, 루트가 전체 화면이면 exitFullscreen. 상태는 fullscreenchange로 바뀐다', async () => {
    const state = fakeFullscreen(true);
    const k = kit();
    const request = vi.fn(() => Promise.resolve());
    (k.root as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = request;
    const fs = control(k, LABELS.fullscreenEnter) as HTMLButtonElement;
    expect(fs.hidden).toBe(false);
    expect(fs.querySelector('svg')?.getAttribute('data-erd-icon')).toBe('fullscreen');
    fs.click();
    expect(request).toHaveBeenCalledTimes(1);
    state.element = k.root;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(fs.getAttribute('aria-label')).toBe(LABELS.fullscreenExit);
    expect(fs.querySelector('svg')?.getAttribute('data-erd-icon')).toBe('fullscreen-exit');
    fs.click();
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(fs.getAttribute('aria-label')).toBe(LABELS.fullscreenEnter);
    // 다른 요소의 전체 화면은 켜기 상태 그대로
    state.element = document.body;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(fs.getAttribute('aria-label')).toBe(LABELS.fullscreenEnter);
  });

  it('요청이 거부되어도 상태가 그대로이고 거부를 삼킨다. 떼면 fullscreenchange를 더 듣지 않는다', async () => {
    const state = fakeFullscreen(true);
    const k = kit();
    (k.root as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = () =>
      Promise.reject(new TypeError('denied'));
    const fs = control(k, LABELS.fullscreenEnter) as HTMLButtonElement;
    fs.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(fs.getAttribute('aria-label')).toBe(LABELS.fullscreenEnter);
    const off = vi.spyOn(document, 'removeEventListener');
    k.destroy();
    expect(off.mock.calls.some(([type]) => type === 'fullscreenchange')).toBe(true);
    state.element = null;
  });
});
