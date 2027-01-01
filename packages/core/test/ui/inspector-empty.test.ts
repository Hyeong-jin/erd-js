// @vitest-environment happy-dom
// SPEC-UI-002 M3 속성 패널 비었을 때 숨김 (REQ-UIH-012·014·015, design.md §6.2·DD8).
// AC-UIH-013 (1)·(2), AC-UIH-015, AC-UIH-016을 happy-dom에서 본다. 캔버스 누름으로 숨기는 실제 브라우저 동작(AC-UIH-013 (3))은
// e2e/ui-hide.spec.ts가 본다. 선택과 selectionchange는 kit이 엔진 대신 흉내 낸다.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import type { UiOptions, UiPartFactory } from '../../src/ui/types.js';
import { key, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  document.body.replaceChildren();
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const HIDE: UiOptions = { inspectorWhenEmpty: 'hide' };
const slotOf = (k: Kit, part: string): HTMLElement | null =>
  k.root.querySelector<HTMLElement>(`[data-erd-slot="${part}"]`);
const liveOf = (k: Kit): HTMLElement =>
  k.root.querySelector<HTMLElement>('[data-erd-live][aria-live="polite"]') as HTMLElement;
/** 요소와 그 조상(문서까지)에 hidden 속성이나 계산된 display:none이 있는가 */
const hiddenOnPath = (node: HTMLElement): boolean => {
  for (let at: HTMLElement | null = node; at; at = at.parentElement) {
    if (at.hidden || getComputedStyle(at).display === 'none') return true;
  }
  return false;
};

describe('AC-UIH-013 선택이 없을 때 숨김 (REQ-UIH-012)', () => {
  it('AC-UIH-013 (1) 붙인 직후 패널이 hidden이고, T1을 고른 뒤 프레임 하나에 T1 내용과 함께 보이며, 지운 뒤 다시 hidden이다', async () => {
    const k = kit({ ui: HIDE });
    const panel = k.part('inspector');
    expect(panel.hidden).toBe(true);
    k.select(['member']);
    await k.frame();
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain('member');
    k.select([]);
    await k.frame();
    expect(panel.hidden).toBe(true);
  });

  it('AC-UIH-013 (2) 패널 첫 입력칸에 초점이 있는 채로 선택이 비면 초점이 캔버스 호스트로 가고 선택은 [] 그대로다', async () => {
    const k = kit({ ui: HIDE });
    k.select(['member']);
    await k.frame();
    const first = k
      .part('inspector')
      .querySelector<HTMLInputElement>('[data-erd-body] input') as HTMLInputElement;
    first.focus();
    expect(document.activeElement).toBe(first);
    k.select([]);
    await k.frame();
    expect(k.part('inspector').hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
    expect(k.editor.getSelection()).toEqual([]);
    expect(k.calls.filter((c) => ['focusElement', 'clearSelection'].includes(c.name))).toEqual([]);
  });
});

describe('AC-UIH-015 숨은 동안 선택 알림 (REQ-UIH-014)', () => {
  it('AC-UIH-015 알림 영역은 속성 패널 자리 안·패널 밖이고, 패널이 hidden인 동안에도 describeSelection()을 알린다', async () => {
    const k = kit({ ui: HIDE });
    const slot = slotOf(k, 'inspector') as HTMLElement;
    const panel = k.part('inspector');
    const live = liveOf(k);
    expect(live).not.toBeNull();
    expect(slot.contains(live)).toBe(true);
    expect(panel.contains(live)).toBe(false);
    k.select(['member']);
    await k.frame();
    expect(live.textContent).toBe(k.editor.describeSelection());
    expect(live.textContent).toBe('selected member');
    k.select([]);
    await k.frame();
    expect(panel.hidden).toBe(true);
    expect(live.textContent).toBe(k.editor.describeSelection());
    expect(live.textContent).toBe('none');
    expect(hiddenOnPath(live)).toBe(false);
  });
});

describe('AC-UIH-016 기본값과 범위 (REQ-UIH-015)', () => {
  const expectToday = (k: Kit): void => {
    const panel = k.part('inspector');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain(LABELS.emptyTitle);
    expect(panel.contains(liveOf(k))).toBe(true);
    k.host.focus();
    key(k.host, 'F6');
    expect(document.activeElement).toBe(panel);
    expect(panel.getAttribute('tabindex')).toBe('-1');
  };

  // 2026-12-09 사용자 결정: 선택이 없을 때 숨김이 기본이다. 'show'일 때만 "선택 없음" 패널이 보인다
  const expectHidden = async (k: Kit): Promise<void> => {
    await k.frame();
    const panel = k.part('inspector');
    expect(panel.hidden).toBe(true);
    expect(panel.contains(liveOf(k))).toBe(false);
  };

  it("AC-UIH-016 (가) 옵션이 없으면 'hide'와 같다: 선택이 없으면 패널이 숨고 알림 영역은 패널 밖이다", async () => {
    await expectHidden(kit());
  });

  it("AC-UIH-016 (나) 모르는 값('nope')도 'hide'와 같다", async () => {
    await expectHidden(kit({ ui: { inspectorWhenEmpty: 'nope' as never } }));
  });

  it('AC-UIH-016 (나-2) \'show\'면 패널이 보이고 "선택 없음"이 있으며 알림 영역이 패널 안, F6 초점은 패널 틀이다', () => {
    expectToday(kit({ ui: { inspectorWhenEmpty: 'show' } }));
  });

  it("AC-UIH-016 (다) 'hide'와 호스트 속성 패널 부품이면 호스트 부품 요소가 자리에 그대로 보이고 hidden이 없다", () => {
    const hostInspector: UiPartFactory = (slot) => {
      const el = document.createElement('div');
      el.dataset.hostPart = 'inspector';
      el.textContent = 'host';
      slot.appendChild(el);
      return () => el.remove();
    };
    const k = kit({ ui: { ...HIDE, inspector: hostInspector } });
    const hostEl = slotOf(k, 'inspector')?.querySelector<HTMLElement>('[data-host-part]');
    expect(hostEl).not.toBeNull();
    expect(hostEl?.hidden).toBe(false);
    expect(hostEl?.hasAttribute('hidden')).toBe(false);
  });

  it("AC-UIH-016 (라) 'hide'와 inspector: false면 속성 패널 자리가 없고 예외가 없다", () => {
    let k: Kit | null = null;
    expect(() => {
      k = kit({ ui: { ...HIDE, inspector: false } });
    }).not.toThrow();
    expect(slotOf(k as unknown as Kit, 'inspector')).toBeNull();
  });
});
