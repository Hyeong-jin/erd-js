// @vitest-environment happy-dom
// SPEC-UI-001 M4 F6 구역 이동과 속성 패널 Escape 복귀 (REQ-UI-012, design.md §4.6.1, 결정 D-9).
// 엔진 키보드 초점(getFocus·setFocus)과 선택은 kit이 흉내 낸다. 실제 엔진과의 연결(F6 전파, 2단계 이동)은 e2e/ui-a11y.spec.ts가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import type { UiPartFactory } from '../../src/ui/types.js';
import { key, type Kit, mountKit, preferFloating, typeInto } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const active = (): Element | null => document.activeElement;
const f6 = (shiftKey = false): KeyboardEvent => key(active() as HTMLElement, 'F6', { shiftKey });
const calls = (k: Kit, name: string) => k.calls.filter((c) => c.name === name);
const field = (k: Kit, name: string): HTMLInputElement =>
  k.part('inspector').querySelector<HTMLInputElement>(`[data-field="${name}"]`) as HTMLInputElement;
const SELECTION_CHANGERS = ['focusElement', 'execute', 'load', 'undo', 'redo'];

describe('F6 / Shift+F6 순환 (design.md §4.6.1)', () => {
  // SPEC-CANVAS-001 design.md §13.2: 아래 편집 도구 막대가 속성 패널(보기 카드) 다음 구역이다
  it('F6은 캔버스 → 속성 패널 → 편집 도구 막대 → 툴바 → 캔버스, Shift+F6은 그 반대로 돌고 키의 기본 동작을 막는다', () => {
    // 선택 없음 패널 틀로 들어가는 차례를 보려고 'show'(기본은 비었을 때 숨김, 2026-12-09)
    const k = kit({ ui: { inspectorWhenEmpty: 'show' } });
    k.host.focus();
    expect(f6().defaultPrevented).toBe(true);
    expect(active()).toBe(k.part('inspector')); // 선택 없음 → 패널 틀
    f6();
    expect(active()?.getAttribute('aria-label')).toBe(LABELS.toolSelect); // 막대 roving 현재 단추
    f6();
    expect(active()?.getAttribute('aria-label')).toBe(LABELS.undo); // 툴바 roving 현재 버튼
    expect(active()?.getAttribute('tabindex')).toBe('0');
    f6();
    expect(active()).toBe(k.host);
    f6(true);
    expect(active()?.closest('[data-erd-part]')?.getAttribute('data-erd-part')).toBe('toolbar');
    f6(true);
    expect(active()?.closest('[data-erd-part]')?.getAttribute('data-erd-part')).toBe('editTools');
    f6(true);
    expect(active()).toBe(k.part('inspector'));
    f6(true);
    expect(active()).toBe(k.host);
  });

  it('구역 이동은 선택을 바꾸지 않는다. 선택이 하나면 속성 패널의 첫 입력칸(논리명)으로 들어간다', async () => {
    const k = kit();
    k.select(['orders']);
    await k.frame();
    k.host.focus();
    f6();
    expect(active()).toBe(field(k, 'logicalName'));
    f6(); // 편집 도구 막대
    f6(); // 툴바
    f6();
    expect(active()).toBe(k.host);
    expect(k.editor.getSelection()).toEqual(['orders']);
    expect(k.calls.filter((c) => SELECTION_CHANGERS.includes(c.name))).toEqual([]);
  });

  it('선택이 바뀐 직후(프레임 반영 전)의 F6도 지금 선택의 입력칸으로 들어간다', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    k.host.focus();
    k.select(['orders.memo']);
    f6();
    expect(active()).toBe(field(k, 'logicalName'));
    expect(
      k.part('inspector').querySelector('[data-erd-kind]')?.getAttribute('data-erd-kind'),
    ).toBe('column');
  });

  it('캔버스로 돌아올 때 엔진 초점을 되돌린다: 떠날 때 기록한 값이 같은 요소면 그 값(수준·들어간 테이블)을 쓴다', async () => {
    const k = kit();
    k.editor.setFocus({ kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    k.select(['orders.memo']);
    await k.frame();
    k.host.focus();
    f6(true); // 툴바
    f6(); // 캔버스
    expect(active()).toBe(k.host);
    const last = calls(k, 'setFocus').at(-1)?.args[0];
    expect(last).toEqual({ kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    expect(k.editor.getSelection()).toEqual(['orders.memo']);
  });

  it('선택이 하나이고 기록한 초점과 다른 요소면 그 요소 ID로 되돌린다. 선택이 없으면 기록한 값, 둘 다 없으면 되돌리지 않는다', async () => {
    const k = kit();
    k.host.focus();
    f6();
    f6(true); // 캔버스(선택 없음, 기록 없음)
    expect(calls(k, 'setFocus')).toHaveLength(0);
    k.editor.setFocus('member');
    f6(); // 떠나며 member 기록
    k.select(['r1']);
    await k.frame();
    f6(true);
    expect(calls(k, 'setFocus').at(-1)?.args[0]).toBe('r1');
    expect(k.editor.getFocus()).toMatchObject({
      kind: 'relationship',
      id: 'r1',
      tableId: 'orders',
    });
    k.select([]);
    f6();
    f6(true);
    expect(calls(k, 'setFocus').at(-1)?.args[0]).toMatchObject({ id: 'r1' });
  });

  it('여럿을 선택했거나 그룹·지워진 요소면 선택 대신 기록한 값을 쓰고, 기록한 요소가 지워졌으면 되돌리지 않는다', () => {
    const k = kit();
    k.editor.setFocus('member');
    k.host.focus();
    f6();
    k.select(['member', 'orders']);
    f6(true);
    expect(calls(k, 'setFocus').at(-1)?.args[0]).toMatchObject({ id: 'member' });
    f6();
    k.editor.execute({ type: 'removeTable', tableId: 'member' });
    k.select(['gone']);
    const before = calls(k, 'setFocus').length;
    f6(true);
    expect(calls(k, 'setFocus')).toHaveLength(before);
    expect(active()).toBe(k.host);
  });
});

describe('없는 구역은 건너뛴다', () => {
  it('속성 패널이 꺼지면 보기 도구 줄의 첫 컨트롤(접기 토글)이 속성 패널 구역의 진입 대상이다(SPEC-VIEW-001 design.md §3.7)', () => {
    const k = kit({ ui: { inspector: false } });
    k.host.focus();
    f6();
    expect(active()?.getAttribute('aria-label')).toBe(LABELS.minimapToggle);
    f6(true);
    expect(active()).toBe(k.host);
  });

  it('속성 패널과 확대 버튼이 모두 꺼지면 캔버스 다음은 편집 도구 막대, 막대도 꺼지면 툴바다', () => {
    const k = kit({ ui: { inspector: false, zoomButtons: false } });
    k.host.focus();
    f6();
    expect(active()?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot')).toBe('editTools');
    const n = kit({ ui: { inspector: false, zoomButtons: false, editTools: false } });
    n.host.focus();
    f6();
    expect(active()?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot')).toBe('toolbar');
  });

  it('캔버스 말고 구역이 없으면 F6은 아무것도 하지 않고 기본 동작도 막지 않는다', () => {
    const k = kit({
      ui: { inspector: false, zoomButtons: false, toolbar: false, editTools: false },
    });
    k.host.focus();
    const event = f6();
    expect(event.defaultPrevented).toBe(false);
    expect(active()).toBe(k.host);
  });

  it('교체된 부품은 호스트 부품 자리가 구역이다(첫 컨트롤로 들어간다)', () => {
    const hostInspector: UiPartFactory = (slot) => {
      const b = document.createElement('button');
      b.textContent = 'host';
      slot.appendChild(b);
      return () => b.remove();
    };
    const k = kit({ ui: { inspector: hostInspector } });
    k.host.focus();
    f6();
    expect(active()?.textContent).toBe('host');
    key(active() as HTMLElement, 'Escape');
    expect(active()).toBe(k.host);
  });
});

describe('구역 밖·조합 중', () => {
  it('인라인 편집기 입력칸은 구역이 아니라 F6을 처리하지 않는다', () => {
    const k = kit();
    k.nameRects.set('member', { x: 10, y: 10, width: 40, height: 12 });
    k.select(['member']);
    k.host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 20, clientY: 15 }));
    const input = k.part('inlineEditor').querySelector('input') as HTMLInputElement;
    expect(active()).toBe(input);
    expect(key(input, 'F6').defaultPrevented).toBe(false);
    expect(active()).toBe(input);
  });

  it('한글 조합 중의 F6은 처리하지 않는다', () => {
    const k = kit();
    k.host.focus();
    expect(key(k.host, 'F6', { isComposing: true }).defaultPrevented).toBe(false);
    expect(active()).toBe(k.host);
  });

  it('가져오기·내보내기 메뉴는 툴바 구역이다: 메뉴 안의 F6은 캔버스로 간다', () => {
    const k = kit();
    (k.part('toolbar').querySelector(`[aria-label="${LABELS.filePanel}"]`) as HTMLElement).click();
    expect(k.part('importExportMenu').contains(active())).toBe(true);
    f6();
    expect(active()).toBe(k.host);
  });
});

describe('속성 패널 Escape 복귀 (REQ-UI-012 셋째 문장)', () => {
  it('확정하지 않은 값을 되돌리고 캔버스로 돌아가며, 엔진 초점은 패널이 보이던 요소이고 선택·모델은 그대로다', async () => {
    const k = kit();
    k.select(['orders']);
    await k.frame();
    k.host.focus();
    f6();
    const logical = field(k, 'logicalName');
    typeInto(logical, '쓰다 만 값');
    const event = key(logical, 'Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(active()).toBe(k.host);
    expect(logical.value).toBe('주문');
    expect(k.editor.getFocus()).toMatchObject({ kind: 'table', id: 'orders' });
    expect(k.editor.getSelection()).toEqual(['orders']);
    expect(calls(k, 'execute')).toHaveLength(0);
  });

  it('Enter로 확정한 뒤의 Escape도 캔버스로 돌아간다(명령은 Enter의 하나뿐)', async () => {
    const k = kit();
    k.select(['orders']);
    await k.frame();
    k.host.focus();
    f6();
    const logical = field(k, 'logicalName');
    typeInto(logical, '주문2');
    key(logical, 'Enter');
    key(logical, 'Escape');
    expect(active()).toBe(k.host);
    expect(calls(k, 'execute')).toHaveLength(1);
  });

  it('확대 버튼에서의 Escape와 한글 조합 중의 Escape는 캔버스로 돌아가지 않는다', async () => {
    const k = kit();
    k.select(['orders']);
    await k.frame();
    const zoomIn = k.part('zoomButtons').querySelector('button') as HTMLButtonElement;
    zoomIn.focus();
    key(zoomIn, 'Escape');
    expect(active()).toBe(zoomIn);
    const logical = field(k, 'logicalName');
    logical.focus();
    key(logical, 'Escape', { isComposing: true });
    expect(active()).toBe(logical);
  });
});

describe('속성 패널을 다시 그려도 초점은 구역 안에 남는다 (design.md §4.6.1)', () => {
  it('입력칸에 초점이 있는 채로 선택이 바뀌면 새 요소의 첫 입력칸으로 옮긴다(테이블 수준 Tab 경계 이탈 직후)', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    field(k, 'logicalName').focus();
    k.select(['orders']);
    await k.frame();
    expect(active()).toBe(field(k, 'logicalName'));
    expect(field(k, 'logicalName').value).toBe('주문');
  });
});

describe('해제', () => {
  it('UI를 떼면 F6은 아무것도 하지 않는다(UI 없는 호스트는 F6을 자기 용도로 쓸 수 있다)', () => {
    const k = kit();
    k.ui.destroy();
    k.host.focus();
    expect(key(k.host, 'F6').defaultPrevented).toBe(false);
  });
});

describe('SPEC-UI-002 숨은 속성 패널은 건너뛴다 (REQ-UIH-013, design.md §6.3)', () => {
  it('AC-UIH-014 (1) inspectorWhenEmpty: hide이고 선택이 없으면 F6이 보기 도구 줄 첫 컨트롤(접기 토글)로 들어가고 선택은 그대로다', () => {
    const k = kit({ ui: { inspectorWhenEmpty: 'hide' } });
    expect(k.part('inspector').hidden).toBe(true);
    k.host.focus();
    expect(f6().defaultPrevented).toBe(true);
    expect(active()?.getAttribute('aria-label')).toBe(LABELS.minimapToggle);
    expect(active()?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot')).toBe('zoomButtons');
    expect(k.editor.getSelection()).toEqual([]);
    expect(k.calls.filter((c) => SELECTION_CHANGERS.includes(c.name))).toEqual([]);
  });

  it('숨은 패널에 확대 버튼도 없으면 속성 패널 구역을 건너뛰어 다음 구역(편집 도구 막대)으로 간다', () => {
    const k = kit({ ui: { inspectorWhenEmpty: 'hide', zoomButtons: false } });
    k.host.focus();
    f6();
    expect(active()?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot')).toBe('editTools');
  });

  it('선택이 생긴 직후(프레임 반영 전)의 F6은 보이게 된 패널의 첫 입력칸으로 들어간다', () => {
    const k = kit({ ui: { inspectorWhenEmpty: 'hide' } });
    k.host.focus();
    k.select(['member']);
    f6();
    expect(k.part('inspector').hidden).toBe(false);
    expect(active()).toBe(field(k, 'logicalName'));
  });
});
