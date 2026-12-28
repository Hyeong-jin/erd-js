// @vitest-environment happy-dom
// SPEC-AREA-001 M4 — 탭 안 테이블 목록의 큰 문서 줄 수(AC-AREA-018 (4), REQ-AREA-018, design.md §7.1).
// 맞는 테이블이 200개를 넘으면 앞 200줄(모델 차례)과 "더 좁혀 찾으세요" 줄 하나만 DOM에 둔다. 목록은 탭 메뉴 "테이블 넣기·빼기…"로 연다.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

/** 테이블 1,000개(t0000~t0999, 컬럼 하나)와 영역 하나 */
function thousand(): Schema {
  const tables = Array.from({ length: 1000 }, (_, i) => {
    const id = `t${String(i).padStart(4, '0')}`;
    return {
      id,
      physicalName: id,
      position: { x: (i % 40) * 240, y: Math.floor(i / 40) * 160 },
      columns: [
        {
          id: `${id}.id`,
          physicalName: 'id',
          dataType: 'INT',
          nullable: false,
          primaryKey: true,
        },
      ],
    };
  });
  return {
    version: 1,
    tables,
    relationships: [],
    groups: [],
    subjectAreas: [{ id: 'big', name: '큰 영역', tableIds: ['t0000'] }],
  };
}

describe('AC-AREA-018 1,000 테이블', () => {
  it('빈 검색칸은 체크 줄 200개 + 안내 줄 하나, "t09"는 t0900~t0999가 먼저 나온다', async () => {
    const k = mountKit({ schema: thousand() });
    kits.push(k);
    await k.frame();
    const strip = k.root.querySelector<HTMLElement>('[data-erd-area-strip]');
    if (!strip) throw new Error('no strip');
    const tab = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.textContent === '큰 영역',
    );
    if (!tab) throw new Error('no tab');
    tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const item = [
      ...k.root.querySelectorAll<HTMLElement>('[data-erd-area-menu] [role="menuitem"]'),
    ].find((b) => b.textContent === LABELS.areaTables);
    if (!item) throw new Error('no menu item');
    item.click();
    const list = k.root.querySelector<HTMLElement>('[data-erd-area-list]');
    if (!list) throw new Error('no list');
    const rows = () =>
      [...list.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-table-id]')].map(
        (c) => c.dataset.tableId,
      );
    const hint = () =>
      [...list.querySelectorAll('[data-erd-area-narrow]')].filter(
        (e) => !(e as HTMLElement).hidden,
      );
    expect(rows()).toHaveLength(200);
    expect(rows()[0]).toBe('t0000');
    expect(rows()[199]).toBe('t0199');
    expect(hint()).toHaveLength(1);
    expect(hint()[0]?.textContent).toBe(LABELS.areaNarrow);
    // 체크 상태는 화면에 없는 줄도 기억한다: t0000 체크는 거른 뒤 돌아와도 그대로
    expect(list.querySelector<HTMLInputElement>('[data-table-id="t0000"]')?.checked).toBe(true);
    const search = list.querySelector<HTMLInputElement>('input[type="search"], input[type="text"]');
    if (!search) throw new Error('no search');
    typeInto(search, 't09');
    // 그대로 맞는 t0900~t0999가 먼저, 글자 차례만 맞는 이름(t0009 등)이 뒤(2026-12-24 느슨한 찾기)
    expect(rows().slice(0, 100)).toEqual(
      Array.from({ length: 100 }, (_, i) => `t09${String(i).padStart(2, '0')}`),
    );
    typeInto(search, '');
    expect(list.querySelector<HTMLInputElement>('[data-table-id="t0000"]')?.checked).toBe(true);
  });
});

