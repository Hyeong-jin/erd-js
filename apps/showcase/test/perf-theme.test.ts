// 성능 쪽 편집기도 페이지의 밝음·어두움 색 계획을 따른다(SPEC-SITE-003 M4 F-06 나머지).
// 측정에 일을 더하지 않는다: 테마는 편집기를 만들 때 옵션으로 넘기고(그리기 일은 같다), 측정·불러오기 중에 색 계획이 바뀌면
// 끝난 뒤에 건다. happy-dom에는 WebGL2가 없으므로 환경 탐침·createErd·데이터 준비를 대역으로 바꾼다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../src/i18n/i18n';

const editors: { options: Record<string, unknown>; setTheme: ReturnType<typeof vi.fn> }[] = [];

vi.mock('../src/perf/environment', () => ({
  probeEnvironment: () => ({ webgl2: true, renderer: 'test GPU', devicePixelRatio: 1 }),
}));
vi.mock('@erd-js/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/core')>()),
  createErd: (_host: HTMLElement, options: Record<string, unknown>) => {
    const editor = { options, setTheme: vi.fn(), release: vi.fn() };
    editors.push(editor);
    return editor;
  },
}));
vi.mock('../src/perf/dataset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/perf/dataset')>()),
  createDatasetSource: () => ({
    prepare: () => ({
      schema: { tables: [], relationships: [] },
      timings: { generateMs: 1, subsetMs: 1, layoutMs: 1 },
    }),
    clear: () => undefined,
  }),
}));

const { default: performancePage } = await import('../src/pages/performance');

const QUERY = '(prefers-color-scheme: dark)';

const fakeScheme = (dark: boolean) => {
  let listener: (() => void) | null = null;
  const mql = {
    matches: dark,
    media: QUERY,
    addEventListener: (_type: string, fn: () => void) => {
      listener = fn;
    },
    removeEventListener: (_type: string, fn: () => void) => {
      if (listener === fn) listener = null;
    },
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(mql as unknown as MediaQueryList);
  return {
    change(next: boolean): void {
      mql.matches = next;
      listener?.();
    },
    listening: (): boolean => listener !== null,
  };
};

const frames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i += 1) await new Promise((r) => requestAnimationFrame(r));
};

afterEach(() => {
  editors.length = 0;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('performance page follows the colour scheme (SPEC-SITE-003 F-06)', () => {
  it('creates the editor in the current theme and applies later changes only when nothing is running', async () => {
    const scheme = fakeScheme(true);
    const main = document.createElement('main');
    document.body.append(main);
    const t = (key: Parameters<typeof translate>[1]) => translate('en', key);
    const cleanup = performancePage.mount(main, { lang: 'en', t, navigate: () => undefined });
    const load = [...main.querySelectorAll('button')].find(
      (b) => b.textContent === t('perf.load.button'),
    ) as HTMLButtonElement;
    expect(load.disabled).toBe(false);
    load.click();
    // 불러오는 동안(준비 전 두 프레임) 색 계획이 바뀌면 새 편집기가 바뀐 테마로 만들어진다
    scheme.change(false);
    await frames(8);
    expect(editors).toHaveLength(1);
    expect(editors[0]?.options.theme).toBe('light');
    // 측정 옵션은 그대로다(스키마·글꼴, 테마만 더함)
    expect(Object.keys(editors[0]?.options ?? {}).sort()).toEqual(['fonts', 'schema', 'theme']);
    expect(editors[0]?.setTheme).not.toHaveBeenCalled();
    // 아무것도 돌지 않을 때 바뀌면 바로 건다
    scheme.change(true);
    expect(editors[0]?.setTheme).toHaveBeenLastCalledWith('dark');
    cleanup();
    expect(scheme.listening()).toBe(false);
  });
});
