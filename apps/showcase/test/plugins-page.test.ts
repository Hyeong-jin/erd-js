// 플러그인 페이지 (SPEC-PLUGIN-002 REQ-PLG2-022·019, AC-PLG2-022·AC-PLG2-019 쇼케이스 쪽). happy-dom, 진짜 엔진(그리기 없음)과
// 진짜 플러그인 런타임(web 단계). 폴더 싣기는 Blob URL import()를 happy-dom에서 돌릴 수 없어 폴더 도우미의 importModule만
// 가짜로 바꾼다(정상 폴더는 모듈 객체, 다른 파일을 import하는 폴더는 Blob URL에서 풀리지 않은 것처럼 던짐). Blob URL import() 자체는
// core e2e(e2e/plugin-folder-host.spec.ts, Chromium)가 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageContext } from '../src/page';
import plugins from '../src/pages/plugins';
import { translate, type Lang } from '../src/i18n/i18n';

const spies = vi.hoisted(() => ({
  /** 폴더 도우미가 돌려준 importModule(부른 경로) */
  importModule: vi.fn<(path: string) => void>(),
  /** createPluginRuntime에 넘긴 옵션 */
  runtimeOptions: [] as { safeMode?: boolean; plugins: readonly unknown[] }[],
}));

vi.mock('@erd-js/core/plugins', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@erd-js/core/plugins')>();
  return {
    ...actual,
    createPluginRuntime: (options: Parameters<typeof actual.createPluginRuntime>[0]) => {
      spies.runtimeOptions.push(options as (typeof spies.runtimeOptions)[number]);
      return actual.createPluginRuntime(options);
    },
    createBlobFolderHost: (files: Iterable<File>) => {
      const host = actual.createBlobFolderHost(files);
      return {
        ...host,
        async importModule(path: string): Promise<unknown> {
          spies.importModule(path);
          const text = await host.readText(path);
          // Blob URL에서는 상대 경로 import가 풀리지 않는다(PLUGIN-001 REQ-PLG-003)
          if (/^\s*import\s/m.test(text)) throw new TypeError(`Failed to resolve module ${path}`);
          return { contribute: () => ({ checks: () => [] }) };
        },
      };
    },
  };
});

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const mount = async (lang: Lang = 'en'): Promise<{ main: HTMLElement; cleanup: () => void }> => {
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: plugins.mount(main, ctx(lang)) };
};

const DOMAIN_PANEL = '[data-erd-plugin-panel="@erd-js/plugin-domain/domains"]';
const CHECKS_PANEL = '[data-erd-plugin-panel="/erd:checks"]';

/** 고른 폴더 흉내: 정상 local.ok, core.mjs가 다른 파일을 import하는 local.bad */
const pickedFiles = (): File[] => {
  const file = (path: string, text: string): File => {
    const f = new File([text], path.slice(path.lastIndexOf('/') + 1));
    Object.defineProperty(f, 'webkitRelativePath', { value: path });
    return f;
  };
  const manifest = (id: string): string =>
    JSON.stringify({
      manifestVersion: 1,
      id,
      version: '1.0.0',
      api: '^0.1.0',
      parts: { core: 'core.mjs' },
      contributes: [{ slot: 'checks', scope: ['editor', 'headless'] }],
    });
  return [
    file('picked/local.ok/erd-plugin.json', manifest('local.ok')),
    file(
      'picked/local.ok/core.mjs',
      'export function contribute() { return { checks: () => [] }; }',
    ),
    file('picked/local.bad/erd-plugin.json', manifest('local.bad')),
    file(
      'picked/local.bad/core.mjs',
      "import './helper.mjs';\nexport function contribute() { return {}; }",
    ),
    file('picked/local.bad/helper.mjs', 'export const x = 1;'),
  ];
};

const input = (main: HTMLElement, id: string): HTMLInputElement => {
  const found = main.querySelector<HTMLInputElement>(`#${id}`);
  if (!found) throw new Error(`no #${id}`);
  return found;
};

const toggle = (box: HTMLInputElement): void => {
  box.checked = !box.checked;
  box.dispatchEvent(new Event('change'));
};

