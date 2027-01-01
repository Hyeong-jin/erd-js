// @vitest-environment happy-dom
// SPEC-LAYOUT-001 AC-LAY-032 (1)(2) 배치 진입점: 툴바 자동 배치 메뉴와 캔버스 메뉴(빈 곳·표 위)의 배치 항목 셋
// (UI-003 §8.1 0.1.27, REL-001 REQ-REL-016 0.6.3, CANVAS-001 REQ-CAN-019 0.1.6).
// 쓰기 가능: "전체 자동 배치"·"선택 자동 배치"·"겹침 풀기", 선택이 없으면 "선택 자동 배치"만 꺼짐. 읽기 전용: 셋 모두 없음.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import { mountKit, type Kit } from './kit.js';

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
const LAYOUT = [LABELS.layoutAll, LABELS.layoutSelection, LABELS.layoutOverlaps];
const control = (k: Kit, label: string): HTMLButtonElement | null =>
  k.part('toolbar').querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const items = (k: Kit): HTMLButtonElement[] => [
  ...k.root.querySelectorAll<HTMLButtonElement>('[data-erd-menu] [role="menuitem"]'),
];
const item = (k: Kit, label: string): HTMLButtonElement | undefined =>
  items(k).find((b) => b.textContent === label);
/** "자동 배치" 줄을 눌러 그 자리에 세 가지를 편다 */
const openLayout = (k: Kit): void => item(k, LABELS.autoLayout)?.click();
const relayouts = (k: Kit) => k.calls.filter((c) => c.name === 'relayout').map((c) => c.args);
/** 보이는(숨은 조상 없는) 컨트롤인가 */
const shown = (e: HTMLElement | null): boolean => e !== null && !e.hidden && !e.closest('[hidden]');

describe('AC-LAY-032 (1) 툴바 자동 배치 메뉴', () => {
  it('쓰기 가능: 항목 셋이 차례대로 있고 선택이 없으면 "선택 자동 배치"만 꺼짐, 누르면 relayout 셋을 부른다', async () => {
    const k = kit();
    const [all, selection, overlaps] = LAYOUT.map((l) => control(k, l));
    expect(all && selection && overlaps).toBeTruthy();
    const menu = (all as HTMLElement).parentElement as HTMLElement;
    expect(
      [...menu.querySelectorAll('[role="menuitem"]')].map((e) => e.getAttribute('aria-label')),
    ).toEqual(LAYOUT);
    expect(all?.disabled).toBe(false);
    expect(selection?.disabled).toBe(true);
    expect(overlaps?.disabled).toBe(false);
    overlaps?.click();
    k.select(['member']);
    await k.frame();
    expect(selection?.disabled).toBe(false);
    expect(overlaps?.disabled).toBe(false);
    all?.click();
    selection?.click();
    overlaps?.click();
    expect(relayouts(k)).toEqual([['overlaps'], ['all'], ['selection'], ['overlaps']]);
  });

  it('읽기 전용: 배치 항목 셋 모두 보이지 않는다', () => {
    const k = kit({ readOnly: true });
    for (const label of LAYOUT) expect(shown(control(k, label)), label).toBe(false);
  });
});

describe('AC-LAY-032 (2) 캔버스 메뉴의 배치 항목', () => {
  it('빈 곳 메뉴(선택 없음): 마지막 "자동 배치"가 셋을 편다. "선택 자동 배치"만 꺼짐. 겹침 풀기를 누르면 relayout("overlaps")와 메뉴 닫힘', async () => {
    const k = kit();
    await k.frame();
    k.emit('contextmenu', { id: null, x: 700, y: 120, source: 'pointer' });
    expect(items(k).at(-1)?.textContent).toBe(LABELS.autoLayout);
    openLayout(k);
    expect(items(k).map((b) => b.textContent)).toEqual(LAYOUT);
    expect(item(k, LABELS.layoutAll)?.disabled).toBe(false);
    expect(item(k, LABELS.layoutSelection)?.disabled).toBe(true);
    expect(item(k, LABELS.layoutOverlaps)?.disabled).toBe(false);
    item(k, LABELS.layoutOverlaps)?.click();
    expect(relayouts(k)).toEqual([['overlaps']]);
    expect(items(k)).toEqual([]);
  });

  it('빈 곳 메뉴(선택 있음): 셋 모두 켜짐, "선택 자동 배치"는 relayout("selection")', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    k.emit('contextmenu', { id: null, x: 700, y: 120, source: 'pointer' });
    openLayout(k);
    for (const label of LAYOUT) expect(item(k, label)?.disabled, label).toBe(false);
    item(k, LABELS.layoutSelection)?.click();
    expect(relayouts(k)).toEqual([['selection']]);
  });

  it('표 위 메뉴: "자동 배치" 뒤에 지우기. 선택 없음이면 "선택 자동 배치"만 꺼짐, 전체 자동 배치는 relayout("all")', async () => {
    const k = kit();
    await k.frame();
    k.emit('contextmenu', { id: 'member', x: 100, y: 100, source: 'pointer' });
    const labels = items(k).map((b) => b.textContent);
    expect(labels.slice(-2)).toEqual([LABELS.autoLayout, LABELS.deleteFromModel]);
    expect(labels[0]).toBe(LABELS.createRelationshipTo);
    openLayout(k);
    expect(item(k, LABELS.layoutSelection)?.disabled).toBe(true);
    item(k, LABELS.layoutAll)?.click();
    expect(relayouts(k)).toEqual([['all']]);
  });

  it('꺼진 항목은 방향키 순회에서 건너뛴다', async () => {
    const k = kit();
    await k.frame();
    k.emit('contextmenu', { id: null, x: 700, y: 120, source: 'pointer' });
    openLayout(k);
    const all = item(k, LABELS.layoutAll) as HTMLButtonElement;
    all.focus();
    all.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(item(k, LABELS.layoutOverlaps));
  });

  it('읽기 전용: 빈 곳·표 위 어느 메뉴에도 배치 항목이 없다', async () => {
    const k = kit({ readOnly: true });
    await k.frame();
    for (const id of [null, 'member']) {
      k.emit('contextmenu', { id, x: 100, y: 100, source: 'pointer' });
      expect(item(k, LABELS.autoLayout), `${id}`).toBeUndefined();
    }
  });
});
