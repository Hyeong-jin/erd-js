// @vitest-environment happy-dom
// AC-PLG2-015·016(코어 쪽) (SPEC-PLUGIN-002 REQ-PLG2-015·016, design.md §7.1·§7.2): 점검 패널.
// web 단계 런타임에 점검 기여가 있으면 패널 erd:checks가 패널 모음 첫째로 생긴다. 항목은 심각도·문구·플러그인 id 글을 단 단추이고,
// 모델이 바뀐 뒤 300 ms 쉬면 다시 점검한다(두 번 바꾸면 1회). 결과 수가 바뀌면 알림 영역에 "점검 결과 N개" 1회. 500개까지 보이고 나머지는 "외 N개".
// 결과를 누르면 공개 focusElement(대상 id)만 부르고, 거짓이면 선택을 바꾸지 않고 "요소를 찾을 수 없습니다"를 알린다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { createPluginRuntime, type PluginEntry } from '../../src/plugins/index.js';
import type { SchemaSnapshot } from '../../src/plugins/snapshot.js';
import { mountKit, type Kit } from '../ui/kit.js';
import { manifestOf } from './runtime-support.js';

let kits: Kit[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const k of kits) k.destroy();
  kits = [];
});

interface Finding {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  target?: { kind: 'table' | 'column' | 'relationship'; id: string };
}

/** 점검 플러그인: 고정 결과 셋 + 물리 이름이 `_x`로 끝나는 테이블마다 하나. 부른 횟수를 센다 */
function checksPlugin(id: string, extra: (schema: SchemaSnapshot) => Finding[] = () => []) {
  const calls = { n: 0 };
  const entry: PluginEntry = {
    manifest: manifestOf(id, ['checks']),
    module: {
      contribute: () => ({
        checks: (schema: SchemaSnapshot): Finding[] => {
          calls.n++;
          return [
            {
              code: `${id}:a`,
              severity: 'error',
              message: '이메일 형식',
              target: { kind: 'column', id: 'member.email' },
            },
            { code: `${id}:b`, severity: 'warning', message: '주석 없음' },
            {
              code: `${id}:c`,
              severity: 'info',
              message: '테이블 이름',
              target: { kind: 'table', id: 'orders' },
            },
            ...schema.tables
              .filter((t) => t.physicalName.endsWith('_x'))
              .map((t): Finding => ({
                code: `${id}:x`,
                severity: 'info',
                message: `끝이 _x: ${t.id}`,
              })),
            ...extra(schema),
          ];
        },
      }),
    },
  };
  return { entry, calls };
}

/** 패널 섹션 하나(다른 플러그인)를 등록하는 web 플러그인: 점검 패널이 그보다 앞인지 본다 */
const panelPlugin: PluginEntry = {
  manifest: manifestOf('a.panel', ['panel'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: {
      ui: { panel(def: { id: string; title: string; render(el: HTMLElement): void }): unknown };
    }) {
      context.ui.panel({ id: 'p', title: '다른 패널', render: () => undefined });
    },
  },
};

const rename = (k: Kit, name: string): void => {
  k.editor.execute({ type: 'updateTable', tableId: 'member', set: { physicalName: name } });
};

const panelOf = (k: Kit): HTMLElement =>
  k.root.querySelector('[data-erd-plugin-panel="/erd:checks"]') as HTMLElement;

async function setup(plugins: PluginEntry[], locale?: string) {
  const k = mountKit();
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins, locale });
  runtime.attach(k.editor);
  await k.frame();
  return { k, runtime };
}