const pickFolders = (main: HTMLElement): void => {
  const folder = input(main, 'plugins-folder');
  Object.defineProperty(folder, 'files', { value: pickedFiles(), configurable: true });
  folder.dispatchEvent(new Event('change'));
};

/** 런타임 약속과 붙이기가 끝나도록 차례를 넉넉히 넘긴다 */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  spies.importModule.mockClear();
  spies.runtimeOptions.length = 0;
  window.history.replaceState(null, '', '/plugins');
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
  window.history.replaceState(null, '', '/');
});

describe('/plugins page (AC-PLG2-022)', () => {
  it('(1) has ko and en titles, and mounts an editor with the domain panel', async () => {
    expect(translate('ko', 'page.plugins.title')).toBe('플러그인');
    expect(translate('en', 'page.plugins.title')).toBe('Plugins');

    const { main, cleanup } = await mount('en');
    // 편집기(내장 UI 자리)는 마운트에서 바로 있다
    expect(main.querySelectorAll('.erd-frame [data-erd-slot]').length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(main.querySelector(DOMAIN_PANEL)).not.toBe(null));
    // 도메인 플러그인은 코드 등록이라 폴더 불러오기가 없다
    expect(spies.importModule).not.toHaveBeenCalled();
    expect(spies.runtimeOptions[0]?.safeMode).toBe(false);
    cleanup();
    expect(main.querySelector(DOMAIN_PANEL)).toBe(null);
    expect(main.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
  });

  it('(2) a runtime that resolves after cleanup adds nothing (no editor, no panel)', async () => {
    const { main, cleanup } = await mount('en');
    // 런타임은 만들기 시작했지만 아직 풀리지 않았다
    expect(spies.runtimeOptions).toHaveLength(1);
    expect(main.querySelector(DOMAIN_PANEL)).toBe(null);
    cleanup();
    await settle();
    expect(main.querySelectorAll('[data-erd-plugin-panel]')).toHaveLength(0);
    expect(main.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
    for (const canvas of main.querySelectorAll('.erd-canvas')) {
      expect(canvas.childElementCount).toBe(0);
    }
    expect(document.querySelectorAll('style[data-erd-plugin-style]')).toHaveLength(0);
  });

  it('(3) developer mode loads a folder, shows the not-reviewed band, and reports the folder that imports another file', async () => {
    const { main, cleanup } = await mount('en');
    await vi.waitFor(() => expect(main.querySelector(DOMAIN_PANEL)).not.toBe(null));
    // 개발자 모드는 꺼진 채로 시작하고, 폴더 칸은 켠 동안만 보인다
    const developer = input(main, 'plugins-developer');
    expect(developer.checked).toBe(false);
    expect(input(main, 'plugins-folder').closest('[hidden]')).not.toBe(null);
    toggle(developer);
    const folder = input(main, 'plugins-folder');
    expect(folder.closest('[hidden]')).toBe(null);
    expect(folder.disabled).toBe(false);
    expect(folder.hasAttribute('webkitdirectory')).toBe(true);

    pickFolders(main);
    await vi.waitFor(() => {
      const band = main.querySelector<HTMLElement>('.plugins-unreviewed');
      expect(band?.hidden).toBe(false);
      expect(band?.textContent).toContain('local.ok');
    });
    expect(spies.importModule).toHaveBeenCalledWith('picked/local.ok/core.mjs');
    expect(spies.importModule).toHaveBeenCalledWith('picked/local.bad/core.mjs');
    // 싣기 실패: 페이지 줄과 점검 패널 머리
    const failures = main.querySelector<HTMLElement>('.plugins-failures');
    expect(failures?.hidden).toBe(false);
    expect(failures?.textContent).toContain('local.bad');
    expect(failures?.textContent).toContain('import-failed');
    await vi.waitFor(() => {
      const head = main.querySelector(`${CHECKS_PANEL} [data-erd-checks-status]`);
      expect(head?.textContent).toContain('Not reviewed: local.ok');
      expect(head?.textContent).toContain('local.bad');
    });
    // 도메인 플러그인도 그대로 실린다
    expect(main.querySelector(DOMAIN_PANEL)).not.toBe(null);

    // 개발자 모드를 끄면 폴더 플러그인을 내린다
    toggle(developer);
    await vi.waitFor(() =>
      expect(main.querySelector<HTMLElement>('.plugins-unreviewed')?.hidden).toBe(true),
    );
    expect(main.querySelector<HTMLElement>('.plugins-failures')?.hidden).toBe(true);
    cleanup();
  });

  it('(4) mounting again starts with developer mode off, and nothing is ever stored', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
    const clear = vi.spyOn(Storage.prototype, 'clear');
    const cookie = vi.spyOn(document, 'cookie', 'set');

    const first = await mount('ko');
    await vi.waitFor(() => expect(first.main.querySelector(DOMAIN_PANEL)).not.toBe(null));
    toggle(input(first.main, 'plugins-developer'));
    pickFolders(first.main);
    await vi.waitFor(() =>
      expect(first.main.querySelector<HTMLElement>('.plugins-unreviewed')?.hidden).toBe(false),
    );
    toggle(input(first.main, 'plugins-safe'));
    await settle();
    first.cleanup();
    first.main.remove();

    const second = await mount('ko');
    expect(input(second.main, 'plugins-developer').checked).toBe(false);
    expect(input(second.main, 'plugins-safe').checked).toBe(false);
    expect(input(second.main, 'plugins-folder').closest('[hidden]')).not.toBe(null);
    await vi.waitFor(() => expect(second.main.querySelector(DOMAIN_PANEL)).not.toBe(null));
    second.cleanup();

    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(cookie).not.toHaveBeenCalled();
  });
});

describe('/plugins safe mode (AC-PLG2-019 showcase part)', () => {
  it('?safe=1 starts the runtime in safe mode: no module import, no domain panel', async () => {
    window.history.replaceState(null, '', '/plugins?safe=1');
    const { main, cleanup } = await mount('ko');
    expect(input(main, 'plugins-safe').checked).toBe(true);
    await vi.waitFor(() => {
      const head = main.querySelector(`${CHECKS_PANEL} [data-erd-checks-status]`);
      expect(head?.textContent).toContain('안전 모드: 플러그인을 싣지 않았습니다(1개 건너뜀)');
    });
    expect(spies.runtimeOptions.map((o) => o.safeMode)).toEqual([true]);
    expect(main.querySelector(DOMAIN_PANEL)).toBe(null);
    expect(spies.importModule).not.toHaveBeenCalled();
    // 안전 모드가 이긴다: 개발자 모드를 켜도 폴더 칸은 비활성
    toggle(input(main, 'plugins-developer'));
    expect(input(main, 'plugins-folder').disabled).toBe(true);
    cleanup();
  });

  it('the safe-mode setting remounts with safe mode: folders chosen before are not imported', async () => {
    const { main, cleanup } = await mount('en');
    await vi.waitFor(() => expect(main.querySelector(DOMAIN_PANEL)).not.toBe(null));
    toggle(input(main, 'plugins-developer'));
    pickFolders(main);
    await vi.waitFor(() =>
      expect(main.querySelector<HTMLElement>('.plugins-unreviewed')?.hidden).toBe(false),
    );
    spies.importModule.mockClear();

    toggle(input(main, 'plugins-safe'));
    await vi.waitFor(() => {
      const head = main.querySelector(`${CHECKS_PANEL} [data-erd-checks-status]`);
      expect(head?.textContent).toContain('Safe mode: plugins were not loaded (3 skipped)');
    });
    expect(spies.runtimeOptions.at(-1)?.safeMode).toBe(true);
    expect(spies.importModule).not.toHaveBeenCalled();
    expect(main.querySelector(DOMAIN_PANEL)).toBe(null);
    expect(input(main, 'plugins-folder').disabled).toBe(true);
    expect(main.querySelector<HTMLElement>('.plugins-unreviewed')?.hidden).toBe(true);
    cleanup();
  });
});
