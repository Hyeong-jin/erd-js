// @vitest-environment happy-dom
// SPEC-REL-001 M4 사용자 결정(2026-11-17, progress.md 결정 줄): 캔버스 메뉴와 키보드 관계 목록을 여덟 번째 내장 부품 contextMenu로 분리한다.
// 호스트가 메뉴·목록만 따로 끄거나(contextMenu: false) 인라인 편집기만 따로 끌 수 있다(SPEC-UI-001 개정, AC-UI-001 여덟 부품).
import { afterEach, describe, expect, it } from 'vitest';
import { UI_PART_NAMES } from '../../src/ui/index.js';
import { LABELS } from '../../src/ui/labels.js';
import { groupSchema } from '../support/group-schema.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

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
const menu = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-menu]');
const list = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-connect-list]');
const dblclick = (k: Kit, x: number, y: number): void => {
  k.host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
};
const openInline = (k: Kit): HTMLInputElement | null => {
  k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
  k.select(['member']);
  dblclick(k, 50, 45);
  return k.root.querySelector<HTMLInputElement>('[data-erd-part="inlineEditor"] input');
};

describe('여덟 번째 내장 부품 contextMenu (SPEC-REL-001 M4 사용자 결정, SPEC-UI-001 개정)', () => {
  it('부품 이름 목록의 끝(겹침 층의 마지막)에 contextMenu가 있고, 기본값으로 붙어 메뉴·목록이 그 부품 안에 있다', () => {
    expect(UI_PART_NAMES).toContain('contextMenu');
    expect(UI_PART_NAMES[UI_PART_NAMES.length - 1]).toBe('contextMenu');
    const k = kit();
    const part = k.part('contextMenu');
    expect(part.querySelector('[data-erd-menu]')).not.toBeNull();
    expect(part.querySelector('[data-erd-connect-list]')).not.toBeNull();
    expect(k.ui.slot('contextMenu')?.parentElement?.dataset.erdLayer).toBe('overlay');
  });

  it('contextMenu만 끄면 메뉴와 관계 목록이 없고 알림에도 열리지 않으며, 인라인 편집기는 그대로 열린다', () => {
    const k = kit({ ui: { contextMenu: false } });
    expect(k.ui.slot('contextMenu')).toBeNull();
    expect(menu(k)).toBeNull();
    expect(list(k)).toBeNull();
    k.emit('contextmenu', { id: 'member', x: 120, y: 80, source: 'pointer' });
    k.emit('connectrequest', 'member');
    expect(menu(k)).toBeNull();
    expect(list(k)).toBeNull();
    const input = openInline(k);
    expect(input?.value).toBe('회원');
    typeInto(input as HTMLInputElement, '회원2');
    key(input as HTMLInputElement, 'Enter');
    expect(
      k.calls.some(
        (c) => c.name === 'execute' && (c.args[0] as { type: string }).type === 'updateTable',
      ),
    ).toBe(true);
  });

  it('inlineEditor만 끄면 인라인 편집기는 없고 메뉴·관계 목록은 그대로 열린다', () => {
    const k = kit({ ui: { inlineEditor: false } });
    expect(openInline(k)).toBeNull();
    k.emit('contextmenu', { id: 'member', x: 120, y: 80, source: 'pointer' });
    expect(menu(k)?.hidden).toBe(false);
    const labels = [...(menu(k)?.querySelectorAll('[role="menuitem"]') ?? [])].map(
      (b) => b.textContent,
    );
    // SPEC-AREA-001 design.md §7.2·§12.1: kit 기본 스키마에 영역이 있어 "주제 영역에 추가"가 붙는다(F-58)
    expect(labels).toEqual([
      LABELS.createRelationshipTo,
      LABELS.selfRelationship,
      LABELS.setColor,
      LABELS.addToArea,
      // SPEC-LAYOUT-001 M8(REL-001 REQ-REL-016 0.6.3): 기존 항목 뒤에 배치 항목 셋
      LABELS.layoutAll,
      LABELS.layoutSelection,
      LABELS.layoutOverlaps,
    ]);
    key(menu(k) as HTMLElement, 'Escape');
    k.emit('connectrequest', 'member');
    expect(list(k)?.hidden).toBe(false);
  });

  it('AC-EDIT-005 그룹 삭제: 그룹 메뉴 마지막 항목, 누르면 removeGroup 하나(소속 테이블은 남음), 실행 취소로 그대로, 읽기 전용은 메뉴 없음', () => {
    const k = kit({ schema: groupSchema() });
    const before = k.editor.serialize('json');
    k.emit('contextmenu', { id: 'g1', x: 120, y: 80, source: 'pointer' });
    const items = [...(menu(k)?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-004: M3가 "접기"를 "그룹 삭제" 바로 앞에 넣는다. 지금 세 항목·마지막 "그룹 삭제" 판정은 그대로(AC-EDIT-005 (1))
    const texts = items.map((b) => b.textContent);
    expect(texts.filter((t) => t !== LABELS.collapseGroup)).toEqual([
      LABELS.renameGroup,
      LABELS.setBorderColor,
      LABELS.setFillColor,
      LABELS.deleteGroup,
    ]);
    items.at(-1)?.click();
    const executes = k.calls
      .filter((c) => c.name === 'execute')
      .map((c) => c.args[0] as { type: string; groupId?: string });
    expect(executes).toEqual([{ type: 'removeGroup', groupId: 'g1' }]);
    const model = modelOf(k.editor);
    expect(model.groups.map((g) => g.id)).toEqual(['g2']);
    const orders = model.tables.find((t) => t.id === 'orders');
    const item = model.tables.find((t) => t.id === 'order_item');
    expect([orders?.groupId, item?.groupId]).toEqual([undefined, undefined]);
    expect(menu(k)?.hidden).toBe(true);
    expect(k.editor.undo()).toBe(true);
    expect(k.editor.serialize('json')).toBe(before);
    // 읽기 전용: 메뉴가 열리지 않는다
    const ro = kit({ schema: groupSchema(), readOnly: true });
    ro.emit('contextmenu', { id: 'g1', x: 120, y: 80, source: 'pointer' });
    expect(menu(ro)?.hidden ?? true).toBe(true);
  });

  it('AC-EDIT-004 그룹 접기 항목: "바탕색 바꾸기" 뒤·"그룹 삭제" 바로 앞, 접기·펼치기 각각 updateGroup 하나', () => {
    const k = kit({ schema: groupSchema() });
    const open = () => {
      k.emit('contextmenu', { id: 'g1', x: 120, y: 80, source: 'pointer' });
      return [...(menu(k)?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    };
    let items = open();
    expect(items.map((b) => b.textContent)).toEqual([
      LABELS.renameGroup,
      LABELS.setBorderColor,
      LABELS.setFillColor,
      LABELS.collapseGroup,
      LABELS.deleteGroup,
    ]);
    items[3]?.click();
    expect(modelOf(k.editor).groups.find((g) => g.id === 'g1')?.collapsed).toBe(true);
    items = open();
    expect(items[3]?.textContent).toBe(LABELS.expandGroup);
    expect(items.at(-1)?.textContent).toBe(LABELS.deleteGroup);
    items[3]?.click();
    const executes = k.calls
      .filter((c) => c.name === 'execute')
      .map((c) => c.args[0] as Record<string, unknown>);
    expect(executes).toEqual([
      { type: 'updateGroup', groupId: 'g1', set: { collapsed: true } },
      { type: 'updateGroup', groupId: 'g1', set: { collapsed: undefined } },
    ]);
    expect('collapsed' in (modelOf(k.editor).groups.find((g) => g.id === 'g1') ?? {})).toBe(false);
  });

  it('툴팁·인라인 편집기를 꺼도 contextMenu가 켜져 있으면 겹침 층이 있고, 셋 다 끄면 층이 없다', () => {
    const a = kit({ ui: { tooltip: false, inlineEditor: false } });
    expect(a.root.querySelector('[data-erd-layer]')).not.toBeNull();
    const b = kit({ ui: { tooltip: false, inlineEditor: false, contextMenu: false } });
    expect(b.root.querySelector('[data-erd-layer]')).toBeNull();
  });
});
