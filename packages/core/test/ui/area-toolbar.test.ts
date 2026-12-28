// @vitest-environment happy-dom
// SPEC-AREA-001 M4 — 툴바에서 영역 선택·만들기가 빠지고 속성 패널 영역 체크는 남는다(AC-AREA-020, REQ-AREA-020, design.md §7.3).
// 탭 바꾸기·만들기는 아래 탭 띠가 맡는다(e2e/area-tabs.spec.ts). 실행 취소 단계는 kit.undoDepth()로 잰다.
import { afterEach, describe, expect, it } from 'vitest';
import type { SubjectArea } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { a0 } from '../support/area-schema.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const area = (k: Kit, id: string): SubjectArea =>
  modelOf(k.editor).subjectAreas.find((a) => a.id === id) as SubjectArea;
const toggle = (input: HTMLInputElement): void => {
  input.checked = !input.checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('AC-AREA-020', () => {
  it('툴바에 영역 선택·"영역 만들기"가 없고, 속성 패널 체크 끄기·켜기는 각각 한 단계(켜기는 바탕 자리 복사)', async () => {
    const k = mountKit({ schema: a0() });
    kits.push(k);
    await k.frame();
    // 툴바 컨트롤 이름을 모두 읽는다(넘침 메뉴·패널 안 포함)
    const names = [...k.part('toolbar').querySelectorAll('[aria-label]')].map((e) =>
      e.getAttribute('aria-label'),
    );
    expect(names).not.toContain(LABELS.subjectArea);
    expect(names).not.toContain(LABELS.newSubjectArea);
    // orders를 고른 뒤 "주문" 체크 끄기: a1에서 빠지고 a1.positions에 orders 키 없음, 한 단계
    k.select(['orders']);
    await k.frame();
    const check = (id: string): HTMLInputElement => {
      const found = k.part('inspector').querySelector<HTMLInputElement>(`[data-area-id="${id}"]`);
      if (!found) throw new Error(`no area check ${id}`);
      return found;
    };
    expect(check('a1').checked).toBe(true);
    const depth = k.undoDepth();
    toggle(check('a1'));
    expect(area(k, 'a1').tableIds).toEqual(['order_item']);
    expect(Object.keys(area(k, 'a1').positions ?? {})).not.toContain('orders');
    expect(k.undoDepth()).toBe(depth + 1);
    // 이어서 "회원" 체크 켜기: a2에 orders, a2.positions.orders = 바탕 자리 (300,0), 한 단계
    await k.frame();
    toggle(check('a2'));
    expect(area(k, 'a2').tableIds).toEqual(['member', 'orders']);
    expect(area(k, 'a2').positions?.['orders']).toEqual({ x: 300, y: 0 });
    expect(k.undoDepth()).toBe(depth + 2);
  });
});
