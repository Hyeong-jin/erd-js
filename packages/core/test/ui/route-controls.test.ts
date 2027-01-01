// @vitest-environment happy-dom
// SPEC-REL-001 M4 작업 3 UI 쪽 — 속성 패널 경로 옆면·초기화(REQ-REL-018 (5)), 메뉴의 경로 초기화(REQ-REL-016 (7)), 읽기 전용(REQ-REL-019).
// 부품은 공개 API execute만 부르고 바꿀 때마다 명령 하나다. 옆면은 부모·자식을 같은 쪽으로 함께 정한다(겹침 배치의 합법 쌍, design.md §10.3).
import { afterEach, describe, expect, it } from 'vitest';
import type { RelationshipRoute, Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { rel015Schema } from '../support/rel-m3.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const scene = (route?: RelationshipRoute): Schema => {
  const s = rel015Schema();
  return {
    ...s,
    relationships: s.relationships.map((r) => (route ? { ...r, route } : r)),
  };
};
const kit = (route?: RelationshipRoute, readOnly = false): Kit => {
  const k = mountKit({ schema: scene(route), readOnly });
  kits.push(k);
  return k;
};
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const panel = (k: Kit) => k.part('inspector');
const sideSelect = (k: Kit) =>
  panel(k).querySelector<HTMLSelectElement>('[data-field="routeSide"]');
const resetButton = (k: Kit) =>
  panel(k).querySelector<HTMLButtonElement>('[data-action="reset-route"]');
const pick = (select: HTMLSelectElement, value: string): void => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
const routeOf = (k: Kit) => modelOf(k.editor).relationships.find((r) => r.id === 'r')?.route;
async function open(k: Kit): Promise<void> {
  k.select(['r']);
  await k.frame();
}

describe('AC-REL-018 (5) 속성 패널 경로 옆면과 초기화 (REQ-REL-018)', () => {
  it('옆면 선택은 자동·왼쪽·오른쪽이고, 고를 때마다 updateRelationship 하나(두 끝 같은 쪽, laneOffset은 그대로)다', async () => {
    const k = kit({ laneOffset: 60 });
    await open(k);
    const select = sideSelect(k) as HTMLSelectElement;
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', LABELS.routeSideAuto],
      ['left', LABELS.routeSideLeft],
      ['right', LABELS.routeSideRight],
    ]);
    expect(select.value).toBe('');
    pick(select, 'left');
    expect(executes(k)).toEqual([
      {
        type: 'updateRelationship',
        relationshipId: 'r',
        set: { route: { laneOffset: 60, parentSide: 'left', childSide: 'left' } },
      },
    ]);
    await k.frame();
    expect(sideSelect(k)?.value).toBe('left');
    pick(sideSelect(k) as HTMLSelectElement, '');
    expect(routeOf(k)).toEqual({ laneOffset: 60 });
    expect(executes(k)).toHaveLength(2);
    // 이유 글자: 옆면은 두 테이블의 가로 범위가 겹칠 때만 적용된다(aria-describedby)
    const hint = panel(k).querySelector('[data-erd-route-hint]');
    expect(hint?.textContent).toBe(LABELS.routeSideHint);
    expect(sideSelect(k)?.getAttribute('aria-describedby')).toContain(hint?.id ?? '-');
  });

  it('꺾임이 넷인 고정 경로는 자동으로 보이고, 옆면을 고르면 옛 구간 자리를 모두 버린다', async () => {
    const k = kit({
      parentSide: 'right',
      childSide: 'left',
      laneOffset: 40,
      crossOffset: 90,
      childLaneOffset: 30,
    });
    await open(k);
    const select = sideSelect(k) as HTMLSelectElement;
    expect(select.value).toBe('');
    select.value = 'left';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(routeOf(k)).toEqual({ parentSide: 'left', childSide: 'left' });
  });

  it('경로 초기화 버튼은 route를 지우는 명령 하나이고, route가 없으면 눌러도 명령이 없다(버튼은 늘 활성, 키보드로 닿음)', async () => {
    const k = kit({ parentSide: 'right', laneOffset: 60 });
    await open(k);
    expect(resetButton(k)?.textContent).toBe(LABELS.resetRoute);
    expect(resetButton(k)?.disabled).toBe(false);
    resetButton(k)?.click();
    expect(executes(k)).toEqual([
      { type: 'updateRelationship', relationshipId: 'r', set: { route: undefined } },
    ]);
    expect(routeOf(k)).toBeUndefined();
    await k.frame();
    expect(resetButton(k)?.disabled).toBe(false);
    resetButton(k)?.click();
    expect(executes(k)).toHaveLength(1);
  });

  it('AC-REL-019: 읽기 전용이면 옆면 선택은 비활성이고 초기화 버튼이 없다', async () => {
    const k = kit({ laneOffset: 60 }, true);
    await open(k);
    expect(sideSelect(k)?.disabled).toBe(true);
    expect(resetButton(k)).toBeNull();
  });
});

describe('AC-REL-016 (7) 메뉴의 경로 초기화 (REQ-REL-016)', () => {
  const menu = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-menu]');
  const labels = (k: Kit) =>
    [...(menu(k)?.querySelectorAll('[role="menuitem"]') ?? [])].map((b) => b.textContent);

  it('route가 있는 관계의 메뉴에 경로 초기화가 삭제 앞에 있고, 고르면 route를 지우는 명령 하나다', () => {
    const k = kit({ parentSide: 'left', laneOffset: 40 });
    k.emit('contextmenu', { id: 'r', x: 120, y: 80, source: 'pointer' });
    expect(labels(k)).toEqual([
      LABELS.menuGoToParent,
      LABELS.menuGoToChild,
      LABELS.makeIdentifying,
      LABELS.reverseRelationship,
      LABELS.changeParent,
      LABELS.changeChild,
      LABELS.resetRoute,
      LABELS.deleteRelationship,
    ]);
    menu(k)?.querySelector<HTMLButtonElement>('[data-action="reset-route"]')?.click();
    expect(executes(k)).toEqual([
      { type: 'updateRelationship', relationshipId: 'r', set: { route: undefined } },
    ]);
    expect(routeOf(k)).toBeUndefined();
  });

  it('route가 없으면 경로 초기화 항목이 없다', () => {
    const k = kit();
    k.emit('contextmenu', { id: 'r', x: 120, y: 80, source: 'pointer' });
    expect(labels(k)).not.toContain(LABELS.resetRoute);
  });
});

describe('네 변에 나눠 붙이기의 경로 초기화 (2026-12-28 사용자 결정)', () => {
  const sides = { parentSide: 'top', parentAt: 20, childSide: 'left', childAt: 30, bends: [] };

  it('지금 방식의 자리만 지우고, 옆면 선택은 그 방식에서 숨긴다', async () => {
    const k = kit({ laneOffset: 60, sides });
    k.editor.setView({ relationshipSides: true });
    await open(k);
    expect(sideSelect(k)?.closest<HTMLElement>('[data-erd-field]')?.hidden).toBe(true);
    resetButton(k)?.click();
    expect(routeOf(k)).toEqual({ laneOffset: 60 });
    // 이 방식의 자리가 없으면 눌러도 그대로다
    resetButton(k)?.click();
    expect(routeOf(k)).toEqual({ laneOffset: 60 });
    k.editor.undo();
    k.editor.setView({ relationshipSides: false });
    await k.frame();
    expect(sideSelect(k)?.closest<HTMLElement>('[data-erd-field]')?.hidden).toBe(false);
    resetButton(k)?.click();
    expect(routeOf(k)).toEqual({ sides });
  });
});
