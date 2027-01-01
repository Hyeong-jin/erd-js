// @vitest-environment happy-dom
// SPEC-UI-002 M2 바깥 툴바와 메뉴 버튼 (REQ-UIH-007~011, design.md §4·DD5~DD7).
// AC-UIH-008 (1)·(4), AC-UIH-009 DOM, AC-UIH-010 (2), AC-UIH-011, AC-UIH-012를 happy-dom에서 본다.
// 넘침 배치·메뉴 위치·F6 구역 순서의 실제 브라우저 동작은 e2e/ui-toolbar-container.spec.ts가 본다.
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

/** 호스트의 툴바 컨테이너 div#bar: 호스트의 다른 자식 span#mine 하나, 호스트가 단 속성·인라인 스타일 */
function makeBar(): HTMLElement {
  const bar = document.createElement('div');
  bar.id = 'bar';
  bar.className = 'host-bar';
  bar.setAttribute('style', 'display:flex;gap:8px');
  const mine = document.createElement('span');
  mine.id = 'mine';
  mine.textContent = '호스트 글자';
  bar.appendChild(mine);
  return bar;
}

/** 에디터 루트 앞에 둔 컨테이너(AC-UIH-008의 구성) */
const barBeforeRoot =
  (extra: UiOptions = {}) =>
  (root: HTMLElement): UiOptions => {
    const bar = makeBar();
    root.before(bar);
    return { ...extra, toolbarContainer: bar };
  };

const bar = (): HTMLElement => document.getElementById('bar') as HTMLElement;
const toolbarSlot = (): HTMLElement =>
  document.querySelector('[data-erd-slot="toolbar"]') as HTMLElement;
const importExportButtons = (within: Element): number =>
  within.querySelectorAll(`[aria-label="${LABELS.filePanel}"]`).length;

/** 호스트 툴바 부품: 자리 안에 표시 요소 하나 */
const hostToolbar: UiPartFactory = (slot) => {
  const el = slot.ownerDocument.createElement('div');
  el.dataset.hostPart = 'toolbar';
  slot.appendChild(el);
  return () => el.remove();
};
/** 호스트 메뉴 부품: 자리 안에 표시 요소 하나 */
const hostMenu: UiPartFactory = (slot) => {
  const el = slot.ownerDocument.createElement('div');
  el.dataset.hostPart = 'importExportMenu';
  slot.appendChild(el);
  return () => el.remove();
};

describe('AC-UIH-008 바깥 툴바 배치 (REQ-UIH-007)', () => {
  it('AC-UIH-008 (1) 툴바 자리가 #bar의 마지막 자식이고 #mine은 그 앞에 그대로, 루트의 첫 자식은 캔버스 호스트, 자리는 relative·z-index 2', () => {
    const k = kit({ prepare: barBeforeRoot() });
    const slot = toolbarSlot();
    expect(bar().lastElementChild).toBe(slot);
    expect([...bar().children].map((c) => c.id || c.getAttribute('data-erd-slot'))).toEqual([
      'mine',
      'toolbar',
    ]);
    expect(k.root.firstElementChild).toBe(k.host);
    expect(k.root.querySelector('[data-erd-slot="toolbar"]')).toBeNull();
    const style = getComputedStyle(slot);
    expect(style.position).toBe('relative');
    expect(style.zIndex).toBe('2');
    expect(k.ui.slot('toolbar')).toBe(slot);
    // 내장 툴바 부품은 컨테이너 안 자리에 그대로 있다(버튼·roving 현재 컨트롤)
    expect(slot.querySelector('[data-erd-part="toolbar"] [tabindex="0"]')).not.toBeNull();
  });

  it('AC-UIH-008 (4) 툴바 부품을 호스트 생성 함수로 바꿔도 호스트 부품이 컨테이너 안 툴바 자리에 있다', () => {
    kit({ prepare: barBeforeRoot({ toolbar: hostToolbar }) });
    const host = document.querySelector('[data-host-part="toolbar"]');
    expect(host?.parentElement).toBe(toolbarSlot());
    expect(bar().lastElementChild).toBe(toolbarSlot());
  });
});

