// @vitest-environment happy-dom
// AC-PLG2-008 (SPEC-PLUGIN-002 REQ-PLG2-008, design.md §5.4): 토스트와 루트 알림 영역. 인스펙터 부품을 꺼도 된다. 글은 루트의
// [data-erd-announcer][aria-live=polite]에 쓰이고(같은 글도 비운 뒤 다음 프레임에 다시 씀), 보이는 토스트에는 조작 요소가 없고 5초 뒤 사라진다.
// 속성 패널 알림 영역([data-erd-live])에는 쓰지 않는다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import type { UiOptions } from '../../src/ui/types.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const k of kits) k.destroy();
  kits = [];
});

let toast: ((text: string) => void) | null = null;
const toastPlugin = {
  manifest: manifestOf('t.test', ['dialog'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: { ui: { toast(text: string): void } }) {
      toast = (text) => context.ui.toast(text);
    },
  },
};

async function setup(ui: UiOptions): Promise<Kit> {
  const k = mountKit({ ui });
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins: [toastPlugin] });
  runtime.attach(k.editor);
  await k.frame();
  return k;
}

describe('토스트와 알림 영역 — AC-PLG2-008', () => {
  for (const [name, ui] of [
    ['기본 편집기', {}],
    ['인스펙터 false', { inspector: false }],
  ] as const) {
    it(`${name}: 알림 영역에 두 번 쓰이고(둘째도 비운 뒤), 토스트에 조작 요소가 없고, 5초 뒤 사라진다`, async () => {
      const k = await setup(ui);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
      const announcer = k.root.querySelector('[data-erd-announcer]') as HTMLElement;
      expect(announcer.getAttribute('aria-live')).toBe('polite');
      toast?.('적용함');
      vi.advanceTimersByTime(20);
      expect(announcer.textContent).toBe('적용함');
      toast?.('적용함');
      expect(announcer.textContent).toBe('');
      vi.advanceTimersByTime(20);
      expect(announcer.textContent).toBe('적용함');
      const shown = k.root.querySelectorAll('[data-erd-toast]');
      expect(shown).toHaveLength(1);
      expect(shown[0]?.textContent).toBe('적용함');
      expect(shown[0]?.hasAttribute('role')).toBe(false);
      expect(shown[0]?.querySelectorAll('button,a,input')).toHaveLength(0);
      vi.advanceTimersByTime(5000);
      expect(k.root.querySelector('[data-erd-toast]')).toBeNull();
      for (const live of k.root.querySelectorAll('[data-erd-live]')) {
        expect(live.textContent).not.toContain('적용함');
      }
    });
  }
});