describe('점검 패널 — AC-PLG2-015', () => {
  it('패널 erd:checks가 모음 첫째이고, 항목 셋에 심각도·문구·플러그인 id 글이 있다', async () => {
    const { entry } = checksPlugin('b.checks');
    const { k } = await setup([panelPlugin, entry]);
    const regions = [...k.root.querySelectorAll('[data-erd-plugin-panels] > section')];
    expect(regions.map((r) => r.getAttribute('data-erd-plugin-panel'))).toEqual([
      '/erd:checks',
      'a.panel/p',
    ]);
    const panel = panelOf(k);
    expect(panel.querySelector('h2')?.textContent).toBe('점검');
    const items = [...panel.querySelectorAll('[data-erd-checks-list] button')];
    expect(items.map((b) => b.textContent)).toEqual([
      '오류 · 이메일 형식 · b.checks',
      '경고 · 주석 없음 · b.checks',
      '정보 · 테이블 이름 · b.checks',
    ]);
    expect(pluginUi(k.editor).panels[0]?.id).toBe('erd:checks');
  });

  it('두 번 바꾸면(100 ms 사이) 300 ms 쉰 뒤 runChecks 1회, 결과 수가 바뀌면 알림 1회', async () => {
    const { entry, calls } = checksPlugin('b.checks');
    const { k } = await setup([entry]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
    const announcer = k.root.querySelector('[data-erd-announcer]') as HTMLElement;
    const written: string[] = [];
    new MutationObserver(() => {
      if (announcer.textContent) written.push(announcer.textContent);
    }).observe(announcer, { childList: true, characterData: true, subtree: true });
    const before = calls.n;
    rename(k, 'member_y');
    vi.advanceTimersByTime(100);
    rename(k, 'member_x');
    vi.advanceTimersByTime(299);
    expect(calls.n - before).toBe(0);
    vi.advanceTimersByTime(1);
    expect(calls.n - before).toBe(1);
    vi.advanceTimersByTime(20);
    await Promise.resolve();
    expect(written).toEqual(['점검 결과 4개']);
    expect(panelOf(k).querySelectorAll('[data-erd-checks-list] button')).toHaveLength(4);
    // 개수 알림은 보이는 토스트를 띄우지 않는다
    expect(k.root.querySelector('[data-erd-toast]')).toBeNull();
    // 결과 수가 그대로면 알리지 않는다
    rename(k, 'member_x2');
    rename(k, 'member_x');
    vi.advanceTimersByTime(320);
    await Promise.resolve();
    expect(written).toEqual(['점검 결과 4개']);
  });

  it('600개 결과: 항목 500개와 "외 100개"', async () => {
    const { entry } = checksPlugin('b.checks', () =>
      Array.from({ length: 597 }, (_, i) => ({
        code: 'b.checks:many',
        severity: 'info' as const,
        message: `많음 ${i}`,
      })),
    );
    const { k } = await setup([entry]);
    const panel = panelOf(k);
    expect(panel.querySelectorAll('[data-erd-checks-list] button')).toHaveLength(500);
    expect(panel.querySelector('[data-erd-checks-more]')?.textContent).toBe('외 100개');
  });

  it('결과 0개: "결과 없음", 처음 붙일 때 알림 "점검 결과 0개" 1회', async () => {
    const zero: PluginEntry = {
      manifest: manifestOf('z.checks', ['checks']),
      module: { contribute: () => ({ checks: () => [] }) },
    };
    const k = mountKit();
    kits.push(k);
    const runtime = await createPluginRuntime({ web: true, plugins: [zero] });
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    runtime.attach(k.editor);
    vi.advanceTimersByTime(20);
    expect(k.root.querySelector('[data-erd-announcer]')?.textContent).toBe('점검 결과 0개');
    const panel = panelOf(k);
    expect(panel.querySelector('[data-erd-checks-list]')?.textContent).toBe('결과 없음');
    expect(panel.querySelectorAll('[data-erd-checks-list] button')).toHaveLength(0);
  });

  it('locale en: 영어 문구', async () => {
    const { entry } = checksPlugin('b.checks');
    const { k } = await setup([entry], 'en');
    const panel = panelOf(k);
    expect(panel.querySelector('h2')?.textContent).toBe('Checks');
    expect(panel.querySelector('[data-erd-checks-list] button')?.textContent).toBe(
      'Error · 이메일 형식 · b.checks',
    );
  });

  it('점검 기여·실패·안전 모드·검토 안 됨이 모두 없으면 패널이 없다', async () => {
    const { k } = await setup([panelPlugin]);
    expect(panelOf(k)).toBeNull();
  });

  it('떼면 패널이 사라지고 바뀌어도 다시 점검하지 않는다', async () => {
    const { entry, calls } = checksPlugin('b.checks');
    const k = mountKit();
    kits.push(k);
    const runtime = await createPluginRuntime({ web: true, plugins: [entry] });
    const detach = runtime.attach(k.editor);
    await k.frame();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rename(k, 'member_y');
    detach();
    const before = calls.n;
    vi.advanceTimersByTime(400);
    expect(calls.n).toBe(before);
    expect(pluginUi(k.editor).panels).toEqual([]);
  });
});

describe('결과 → 선택 — AC-PLG2-016 코어 쪽', () => {
  it('대상 있는 결과를 누르면 focusElement(대상)만, 거짓이면 "요소를 찾을 수 없습니다", 대상 없으면 아무것도 안 함', async () => {
    const { entry } = checksPlugin('b.checks');
    const { k } = await setup([entry]);
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const buttons = [
      ...panelOf(k).querySelectorAll<HTMLButtonElement>('[data-erd-checks-list] button'),
    ];
    k.calls.length = 0;
    buttons[0]?.click();
    // 패널이 부른 공개 함수는 focusElement 하나다(뒤의 읽기는 kit 흉내 선택에 속성 패널이 반응한 것)
    expect(k.calls[0]).toEqual({ name: 'focusElement', args: ['member.email'] });
    const CHANGES = new Set([
      'execute',
      'focusElement',
      'setFocus',
      'setViewport',
      'clearSelection',
    ]);
    expect(k.calls.filter((c) => CHANGES.has(c.name))).toHaveLength(1);
    k.calls.length = 0;
    buttons[1]?.click();
    expect(k.calls).toEqual([]);
    k.editor.focusElement = () => false;
    k.select(['orders']);
    buttons[2]?.click();
    vi.advanceTimersByTime(20);
    expect(k.editor.getSelection()).toEqual(['orders']);
    expect(k.root.querySelector('[data-erd-announcer]')?.textContent).toBe(
      '요소를 찾을 수 없습니다',
    );
  });
});