describe('캔버스 빈 곳 메뉴에서 테이블 목록 열기', () => {
  const open = (k: Kit): HTMLButtonElement | undefined => {
    k.emit('contextmenu', { id: null, x: 700, y: 120, source: 'pointer' });
    return [
      ...k.root.querySelectorAll<HTMLButtonElement>('[data-erd-menu] [role="menuitem"]'),
    ].find((b) => b.textContent === LABELS.areaTables);
  };

  it('주제 영역 탭에서만 항목이 있고, 누르면 그 탭의 목록이 열리며 Escape는 캔버스로 돌아간다', async () => {
    const k = mountKit({ schema: thousand() });
    kits.push(k);
    await k.frame();
    expect(open(k)).toBeUndefined();
    k.editor.setView({ subjectAreaId: 'big' });
    await k.frame();
    open(k)?.click();
    const list = k.root.querySelector<HTMLElement>('[data-erd-area-list]');
    expect(list?.getAttribute('aria-label')).toBe('큰 영역');
    expect(k.root.querySelectorAll('[data-erd-menu] [role="menuitem"]')).toHaveLength(0);
    list?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(k.root.querySelector('[data-erd-area-list]')).toBeNull();
    expect(document.activeElement).toBe(k.host);
  });
  it('바깥을 눌러도 닫히지 않고, 적용은 한 단계이며, 실행 취소하면 체크도 돌아온다', async () => {
    const k = mountKit({ schema: thousand() });
    kits.push(k);
    k.editor.setView({ subjectAreaId: 'big' });
    await k.frame();
    open(k)?.click();
    const list = k.root.querySelector<HTMLElement>('[data-erd-area-list]') as HTMLElement;
    const check = (id: string) =>
      list.querySelector<HTMLInputElement>(`[data-table-id="${id}"]`) as HTMLInputElement;
    const press = (label: string): void =>
      [...list.querySelectorAll('button')].find((b) => b.textContent === label)?.click();
    const ids = () => modelOf(k.editor).subjectAreas[0]?.tableIds;
    k.host.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(list.isConnected).toBe(true);
    check('t0003').click();
    check('t0005').click();
    expect(ids()).toEqual(['t0000']);
    press(LABELS.areaApply);
    expect(ids()).toEqual(['t0000', 't0003', 't0005']);
    expect(list.isConnected).toBe(true);
    k.editor.undo();
    expect(ids()).toEqual(['t0000']);
    expect([check('t0000').checked, check('t0003').checked]).toEqual([true, false]);
    press(LABELS.areaClose);
    expect(list.isConnected).toBe(false);
  });

  it('다른 영역 탭으로 가면 따라가고, 적용하지 않은 체크가 있으면 보던 영역에 남으며, 영역이 없어지면 닫힌다', async () => {
    const schema = thousand();
    const other = { id: 'other', name: '다른 영역', tableIds: ['t0001'] };
    const k = mountKit({ schema: { ...schema, subjectAreas: [...schema.subjectAreas, other] } });
    kits.push(k);
    k.editor.setView({ subjectAreaId: 'big' });
    await k.frame();
    open(k)?.click();
    const list = k.root.querySelector<HTMLElement>('[data-erd-area-list]') as HTMLElement;
    k.editor.setView({ subjectAreaId: 'other' });
    expect(list.getAttribute('aria-label')).toBe('다른 영역');
    list.querySelector<HTMLInputElement>('[data-table-id="t0002"]')?.click();
    k.editor.setView({ subjectAreaId: 'big' });
    expect(list.getAttribute('aria-label')).toBe('다른 영역');
    k.editor.execute({ type: 'removeSubjectArea', subjectAreaId: 'other' });
    expect(list.isConnected).toBe(false);
  });
  it('키보드: ↓로 목록에 가고 ↑·↓로 옮기며, 첫 줄의 ↑는 검색칸으로, Enter는 적용', async () => {
    const k = mountKit({ schema: thousand() });
    kits.push(k);
    k.editor.setView({ subjectAreaId: 'big' });
    await k.frame();
    open(k)?.click();
    const list = k.root.querySelector<HTMLElement>('[data-erd-area-list]') as HTMLElement;
    const search = list.querySelector<HTMLInputElement>('input[type="text"]') as HTMLInputElement;
    const at = () => (document.activeElement as HTMLInputElement).dataset.tableId;
    const press = (name: string, init = {}) =>
      key(document.activeElement as HTMLElement, name, init);
    expect(document.activeElement).toBe(search);
    typeInto(search, 't001');
    // 한글 조합 중인 ↓는 입력기 몫이다
    press('ArrowDown', { isComposing: true });
    expect(document.activeElement).toBe(search);
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(at()).toBe('t0010');
    press('ArrowDown');
    expect(at()).toBe('t0011');
    // Tab은 목록에서 지금 줄 하나에만 선다
    const stops = [...list.querySelectorAll<HTMLInputElement>('[data-table-id]')].filter(
      (c) => c.tabIndex === 0,
    );
    expect(stops.map((c) => c.dataset.tableId)).toEqual(['t0011']);
    // Space는 브라우저가 체크를 바꾼다(막지 않는다)
    expect(press(' ').defaultPrevented).toBe(false);
    (document.activeElement as HTMLElement).click();
    press('Enter');
    expect(modelOf(k.editor).subjectAreas[0]?.tableIds).toEqual(['t0000', 't0011']);
    expect(at()).toBe('t0011');
    press('PageDown');
    press('Home');
    expect(at()).toBe('t0010');
    press('ArrowUp');
    expect(document.activeElement).toBe(search);
  });
});
