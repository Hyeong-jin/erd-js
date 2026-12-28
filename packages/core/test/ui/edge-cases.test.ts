// @vitest-environment happy-dom
// SPEC-UI-001 M4 내장 부품의 경계 동작 (design.md §4.1~§4.5). M3 시험이 지나지 않던 갈래를 동작 단위로 확인한다:
// 메뉴 닫기, 검색·roving 예외, 툴팁 숨김 조건, 미니맵 포인터 조건, 인라인 편집기 이웃·삭제·교대, 속성 패널 그룹·재그리기, 새 ID 충돌.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { tooltipLines } from '../../src/ui/tooltip.js';
import { key, modelOf, mountKit, s0Schema, typeInto, type Kit } from './kit.js';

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
const tool = (k: Kit, label: string): HTMLElement => {
  const found = k.part('toolbar').querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`no toolbar control ${label}`);
  return found;
};
const calls = (k: Kit, name: string) => k.calls.filter((c) => c.name === name);
const executes = (k: Kit) => calls(k, 'execute').map((c) => c.args[0] as { type: string });
const pointer = (target: HTMLElement, type: string, init: PointerEventInit): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, ...init }));
};

describe('가져오기·내보내기 메뉴 닫기 (design.md §4.1)', () => {
  it('Escape는 메뉴를 닫고 연 버튼으로 초점을 돌려준다. 다시 누르면 다시 열린다', () => {
    const k = kit();
    const opener = tool(k, LABELS.filePanel);
    opener.click();
    const menu = k.part('importExportMenu');
    expect(menu.hidden).toBe(false);
    key(menu.querySelector('button') as HTMLElement, 'Escape');
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    opener.click();
    expect(menu.hidden).toBe(false);
  });

  it('메뉴 밖을 누르면 닫고, 메뉴 안이나 연 버튼을 누를 때는 닫지 않는다', () => {
    const k = kit();
    const opener = tool(k, LABELS.filePanel);
    opener.click();
    const menu = k.part('importExportMenu');
    pointer(menu.querySelector('button') as HTMLElement, 'pointerdown', {});
    pointer(opener, 'pointerdown', {});
    expect(menu.hidden).toBe(false);
    pointer(k.host, 'pointerdown', {});
    expect(menu.hidden).toBe(true);
  });

  it('연 버튼을 한 번 더 누르면 닫는다(토글)', () => {
    const k = kit();
    const opener = tool(k, LABELS.filePanel);
    opener.click();
    opener.click();
    expect(k.part('importExportMenu').hidden).toBe(true);
  });
});

