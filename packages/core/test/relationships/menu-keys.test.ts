// SPEC-REL-001 M3 작업 4·5 엔진 쪽 — 메뉴 요청(contextmenu 알림)과 KeyR 키보드 목록 요청(connectrequest 알림)
// (REQ-REL-016·017·019, design.md §9.5·§9.6, AC-REL-016 (1)~(4), AC-REL-017 엔진 부분, AC-REL-019 알림 부분).
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.
import { describe, expect, it } from 'vitest';
import { setupInteraction } from '../support/rel-m2.js';
import { rel015Schema } from '../support/rel-m3.js';

type M = ReturnType<typeof setupInteraction>;

/** 관계 r의 첫 선분 가운데(화면) */
const onRelationship = (m: M) => {
  const slot = m.data.edges.slotOf('r');
  const ends = m.data.edgeEnds(slot);
  if (!ends) throw new Error('no ends');
  // 부모 끝에서 바깥으로 6 월드 px(끝 기호 위, 손잡이는 선택 전이라 없다)
  return m.s(ends.parent.x + ends.parent.side * 6, ends.parent.y);
};

describe('AC-REL-016 메뉴 요청 (contextmenu 알림, REQ-REL-016)', () => {
  it('(1) 관계 위 오른쪽 클릭: 그 관계를 고르고 pointer 출처 알림 하나', () => {
    const m = setupInteraction(rel015Schema());
    const at = onRelationship(m);
    m.ui.contextMenu({ x: at.x, y: at.y });
    expect(m.ui.selection.ids()).toEqual(['r']);
    expect(m.menus).toEqual([{ id: 'r', x: at.x, y: at.y, source: 'pointer' }]);
  });

  it('테이블 위면 그 테이블을 고르고, 이미 고른 여러 요소 안이면 선택을 그대로 두며, 빈 곳이면 대상 없음이다', () => {
    const m = setupInteraction(rel015Schema());
    const head = m.headerPoint('c2');
    m.ui.contextMenu(head);
    expect(m.ui.selection.ids()).toEqual(['c2']);
    expect(m.menus.at(-1)).toMatchObject({ id: 'c2', source: 'pointer' });
    m.ui.select([
      { kind: 'table', id: 'c2' },
      { kind: 'table', id: 'g' },
    ]);
    m.ui.contextMenu(m.headerPoint('g'));
    expect(m.ui.selection.ids()).toEqual(['c2', 'g']);
    m.ui.contextMenu({ x: 1500, y: 880 });
    expect(m.menus.at(-1)).toMatchObject({ id: null, source: 'pointer' });
    expect(m.ui.selection.ids()).toEqual(['c2', 'g']);
  });

  it('(2)(3) 초점이 있을 때 Shift+F10과 ContextMenu 키는 초점 요소의 keyboard 알림을 내고 처리했다고 답한다(선택 그대로)', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.setFocus('p1');
    m.ui.select([{ kind: 'table', id: 'g' }]);
    expect(m.ui.keyDown({ key: 'F10', shift: true })).toBe(true);
    expect(m.menus.at(-1)).toMatchObject({ id: 'p1', source: 'keyboard' });
    expect(m.ui.keyDown({ key: 'ContextMenu' })).toBe(true);
    expect(m.menus).toHaveLength(2);
    expect(m.ui.selection.ids()).toEqual(['g']);
    // F10만, Ctrl+Shift+F10은 메뉴가 아니다
    expect(m.ui.keyDown({ key: 'F10' })).toBe(false);
    expect(m.ui.keyDown({ key: 'F10', shift: true, ctrl: true })).toBe(false);
    expect(m.menus).toHaveLength(2);
  });

  it('keyboard 알림의 점은 초점 요소 사각형의 가운데(화면)이고, 초점이 없으면 캔버스 가운데다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.keyDown({ key: 'ContextMenu' });
    expect(m.menus.at(-1)).toEqual({ id: null, x: 800, y: 450, source: 'keyboard' });
    m.ui.setFocus('p1');
    m.ui.keyDown({ key: 'ContextMenu' });
    const r = m.rect('p1');
    const center = m.s(r.x + r.w / 2, r.y + r.h / 2);
    expect(m.menus.at(-1)).toMatchObject({ id: 'p1', x: center.x, y: center.y });
  });

  it('(4) macOS에서 Ctrl+주 버튼을 누르고 움직여도 테이블이 움직이지 않는다(드래그 없음)', () => {
    const m = setupInteraction(rel015Schema(), { mac: true });
    const before = m.json();
    const from = m.headerPoint('c2');
    m.ui.pointerDown(m.p(from, { ctrl: true }));
    m.ui.pointerMove(m.p({ x: from.x + 80, y: from.y + 40 }, { ctrl: true }));
    m.ui.pointerUp(m.p({ x: from.x + 80, y: from.y + 40 }, { ctrl: true }));
    expect(m.json()).toBe(before);
    expect(m.ui.state.mode).toBe('idle');
    // macOS가 아니면 Ctrl+누름은 지금처럼 드래그다(Ctrl 클릭 메뉴는 macOS 관례)
    const other = setupInteraction(rel015Schema());
    other.ui.pointerDown(other.p(from, { ctrl: true }));
    other.ui.pointerMove(other.p({ x: from.x + 80, y: from.y + 40 }, { ctrl: true }));
    expect(other.ui.state.mode).toBe('dragging');
    other.ui.cancel();
  });
});