describe('AC-UIH-009 바깥 툴바의 메뉴 자리 (REQ-UIH-008)', () => {
  it('AC-UIH-009 DOM 메뉴 자리가 툴바 자리의 자식이고 에디터 루트에는 없다', () => {
    const k = kit({ prepare: barBeforeRoot() });
    const menuSlot = k.ui.slot('importExportMenu');
    expect(menuSlot?.parentElement).toBe(toolbarSlot());
    expect(k.root.querySelector('[data-erd-slot="importExportMenu"]')).toBeNull();
    // 인라인 꼴은 루트 안일 때와 같다(절대 위치, 메뉴 변수)
    expect(menuSlot?.style.position).toBe('absolute');
    expect(menuSlot?.style.cssText).toContain('--erd-ui-menu-top');
  });
});

describe('AC-UIH-010 바깥 툴바의 키보드 (REQ-UIH-009)', () => {
  // SPEC-CANVAS-001 design.md §13.2: 툴바 앞 구역은 아래 편집 도구 막대, 그 앞이 속성 패널이다
  it('REQ-UIH-009 루트 밖 툴바 자리에서 누른 F6은 캔버스로, Shift+F6은 편집 도구 막대 → 속성 패널로 옮기고 선택을 바꾸지 않는다', async () => {
    const k = kit({ prepare: barBeforeRoot() });
    expect(k.root.contains(toolbarSlot())).toBe(false);
    k.select(['orders']);
    await k.frame();
    const current = toolbarSlot().querySelector<HTMLElement>('[tabindex="0"]') as HTMLElement;
    current.focus();
    expect(key(current, 'F6').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(k.host);
    current.focus();
    expect(key(current, 'F6', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(k.part('editTools').contains(document.activeElement)).toBe(true);
    key(document.activeElement as HTMLElement, 'F6', { shiftKey: true });
    expect(k.part('inspector').contains(document.activeElement)).toBe(true);
    expect(k.editor.getSelection()).toEqual(['orders']);
  });

  it('AC-UIH-010 (2) 컨테이너가 에디터 루트 안이면 툴바 버튼의 F6이 캔버스로 한 구역만 옮긴다(처리기가 두 번 돌지 않음)', async () => {
    const k = kit({
      prepare: (root) => {
        const container = makeBar();
        root.prepend(container);
        return { toolbarContainer: container };
      },
    });
    expect(bar().lastElementChild).toBe(toolbarSlot());
    expect(k.root.contains(toolbarSlot())).toBe(true);
    k.select(['orders']);
    await k.frame();
    const current = toolbarSlot().querySelector<HTMLElement>('[tabindex="0"]') as HTMLElement;
    current.focus();
    const before = k.calls.filter((c) => c.name === 'setFocus').length;
    expect(key(current, 'F6').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(k.host);
    // 캔버스로 돌아올 때 엔진 초점을 되돌리는 setFocus가 한 번만 불린다
    expect(k.calls.filter((c) => c.name === 'setFocus').length - before).toBe(1);
    expect(k.editor.getSelection()).toEqual(['orders']);
  });
});

describe('AC-UIH-011 해제와 잘못된 컨테이너 (REQ-UIH-010)', () => {
  it('AC-UIH-011 (1) 해제하면 #bar에는 #mine만 남고 #bar의 속성·인라인 스타일이 그대로이며 문서에 자리가 없다', () => {
    const k = kit({ prepare: barBeforeRoot() });
    const attributes = (): string[][] => [...bar().attributes].map((a) => [a.name, a.value]);
    const before = attributes();
    k.destroy();
    expect([...bar().children].map((c) => c.id)).toEqual(['mine']);
    expect(attributes()).toEqual(before);
    expect(bar().getAttribute('style')).toBe('display:flex;gap:8px');
    expect(document.querySelector('[data-erd-slot]')).toBeNull();
  });

  const invalid: readonly [string, (root: HTMLElement, host: HTMLElement) => unknown][] = [
    ['null', () => null],
    ["문자열 '#bar'", (root) => (root.before(makeBar()), '#bar')],
    ['캔버스 호스트', (_root, host) => host],
    ['캔버스 호스트 안의 div', (_root, host) => host.appendChild(document.createElement('div'))],
  ];
  for (const [name, value] of invalid) {
    it(`AC-UIH-011 (2) toolbarContainer가 ${name}이면 예외 없이 무시하고 툴바 자리가 루트 안 캔버스 호스트 앞이다`, () => {
      const k = kit({
        prepare: (root, host) => ({
          toolbarContainer: value(root, host) as HTMLElement,
        }),
      });
      const slot = toolbarSlot();
      expect(document.querySelectorAll('[data-erd-slot="toolbar"]')).toHaveLength(1);
      expect(slot.parentElement).toBe(k.root);
      expect(slot.compareDocumentPosition(k.host) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(k.ui.slot('importExportMenu')?.parentElement).toBe(k.root);
      expect(slot.style.position).toBe('absolute');
    });
  }
});

describe('AC-UIH-012 죽은 가져오기·내보내기 버튼 자동 숨김 (REQ-UIH-011)', () => {
  /** 툴바 내용 폭을 흉내 낸다(toolbar-overflow.test.ts와 같은 규칙): 직속 묶음 하나 100px, "더 보기" 40px, 보이는 폭 0 */
  const narrow = async (k: Kit): Promise<void> => {
    const toolbar = k.part('toolbar');
    Object.defineProperty(toolbar, 'clientWidth', { configurable: true, get: () => 0 });
    Object.defineProperty(toolbar, 'scrollWidth', {
      configurable: true,
      get: () =>
        [...toolbar.children]
          .filter((c) => !(c as HTMLElement).hidden && !c.hasAttribute('data-erd-overflow'))
          .reduce((sum, c) => sum + (c.getAttribute('aria-label') === LABELS.more ? 40 : 100), 0),
    });
    window.dispatchEvent(new Event('resize'));
    await k.frame();
  };
  const cases: readonly [string, Parameters<typeof mountKit>[0], number][] = [
    ['(가) 기본', {}, 1],
    ['(나) readOnly 기본', { readOnly: true }, 1],
    ['(다) importExportMenu: false', { ui: { importExportMenu: false } }, 0],
    ['(라) importExportMenu: 호스트 생성 함수', { ui: { importExportMenu: hostMenu } }, 1],
  ];
  for (const [name, options, count] of cases) {
    it(`AC-UIH-012 ${name}: 툴바의 파일 단추 ${count}개(좁은 폭에서도 넘침 메뉴로 가지 않음, SPEC-UI-003 W3)`, async () => {
      const k = kit(options);
      expect(importExportButtons(k.part('toolbar'))).toBe(count);
      await narrow(k);
      const overflow = k.part('toolbar').querySelector('[data-erd-overflow]') as HTMLElement;
      // 넘침 단위가 첫 묶음 말고 모두 "더 보기"로 갔다
      expect(overflow.children.length).toBeGreaterThan(0);
      expect(importExportButtons(k.part('toolbar'))).toBe(count);
      expect(importExportButtons(overflow)).toBe(0);
    });
  }

  it('AC-UIH-012 (라) 호스트 메뉴 부품은 메뉴 자리에 그대로 붙는다', () => {
    const k = kit({ ui: { importExportMenu: hostMenu } });
    expect(document.querySelector('[data-host-part="importExportMenu"]')?.parentElement).toBe(
      k.ui.slot('importExportMenu'),
    );
  });
});