describe('툴바 검색과 roving tabindex의 예외 (design.md §4.1)', () => {
  it('결과가 없을 때 Enter는 아무 요소로도 옮기지 않는다', () => {
    const k = kit();
    tool(k, LABELS.searchOpen).click();
    const search = tool(k, LABELS.search) as HTMLInputElement;
    typeInto(search, 'nothing-matches');
    key(search, 'Enter');
    expect(calls(k, 'focusElement')).toHaveLength(0);
  });

  it('검색칸 안의 방향키는 커서 이동이라 다른 컨트롤로 초점을 옮기지 않는다', () => {
    const k = kit();
    tool(k, LABELS.searchOpen).click();
    const search = tool(k, LABELS.search) as HTMLInputElement;
    search.focus();
    const event = key(search, 'ArrowRight');
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(search);
  });

  it('AC-SKB-008 조합 중·수정 키는 거르고, 숨은 목록은 ↓로 다시 열고, 초점을 옮기지 않는 키는 기본 동작을 막지 않는다', () => {
    const open = (query: string) => {
      const k = kit();
      tool(k, LABELS.searchOpen).click();
      const search = tool(k, LABELS.search) as HTMLInputElement;
      typeInto(search, query);
      const list = k.part('toolbar').querySelector('[data-erd-results]') as HTMLElement;
      const box = k.part('toolbar').querySelector('[data-erd-search]') as HTMLElement;
      return { k, search, list, box };
    };
    /** 열린 검색 + mem + 검색칸 ↓로 초점이 첫 항목(호출 1) */
    const onFirst = () => {
      const s = open('mem');
      key(s.search, 'ArrowDown');
      const first = s.list.querySelector('[data-id] > button') as HTMLButtonElement;
      expect(document.activeElement).toBe(first);
      expect(calls(s.k, 'focusElement')).toHaveLength(1);
      return { ...s, first };
    };
    /** 키 하나가 아무것도 하지 않았는가: 초점·기본 동작·호출 수 */
    const ignored = (
      k: Kit,
      target: HTMLElement,
      name: string,
      init: Parameters<typeof key>[2],
    ) => {
      const before = document.activeElement;
      const count = calls(k, 'focusElement').length;
      const e = key(target, name, init);
      expect(document.activeElement, `${name} ${JSON.stringify(init)}`).toBe(before);
      expect(e.defaultPrevented, `${name} ${JSON.stringify(init)}`).toBe(false);
      expect(calls(k, 'focusElement')).toHaveLength(count);
    };
    // (1) 결과 0개에서 ↓
    let s = open('nothing-matches');
    ignored(s.k, s.search, 'ArrowDown', {});
    // (2) 목록 Escape로 숨긴 뒤 검색칸 ↓: 보던 항목에서 목록을 다시 연다(2026-12-24 차례로 보기)
    let f = onFirst();
    key(f.first, 'Escape');
    expect(f.list.hidden).toBe(true);
    expect(document.activeElement).toBe(f.search);
    key(f.search, 'ArrowDown');
    expect(f.list.hidden).toBe(false);
    expect(document.activeElement).toBe(f.first);
    // (3)(4) 조합 중 검색칸 ↓
    s = open('mem');
    s.search.focus();
    ignored(s.k, s.search, 'ArrowDown', { isComposing: true });
    ignored(s.k, s.search, 'ArrowDown', { keyCode: 229 });
    // (5) 수정 키 + 검색칸 ↓
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      s = open('mem');
      s.search.focus();
      ignored(s.k, s.search, 'ArrowDown', mod);
    }
    // (6) 첫 항목에서 조합 중 ↓·Escape
    f = onFirst();
    ignored(f.k, f.first, 'ArrowDown', { isComposing: true });
    ignored(f.k, f.first, 'Escape', { isComposing: true });
    expect(f.list.hidden).toBe(false);
    expect(f.box.hidden).toBe(false);
    // (7) 첫 항목에서 Alt+↓(속성 패널의 컬럼 순서 바꾸기를 따라 하지 않음), Ctrl+End
    f = onFirst();
    ignored(f.k, f.first, 'ArrowDown', { altKey: true });
    ignored(f.k, f.first, 'End', { ctrlKey: true });
    // (8) 검색칸 ↑·Home·End·→는 글자 커서
    s = open('mem');
    s.search.focus();
    for (const name of ['ArrowUp', 'Home', 'End', 'ArrowRight']) ignored(s.k, s.search, name, {});
    // (9) 첫 항목에서 수정 키 + Escape는 상자의 Escape 처리기가 지금처럼 검색 상자를 닫는다
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      f = onFirst();
      key(f.first, 'Escape', mod);
      const opener = tool(f.k, LABELS.searchOpen);
      expect(f.box.hidden).toBe(true);
      expect(document.activeElement).toBe(opener);
      expect(opener.getAttribute('aria-expanded')).toBe('false');
      expect(calls(f.k, 'focusElement')).toHaveLength(1);
    }
  });

  it('항목 보이기 버튼은 끈 항목을 다시 켠다(모든 항목 순서 유지)', () => {
    const k = kit();
    const type = tool(k, LABELS.fieldType);
    type.click();
    expect(k.editor.getView().visibleFields).not.toContain('type');
    type.click();
    expect(k.editor.getView().visibleFields).toEqual(['type', 'pk', 'nn', 'default', 'comment']);
  });
});