describe('AC-REL-017 KeyR 목록 요청 (connectrequest 알림, REQ-REL-017)', () => {
  it('테이블 초점에서 code KeyR(한글 입력기 key ㄱ)는 그 테이블 ID 알림 하나를 내고 처리했다고 답한다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.setFocus('p1');
    expect(m.ui.keyDown({ key: 'ㄱ', code: 'KeyR' })).toBe(true);
    expect(m.connectRequests).toEqual(['p1']);
  });

  it('Shift+R·Ctrl+R·Alt+R, 컬럼 초점의 R, 초점 없음에서는 알림이 없다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.setFocus('p1');
    expect(m.ui.keyDown({ key: 'R', code: 'KeyR', shift: true })).toBe(false);
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR', ctrl: true })).toBe(false);
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR', alt: true })).toBe(false);
    m.ui.setFocus('c.cid');
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(false);
    const none = setupInteraction(rel015Schema());
    expect(none.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(false);
    expect([...m.connectRequests, ...none.connectRequests]).toEqual([]);
  });

  it('마우스로 테이블 하나를 골랐으면 키보드 초점과 상관없이 그 테이블로 연다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.select([{ kind: 'table', id: 'p1' }]);
    expect(m.ui.keyDown({ key: 'ㄱ', code: 'KeyR' })).toBe(true);
    m.ui.setFocus('p1');
    m.ui.select([{ kind: 'table', id: 'c' }]);
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(true);
    expect(m.connectRequests).toEqual(['p1', 'c']);
  });

  it('테이블을 여럿 골랐고 테이블 초점이 없으면 알림이 없다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.select([
      { kind: 'table', id: 'p1' },
      { kind: 'table', id: 'c' },
    ]);
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(false);
    expect(m.connectRequests).toEqual([]);
  });
});

describe('AC-REL-019 읽기 전용', () => {
  it('KeyR은 알림을 내지 않고, 메뉴 요청은 그대로 낸다(내장 UI가 바꾸는 항목을 숨긴다)', () => {
    const m = setupInteraction(rel015Schema(), { readOnly: true });
    m.ui.setFocus('p1');
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(false);
    expect(m.connectRequests).toEqual([]);
    expect(m.ui.keyDown({ key: 'ContextMenu' })).toBe(true);
    expect(m.menus).toHaveLength(1);
  });
});
