// @vitest-environment happy-dom
// SPEC-REL-001 M3 작업 4·5 UI 쪽 — 메뉴(contextmenu 알림)와 키보드 관계 목록(connectrequest 알림, 메뉴의 부모·자식 바꾸기)
// (REQ-REL-016·017·019, design.md §9.5, AC-REL-016 (5)(6)(8)(9), AC-REL-017, AC-REL-019 메뉴·목록 부분, 위험 B-9).
// 메뉴와 목록은 F6 구역이 아닌 층이다: Escape로 닫으면 DOM 초점이 캔버스 호스트로 돌아온다. 부품은 공개 API(execute·focusElement)만 쓴다.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { rel015Schema } from '../support/rel-m3.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (schema: Schema = rel015Schema(), readOnly = false): Kit => {
  const k = mountKit({ schema, readOnly });
  kits.push(k);
  return k;
};

const menu = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-menu]');
const items = (k: Kit) =>
  [...(menu(k)?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].map(
    (b) => b.textContent,
  );
const item = (k: Kit, label: string) => {
  const found = [...(menu(k)?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`no menu item ${label}`);
  return found;
};
const list = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-connect-list]');
const options = (k: Kit) =>
  [...(list(k)?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].map((o) => ({
    id: o.dataset.tableId,
    disabled: o.getAttribute('aria-disabled') === 'true',
  }));
const searchBox = (k: Kit) => {
  const input = list(k)?.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('no search box');
  return input;
};
const executed = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => (c.args[0] as { type: string }).type);
const openMenu = (k: Kit, id: string | null) =>
  k.emit('contextmenu', { id, x: 120, y: 80, source: 'pointer' });

describe('AC-REL-016 메뉴 (REQ-REL-016)', () => {
  it('관계 알림이면 관계 항목(부모로 가기, 자식으로 가기, 식별 전환, 방향 뒤집기, 부모 바꾸기…, 자식 바꾸기…, 삭제) 메뉴가 열리고 첫 항목에 초점이 간다', () => {
    const k = kit();
    openMenu(k, 'r');
    expect(menu(k)?.hidden).toBe(false);
    expect(menu(k)?.getAttribute('role')).toBe('menu');
    expect(items(k)).toEqual([
      LABELS.menuGoToParent,
      LABELS.menuGoToChild,
      LABELS.makeIdentifying,
      LABELS.reverseRelationship,
      LABELS.changeParent,
      LABELS.changeChild,
      LABELS.deleteRelationship,
    ]);
    expect(document.activeElement).toBe(item(k, LABELS.menuGoToParent));
  });

  // SPEC-CANVAS-001 design.md §8(U-86~U-88): 대상이 없는 빈 캔버스 메뉴는 이제 "여기에 메모·도형·글자"로 열린다
  it('테이블 알림이면 관계 만들기…·자기 참조 만들기, 컬럼이면 그 테이블의 항목, 대상이 없으면 빈 캔버스 만들기 메뉴다', () => {
    const k = kit();
    // SPEC-LAYOUT-001 M8(REL-001 REQ-REL-016 0.6.3, CANVAS-001 REQ-CAN-019 0.1.6): 두 메뉴 모두 기존 항목 뒤에 배치 항목 셋
    const layout = [LABELS.layoutAll, LABELS.layoutSelection, LABELS.layoutOverlaps];
    openMenu(k, 'c2');
    expect(items(k)).toEqual([
      LABELS.createRelationshipTo,
      LABELS.selfRelationship,
      LABELS.setColor,
      ...layout,
    ]);
    openMenu(k, 'c2.ref');
    expect(items(k)).toEqual([
      LABELS.createRelationshipTo,
      LABELS.selfRelationship,
      LABELS.setColor,
      ...layout,
    ]);
    key(menu(k) as HTMLElement, 'Escape');
    openMenu(k, null);
    expect(items(k)).toEqual([
      LABELS.menuNoteHere,
      LABELS.menuShapeHere,
      LABELS.menuTextHere,
      ...layout,
    ]);
  });

  it('부모로 가기·자식으로 가기는 그 테이블로 focusElement 하나를 내고 닫으며 명령은 없다. 자기 참조면 하나만 있다', () => {
    const k = kit();
    const went = () => k.calls.filter((c) => c.name === 'focusElement').map((c) => c.args[0]);
    openMenu(k, 'r');
    item(k, LABELS.menuGoToParent).click();
    openMenu(k, 'r');
    item(k, LABELS.menuGoToChild).click();
    const r = modelOf(k.editor).relationships.find((x) => x.id === 'r');
    expect(went()).toEqual([r?.parentTableId, r?.childTableId]);
    expect(executed(k)).toEqual([]);
    expect(menu(k)?.hidden).toBe(true);
    openMenu(k, 'c2');
    item(k, LABELS.selfRelationship).click();
    const self = modelOf(k.editor).relationships.find((x) => x.parentTableId === x.childTableId);
    openMenu(k, self?.id ?? '');
    expect(items(k)).toContain(LABELS.menuGoToParent);
    expect(items(k)).not.toContain(LABELS.menuGoToChild);
  });

  it('(5) 자기 참조 만들기는 그 테이블의 비식별 자기 참조 관계 하나를 만든다', () => {
    const k = kit();
    openMenu(k, 'c2');
    item(k, LABELS.selfRelationship).click();
    const self = modelOf(k.editor).relationships.filter(
      (r) => r.parentTableId === 'c2' && r.childTableId === 'c2',
    );
    expect(self).toHaveLength(1);
    expect(self[0]?.identifying).toBe(false);
    expect(menu(k)?.hidden).toBe(true);
  });

  it('(6) 방향 뒤집기는 reverseRelationship 하나를 낸다(같은 관계 ID가 c → p1)', () => {
    const k = kit();
    openMenu(k, 'r');
    item(k, LABELS.reverseRelationship).click();
    expect(executed(k)).toEqual(['reverseRelationship']);
    const r = modelOf(k.editor).relationships.find((x) => x.id === 'r');
    expect([r?.parentTableId, r?.childTableId]).toEqual(['c', 'p1']);
  });

  it('식별 전환·삭제 항목은 updateRelationship·removeRelationship이다', () => {
    const k = kit();
    openMenu(k, 'r');
    item(k, LABELS.makeIdentifying).click();
    expect(modelOf(k.editor).relationships[0]?.identifying).toBe(true);
    openMenu(k, 'r');
    expect(items(k)).toContain(LABELS.makeNonIdentifying);
    item(k, LABELS.deleteRelationship).click();
    expect(modelOf(k.editor).relationships).toEqual([]);
    expect(executed(k)).toEqual(['updateRelationship', 'removeRelationship']);
  });

  it('방향키로 항목을 옮기고 Enter로 고르며, Escape는 닫고 DOM 초점을 캔버스 호스트로 돌린다(F6 구역이 아님, B-9)', () => {
    const k = kit();
    openMenu(k, 'r');
    const m = menu(k) as HTMLElement;
    key(m, 'ArrowDown');
    expect(document.activeElement).toBe(item(k, LABELS.menuGoToChild));
    key(m, 'ArrowUp');
    key(m, 'ArrowUp');
    expect(document.activeElement).toBe(item(k, LABELS.deleteRelationship));
    key(m, 'Home');
    expect(document.activeElement).toBe(item(k, LABELS.menuGoToParent));
    const f6 = key(m, 'F6');
    expect(f6.defaultPrevented).toBe(false);
    key(m, 'Escape');
    expect(m.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
    expect(executed(k)).toEqual([]);
  });

  it('메뉴 밖을 누르면 닫는다', () => {
    const k = kit();
    openMenu(k, 'r');
    k.host.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu(k)?.hidden).toBe(true);
  });

  it('명령이 거부되면 메뉴 안에 이유를 보이고 닫지 않는다', () => {
    const k = kit();
    k.editor.execute({
      type: 'updateRelationship',
      relationshipId: 'r',
      set: { identifying: true },
    });
    openMenu(k, 'r');
    item(k, LABELS.reverseRelationship).click();
    const alert = menu(k)?.querySelector<HTMLElement>('[role="alert"]');
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toMatch(/identifying/);
    expect(menu(k)?.hidden).toBe(false);
  });
});

/** AC-REL-017 Given: 주제 영역 필터로 g를 숨긴 장면 */
const filtered = (): Schema => {
  const s = rel015Schema();
  return {
    ...s,
    subjectAreas: [{ id: 'sa', name: 'sa', tableIds: ['p1', 'p2', 'c', 'c2', 'p3'] }],
    view: { names: 'logical', notation: 'ie', subjectAreaId: 'sa' },
  };
};

describe('AC-REL-017 키보드 관계 목록 (REQ-REL-017)', () => {
  it('connectrequest 알림에 목록이 열리고 검색칸에 초점, 초점 테이블과 필터로 숨긴 테이블은 없다', () => {
    const k = kit(filtered());
    k.emit('connectrequest', 'p1');
    expect(list(k)?.hidden).toBe(false);
    expect(document.activeElement).toBe(searchBox(k));
    expect(options(k).map((o) => o.id)).toEqual(['p2', 'c', 'c2', 'p3']);
  });

  it('검색어로 거르고 Enter로 p1 → c를 만든 뒤 그 관계를 고른다', () => {
    const k = kit(filtered());
    k.emit('connectrequest', 'p1');
    const input = searchBox(k);
    typeInto(input, 'c');
    expect(options(k).map((o) => o.id)).toEqual(['c', 'c2']);
    key(input, 'Enter');
    const created = modelOf(k.editor).relationships.filter((r) => r.id !== 'r');
    expect(created.map((r) => [r.parentTableId, r.childTableId])).toEqual([['p1', 'c']]);
    expect(k.editor.getSelection()).toEqual([created[0]?.id]);
    expect(list(k)?.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
  });

  it('방향키로 고를 항목을 옮기고(aria-activedescendant), Escape는 명령 없이 닫고 캔버스로 돌아간다', () => {
    const k = kit(filtered());
    k.emit('connectrequest', 'p1');
    const input = searchBox(k);
    key(input, 'ArrowDown');
    const active = input.getAttribute('aria-activedescendant');
    expect(list(k)?.querySelector(`#${active}`)?.getAttribute('data-table-id')).toBe('c');
    key(input, 'Escape');
    expect(list(k)?.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
    expect(executed(k)).toEqual([]);
  });

  it('맞는 테이블이 없으면 Enter가 아무것도 하지 않는다', () => {
    const k = kit(filtered());
    k.emit('connectrequest', 'p1');
    typeInto(searchBox(k), 'zzz');
    expect(options(k)).toEqual([]);
    key(searchBox(k), 'Enter');
    expect(executed(k)).toEqual([]);
  });
});

describe('AC-REL-016 (8)(9) 메뉴의 부모 바꾸기…·자식 바꾸기… (재연결의 키보드 경로)', () => {
  it('(8) 부모 바꾸기…: 지금 부모 p1이 없고 PK 없는 테이블은 이유와 함께 비활성, p2 Enter는 부모 끝 재연결 하나', () => {
    const s = rel015Schema();
    s.tables.push({
      id: 'np',
      physicalName: 'np',
      columns: [
        { id: 'np.x', physicalName: 'x', dataType: 'INT', nullable: true, primaryKey: false },
      ],
    });
    const k = kit(s);
    openMenu(k, 'r');
    item(k, LABELS.changeParent).click();
    expect(menu(k)?.hidden).toBe(true);
    expect(options(k).map((o) => o.id)).toEqual(['p2', 'c', 'g', 'c2', 'p3', 'np']);
    expect(options(k).find((o) => o.id === 'np')?.disabled).toBe(true);
    expect(list(k)?.textContent).toContain(LABELS.noPrimaryKey);
    const input = searchBox(k);
    typeInto(input, 'np');
    key(input, 'Enter');
    expect(executed(k)).toEqual([]);
    typeInto(input, 'p2');
    key(input, 'Enter');
    expect(k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0])).toEqual([
      { type: 'reconnectRelationship', id: 'r', end: 'parent', tableId: 'p2' },
    ]);
    expect(modelOf(k.editor).relationships[0]?.parentTableId).toBe('p2');
  });

  it('(9) 자식 바꾸기…: 지금 자식 c가 없고 g Enter는 자식 끝 재연결 하나', () => {
    const k = kit();
    openMenu(k, 'r');
    item(k, LABELS.changeChild).click();
    expect(options(k).map((o) => o.id)).not.toContain('c');
    const input = searchBox(k);
    typeInto(input, 'g');
    key(input, 'Enter');
    expect(k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0])).toEqual([
      { type: 'reconnectRelationship', id: 'r', end: 'child', tableId: 'g' },
    ]);
  });

  it('테이블 메뉴의 관계 만들기…는 같은 목록을 만들기로 연다', () => {
    const k = kit();
    openMenu(k, 'p2');
    item(k, LABELS.createRelationshipTo).click();
    expect(options(k).map((o) => o.id)).not.toContain('p2');
    expect(document.activeElement).toBe(searchBox(k));
  });
});

describe('AC-REL-019 읽기 전용', () => {
  it('메뉴 알림이 와도 바꾸는 항목이 없어 메뉴를 열지 않고, 목록 알림도 열지 않는다', () => {
    const k = kit(rel015Schema(), true);
    openMenu(k, 'r');
    openMenu(k, 'c2');
    expect(menu(k)?.hidden ?? true).toBe(true);
    k.emit('connectrequest', 'p1');
    expect(list(k)?.hidden ?? true).toBe(true);
    expect(executed(k)).toEqual([]);
  });
});