describe('툴팁 숨김 조건 (REQ-UI-011, design.md §4.5)', () => {
  it('이름 없는 관계는 이름 줄을 빼고 식별 관계는 식별 문구를 쓴다', () => {
    expect(
      tooltipLines({
        kind: 'relationship',
        id: 'r',
        parentTableId: 'a',
        childTableId: 'b',
        parentCardinality: 'one',
        childCardinality: 'one',
        identifying: true,
      }),
    ).toEqual(['one : one', LABELS.tooltipIdentifying]);
  });

  it('키보드 초점이 테이블 수준으로 돌아가면 키보드 툴팁을 닫는다', async () => {
    const k = kit();
    k.nameRects.set('orders.memo', { x: 10, y: 10, width: 40, height: 12 });
    k.emit('focuschange', { kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    const tip = k.part('tooltip');
    expect(tip.hidden).toBe(false);
    k.emit('focuschange', { kind: 'table', id: 'orders', level: 'table', tableId: null });
    expect(tip.hidden).toBe(true);
  });

  it('키보드 초점 요소의 이름 사각형이 없으면(D3) 툴팁을 띄우지 않는다', async () => {
    const k = kit();
    k.emit('focuschange', { kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    expect(k.part('tooltip').hidden).toBe(true);
  });
});

describe('미니맵 포인터 조건 (REQ-UI-010, design.md §4.4)', () => {
  it('왼쪽 버튼이 아닌 누름은 화면을 옮기지 않고, 다른 포인터의 뗌은 끌기를 끝내지 않는다', async () => {
    const k = kit();
    await k.frame();
    const frame = k.part('minimap');
    pointer(frame, 'pointerdown', { button: 2, pointerId: 1, clientX: 50, clientY: 50 });
    expect(calls(k, 'setViewport')).toHaveLength(0);
    pointer(frame, 'pointerdown', { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    const afterPress = calls(k, 'setViewport').length;
    pointer(frame, 'pointerup', { pointerId: 2 });
    pointer(frame, 'pointermove', { pointerId: 1, clientX: 60, clientY: 50 });
    expect(calls(k, 'setViewport').length).toBe(afterPress + 1);
    pointer(frame, 'pointerup', { pointerId: 1 });
    pointer(frame, 'pointermove', { pointerId: 1, clientX: 70, clientY: 50 });
    expect(calls(k, 'setViewport').length).toBe(afterPress + 1);
  });
});

describe('인라인 편집기 경계 (design.md §4.3)', () => {
  const dblclick = (k: Kit, x: number, y: number): void => {
    k.host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
  };
  const input = (k: Kit): HTMLInputElement | null => k.part('inlineEditor').querySelector('input');

  it('표시 순서의 마지막 컬럼에서 Tab은 확정하고 연 직전 초점(캔버스 호스트)으로 돌아간다', () => {
    const k = kit();
    k.host.tabIndex = 0;
    k.nameRects.set('member.email', { x: 10, y: 60, width: 40, height: 12 });
    // SPEC-UI-003 §D.2 준비: 컬럼 편집기는 엔진 editrequest로 연다(design.md §6.1). 이름이 보이는 칸이 물리명이 되도록 물리 보기
    k.editor.setView({ names: 'physical' });
    k.select(['member.email']);
    k.emit('editrequest', {
      type: 'cell',
      tableId: 'member',
      columnId: 'member.email',
      field: 'name',
      seed: null,
      source: 'pointer',
    });
    const box = input(k) as HTMLInputElement;
    typeInto(box, 'mail');
    key(box, 'Tab');
    expect(input(k)).toBeNull();
    expect(document.activeElement).toBe(k.host);
    const email = modelOf(k.editor).tables[0]?.columns.find((c) => c.id === 'member.email');
    expect(email?.physicalName).toBe('mail');
  });

  it('편집 중인 요소가 모델에서 사라지면 확정 없이 닫는다', async () => {
    const k = kit();
    k.nameRects.set('member', { x: 10, y: 10, width: 40, height: 12 });
    k.select(['member']);
    dblclick(k, 20, 15);
    expect(input(k)).not.toBeNull();
    k.editor.execute({ type: 'removeTable', tableId: 'member' });
    await k.frame();
    expect(input(k)).toBeNull();
  });

  it('관계에는 열지 않고, 다른 요소를 열면 앞 편집을 확정한 뒤 바꾼다. 논리명을 비우면 논리명을 지운다', () => {
    const k = kit();
    const open = (id: string): boolean => {
      // 두 번 누름과 같은 경로: 선택 하나 + 이름 사각형 안
      k.nameRects.set(id, { x: 10, y: 10, width: 40, height: 12 });
      k.select([id]);
      dblclick(k, 20, 15);
      return input(k)?.dataset.elementId === id;
    };
    expect(open('r1')).toBe(false);
    expect(open('member')).toBe(true);
    typeInto(input(k) as HTMLInputElement, '');
    expect(open('orders')).toBe(true);
    expect(modelOf(k.editor).tables[0]?.logicalName).toBeUndefined();
  });

  it('이름 표시가 물리명이면 논리명이 있어도 물리명을 고친다', () => {
    const k = kit();
    k.editor.setView({ names: 'physical' });
    k.nameRects.set('member', { x: 10, y: 10, width: 40, height: 12 });
    k.select(['member']);
    dblclick(k, 20, 15);
    const box = input(k) as HTMLInputElement;
    expect(box.value).toBe('member');
    typeInto(box, 'members');
    key(box, 'Enter');
    expect(modelOf(k.editor).tables[0]?.physicalName).toBe('members');
  });
});

describe('속성 패널 경계 (design.md §4.2)', () => {
  const withGroup = (): Schema => ({ ...s0Schema(), groups: [{ id: 'g1', name: 'G' }] });

  it('그룹을 선택하면 그룹 이름 줄과 제목·테두리색·바탕색 칸이 보이고, 바탕색을 고치면 명령 하나가 된다', async () => {
    const k = kit({ schema: withGroup() });
    k.select(['g1']);
    await k.frame();
    const panel = k.part('inspector');
    const kind = panel.querySelector('[data-erd-kind]');
    expect(kind?.getAttribute('data-erd-kind')).toBe('group');
    expect(kind?.textContent).toBe(`${LABELS.group} G`);
    const fields = [...panel.querySelectorAll('[data-field]')].map((n) =>
      n.getAttribute('data-field'),
    );
    // SPEC-EDIT-001 REQ-EDIT-004: 그룹 카드에 접기 체크 상자가 더해진다
    expect(fields).toEqual(['name', 'collapsed', 'color', 'fill']);
    const fill = panel.querySelector<HTMLInputElement>('[data-field="fill"]') as HTMLInputElement;
    fill.value = '#fff3b0';
    fill.dispatchEvent(new Event('blur'));
    expect(JSON.parse(k.editor.serialize('json')).groups[0].fill).toBe('#FFF3B0');
  });

  it('같은 요소를 다시 그릴 때 초점이 있는 글자 칸의 확정 안 한 값은 두고 나머지는 모델 값으로 고친다', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    const panel = k.part('inspector');
    const logical = panel.querySelector<HTMLInputElement>(
      '[data-field="logicalName"]',
    ) as HTMLInputElement;
    const comment = panel.querySelector<HTMLInputElement>(
      '[data-field="comment"]',
    ) as HTMLInputElement;
    logical.focus();
    logical.value = '회원 작성 중';
    k.editor.execute({ type: 'updateTable', tableId: 'member', set: { comment: '바뀜' } });
    await k.frame();
    expect(logical.value).toBe('회원 작성 중');
    expect(comment.value).toBe('바뀜');
  });

  it('주제 영역 체크를 끄면 그 테이블을 뺀다. 그 사이 주제 영역이 지워졌으면 명령이 없다', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    const check = k
      .part('inspector')
      .querySelector<HTMLInputElement>('[data-area-id="sa1"]') as HTMLInputElement;
    check.checked = false;
    check.dispatchEvent(new Event('change', { bubbles: true }));
    expect(modelOf(k.editor).subjectAreas[0]?.tableIds).toEqual([]);
    const sa2 = k
      .part('inspector')
      .querySelector<HTMLInputElement>('[data-area-id="sa2"]') as HTMLInputElement;
    k.editor.execute({ type: 'removeSubjectArea', subjectAreaId: 'sa2' });
    const before = executes(k).length;
    sa2.checked = true;
    sa2.dispatchEvent(new Event('change', { bubbles: true }));
    expect(executes(k).length).toBe(before);
  });
});

describe('새 요소 ID (model.ts freeId)', () => {
  it('다른 요소가 이미 같은 ID를 쓰면 _2부터 비어 있는 번호를 붙인다', () => {
    const schema = s0Schema();
    schema.tables.push({
      id: 'table_1',
      physicalName: 'other',
      position: { x: 0, y: 400 },
      columns: [
        {
          id: 'table_1.id',
          physicalName: 'id',
          dataType: 'INT',
          nullable: false,
          primaryKey: true,
        },
      ],
    });
    const k = kit({ schema });
    // SPEC-CANVAS-001 M4: 테이블 추가는 아래 편집 도구 막대의 테이블 단추 Enter(화면 가운데에 만들기)다
    const table = k
      .part('editTools')
      .querySelector<HTMLElement>(`[aria-label="${LABELS.addTable}"]`) as HTMLElement;
    key(table, 'Enter');
    const added = modelOf(k.editor).tables.find((t) => t.physicalName === 'table_1');
    expect(added?.id).toBe('table_1_2');
  });
});
