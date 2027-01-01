// @vitest-environment happy-dom
// SPEC-UI-001 M3 툴바 (REQ-UI-004·021, design.md §4.1, 대응표 U-01~U-14·U-17~U-20, 결정 D2·O1·O2).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFrameBatch } from '../../src/ui/batch.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.unstubAllGlobals();
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const control = (k: Kit, label: string): HTMLElement => {
  const found = k.part('toolbar').querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`no control ${label}`);
  return found;
};
const callsOf = (k: Kit, name: string) => k.calls.filter((c) => c.name === name);

describe('프레임 묶음 (design.md §1)', () => {
  it('같은 프레임의 알림은 한 번에 반영하고, 해제하면 반영하지 않는다', async () => {
    const runs: string[][] = [];
    const batch = createFrameBatch(window as never, (flags) => runs.push([...flags].sort()));
    batch.mark('selection');
    batch.mark('model');
    batch.mark('selection');
    expect(runs).toEqual([]);
    await new Promise((r) => window.requestAnimationFrame(() => r(null)));
    expect(runs).toEqual([['model', 'selection']]);
    batch.mark('viewport');
    batch.dispose();
    await new Promise((r) => window.requestAnimationFrame(() => r(null)));
    expect(runs).toHaveLength(1);
    batch.mark('viewport');
    batch.flush();
    expect(runs).toHaveLength(1);
  });
});

describe('툴바 구성 (REQ-UI-004·021)', () => {
  it('role=toolbar 안에 모든 컨트롤이 있고 각각 aria-label이 있다', () => {
    const k = kit();
    const bar = k.part('toolbar');
    expect(bar.getAttribute('role')).toBe('toolbar');
    // SPEC-CANVAS-001 design.md §12.1: 테이블 추가·그룹 만들기는 아래 편집 도구 막대로 옮겼다(test/ui/edit-tools.test.ts)
    for (const label of [
      LABELS.undo,
      LABELS.redo,
      LABELS.copy,
      LABELS.paste,
      LABELS.layoutAll,
      LABELS.layoutSelection,
      LABELS.layoutOverlaps,
      LABELS.namesLogical,
      LABELS.namesPhysical,
      LABELS.namesBoth,
      LABELS.fieldType,
      LABELS.fieldPk,
      LABELS.fieldNn,
      LABELS.fieldDefault,
      LABELS.fieldComment,
      LABELS.notationIe,
      LABELS.notationIdef1x,
      LABELS.shadow,
      LABELS.darkTheme,
      // SPEC-AREA-001 design.md §7.3·§12.1: 주제 영역 선택기·만들기는 툴바에서 빠져 아래 탭 띠로 옮겼다
      LABELS.search,
      LABELS.searchOpen,
      LABELS.fitAll,
      LABELS.filePanel,
    ]) {
      expect(control(k, label), label).toBeTruthy();
    }
    expect(bar.querySelectorAll('[role="radiogroup"]')).toHaveLength(2);
    // roving tabindex: 탭 순서에는 하나만
    expect(bar.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('방향키로 버튼 사이를 옮긴다(roving tabindex)', () => {
    const k = kit();
    // 첫 컨트롤은 실행 취소다(SPEC-CANVAS-001 M4)
    const first = control(k, LABELS.undo);
    first.focus();
    key(first, 'ArrowRight');
    expect(document.activeElement).toBe(control(k, LABELS.redo));
    expect(control(k, LABELS.redo).tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    key(control(k, LABELS.redo), 'ArrowLeft');
    expect(document.activeElement).toBe(first);
  });

  // U-01 테이블 추가 시험은 막대 시험(test/ui/edit-tools.test.ts)으로 옮겼다(SPEC-CANVAS-001 design.md §12.1)

  it('U-02·U-03 실행 취소·다시 실행, 자동 배치, 화면 맞춤은 대응 API를 부른다', async () => {
    const k = kit();
    // SPEC-UI-003 design.md §8.1: 자동 배치 메뉴의 "선택"은 선택이 없으면 비활성이라 테이블을 먼저 고른다(준비만)
    k.select(['member']);
    await k.frame();
    control(k, LABELS.undo).click();
    control(k, LABELS.redo).click();
    control(k, LABELS.layoutAll).click();
    control(k, LABELS.layoutSelection).click();
    control(k, LABELS.fitAll).click();
    expect(k.calls.filter((c) => ['undo', 'redo', 'relayout', 'fitAll'].includes(c.name))).toEqual([
      { name: 'undo', args: [] },
      { name: 'redo', args: [] },
      { name: 'relayout', args: ['all'] },
      { name: 'relayout', args: ['selection'] },
      { name: 'fitAll', args: [] },
    ]);
  });

  it('U-08·U-09·U-10 이름 모드·항목·표기법·그림자(O2)는 setView 하나씩이고, 표시가 모델을 따라간다(O1)', async () => {
    const k = kit();
    control(k, LABELS.namesPhysical).click();
    control(k, LABELS.fieldType).click();
    control(k, LABELS.notationIdef1x).click();
    control(k, LABELS.shadow).click();
    expect(callsOf(k, 'setView').map((c) => c.args[0])).toEqual([
      { names: 'physical' },
      { visibleFields: ['pk', 'nn', 'default', 'comment'] },
      { notation: 'idef1x' },
      { tableShadow: false },
    ]);
    await k.frame();
    expect(control(k, LABELS.namesPhysical).getAttribute('aria-checked')).toBe('true');
    expect(control(k, LABELS.namesLogical).getAttribute('aria-checked')).toBe('false');
    expect(control(k, LABELS.fieldType).getAttribute('aria-pressed')).toBe('false');
    expect(control(k, LABELS.shadow).getAttribute('aria-pressed')).toBe('false');
    // O1: 실행 취소로 보기 설정이 돌아오면 change 알림으로 다시 맞춘다
    k.editor.undo();
    k.editor.undo();
    await k.frame();
    expect(control(k, LABELS.shadow).getAttribute('aria-pressed')).toBe('true');
    expect(control(k, LABELS.notationIdef1x).getAttribute('aria-checked')).toBe('false');
  });

  it('U-17 어두운 테마 토글: setTheme, aria-pressed, 모든 부품의 테마 표시가 바뀐다', async () => {
    const k = kit();
    control(k, LABELS.darkTheme).click();
    expect(callsOf(k, 'setTheme').map((c) => c.args)).toEqual([['dark']]);
    await k.frame();
    expect(control(k, LABELS.darkTheme).getAttribute('aria-pressed')).toBe('true');
    for (const part of ['toolbar', 'inspector', 'zoomButtons', 'importExportMenu']) {
      expect(k.part(part).dataset.erdTheme, part).toBe('dark');
    }
  });

  // SPEC-AREA-001 design.md §7.3·§12.1: U-18(주제 영역 선택기)·U-19(주제 영역 만들기) 시험을 지웠다.
  // 같은 행은 test/ui/area-toolbar.test.ts·e2e/area-tabs.spec.ts가 맡는다

  // U-20 그룹 만들기 시험은 막대 시험(test/ui/edit-tools.test.ts)으로 옮겼다(SPEC-CANVAS-001 design.md §12.1)

  it('U-11·U-12 검색: 입력하면 결과 목록만 고치고(그대로 맞는 것은 search 결과와 같은 요소), 항목을 누르거나 Enter로 고를 때(그리고 SPEC-UI-004 화살표로 항목이 초점을 받을 때) focusElement', async () => {
    const k = kit();
    control(k, LABELS.searchOpen).click();
    const input = control(k, LABELS.search) as HTMLInputElement;
    typeInto(input, 'mem');
    const items = [
      ...k.part('toolbar').querySelectorAll<HTMLElement>('[data-erd-results] [data-id]'),
    ];
    const returned = items.map((e) => e.dataset.id);
    // 차례는 잘 맞는 것부터(2026-12-24 사용자 요청)
    expect([...returned].sort()).toEqual(
      k.editor
        .search('mem')
        .map((r) => r.id)
        .sort(),
    );
    expect(callsOf(k, 'focusElement')).toHaveLength(0);
    items[1]?.querySelector('button')?.click();
    expect(callsOf(k, 'focusElement').map((c) => c.args)).toEqual([[returned[1]]]);
    typeInto(input, 'orders');
    key(input, 'Enter', { isComposing: true });
    expect(callsOf(k, 'focusElement')).toHaveLength(1);
    key(input, 'Enter');
    expect(callsOf(k, 'focusElement').map((c) => c.args[0])).toEqual([returned[1], 'orders']);
  });

  it('U-04·U-05 복사는 시스템 클립보드에 text/plain을 쓰고, 붙여넣기는 시스템 클립보드 글자로 paste를 부른다', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async (t: string) => void written.push(t),
        readText: async () => 'pasted text',
      },
    });
    const k = kit();
    k.editor.copySelection = () => ({ text: 'erd text', json: '{}' });
    k.select(['member']);
    await k.frame();
    control(k, LABELS.copy).click();
    control(k, LABELS.paste).click();
    await k.frame();
    expect(written).toEqual(['erd text']);
    expect(callsOf(k, 'paste').map((c) => c.args)).toEqual([['pasted text']]);
  });

  it('D2 읽기 전용: 구조를 바꾸는 동작은 숨기고 보기·테마·검색·맞춤·복사·메뉴는 둔다', () => {
    const k = kit({ readOnly: true });
    // SPEC-UI-003 C2: 보이는 컨트롤은 패널을 닫은 상태와 보기 패널, 편집 메뉴, 검색 상자를 하나씩 연 상태에서 모아 센다(닫힌 패널 안은 빠진다)
    const shown = (): (string | null)[] =>
      [...k.part('toolbar').querySelectorAll('[aria-label]')]
        .filter((e) => !(e as HTMLElement).hidden && !e.closest('[hidden]'))
        .map((e) => e.getAttribute('aria-label'));
    const labels = shown();
    const edit = control(k, LABELS.editPanel).querySelector('button') as HTMLButtonElement;
    for (const opener of [control(k, LABELS.viewPanel), edit, control(k, LABELS.searchOpen)]) {
      opener.click();
      labels.push(...shown());
    }
    for (const gone of [
      LABELS.addTable,
      LABELS.undo,
      LABELS.redo,
      LABELS.paste,
      LABELS.layoutAll,
      LABELS.layoutSelection,
      LABELS.layoutOverlaps,
      LABELS.deleteSelection,
      LABELS.newSubjectArea,
      LABELS.newGroup,
    ]) {
      expect(labels, gone).not.toContain(gone);
    }
    for (const kept of [
      LABELS.copy,
      LABELS.namesPhysical,
      LABELS.fieldType,
      LABELS.notationIe,
      LABELS.shadow,
      LABELS.darkTheme,
      // SPEC-AREA-001 design.md §7.3·§12.1: 주제 영역 선택기는 툴바에서 빠졌다(띠의 탭이 맡음)
      LABELS.search,
      LABELS.fitAll,
      LABELS.filePanel,
    ]) {
      expect(labels, kept).toContain(kept);
    }
  });
});

// SPEC-UI-004: 검색 결과 목록 키보드 탐색과 소속 테이블 이름(REQ-SKB-001~005·007·009~011)
describe('SPEC-UI-004 검색 결과 키보드 탐색과 소속 테이블 이름', () => {
  /** "검색 열기"를 눌러 검색 상자를 열고(초점이 검색칸으로 감) query를 넣는다 */
  const openSearch = (k: Kit, query?: string): HTMLInputElement => {
    control(k, LABELS.searchOpen).click();
    const input = control(k, LABELS.search) as HTMLInputElement;
    if (query !== undefined) typeInto(input, query);
    return input;
  };
  const list = (k: Kit) => k.part('toolbar').querySelector('[data-erd-results]') as HTMLElement;
  const box = (k: Kit) => k.part('toolbar').querySelector('[data-erd-search]') as HTMLElement;
  const item = (k: Kit, id: string) =>
    k
      .part('toolbar')
      .querySelector(`[data-erd-results] [data-id="${id}"] > button`) as HTMLButtonElement;
  const focusCalls = (k: Kit) => callsOf(k, 'focusElement').map((c) => c.args);
  /** 결과 R(mem): 전제 n ≥ 3. 결과 목록 [data-id] 차례(잘 맞는 것부터)이고 search 결과와 같은 요소다 */
  const resultsR = (k: Kit): string[] => {
    const r = [...list(k).querySelectorAll<HTMLElement>('[data-id]')].map(
      (e) => e.dataset.id as string,
    );
    expect(r.length).toBeGreaterThanOrEqual(3);
    expect([...r].sort()).toEqual(
      k.editor
        .search('mem')
        .map((x) => x.id)
        .sort(),
    );
    return r;
  };
  /** 열린 검색 + 결과 R + 검색칸 ↓로 초점이 R[0] 항목(호출 1) */
  const inList = (k: Kit) => {
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    key(input, 'ArrowDown');
    return { input, R, at: (i: number) => item(k, R.at(i) as string) };
  };

  it('AC-SKB-001 검색칸 ↓는 첫 결과 항목으로 초점을 옮기고 focusElement를 한 번 부른다', () => {
    const k = kit();
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    expect(document.activeElement).toBe(input);
    expect(focusCalls(k)).toEqual([]);
    const e = key(input, 'ArrowDown');
    expect(document.activeElement).toBe(item(k, R[0] as string));
    expect(focusCalls(k)).toEqual([[R[0]]]);
    expect(e.defaultPrevented).toBe(true);
    expect(list(k).hidden).toBe(false);
  });

  it('AC-SKB-002 목록 안 ↑·↓는 이웃 항목으로 옮기고, 마지막 항목의 ↓는 처음으로 돌지 않는다', () => {
    // (1) ArrowDown
    let k = kit();
    let s = inList(k);
    let e = key(s.at(0), 'ArrowDown');
    expect(document.activeElement).toBe(s.at(1));
    expect(focusCalls(k)).toEqual([[s.R[0]], [s.R[1]]]);
    expect(e.defaultPrevented).toBe(true);
    // (2) 마지막 항목까지 간 뒤 ArrowDown 한 번 더
    k = kit();
    s = inList(k);
    const n = s.R.length;
    for (let i = 0; i < n - 1; i++) key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(document.activeElement).toBe(s.at(-1));
    expect(focusCalls(k)).toHaveLength(n);
    e = key(s.at(-1), 'ArrowDown');
    expect(document.activeElement).toBe(s.at(-1));
    expect(e.defaultPrevented).toBe(false);
    expect(focusCalls(k)).toHaveLength(n);
    // (3) R[2]에서 ArrowUp
    k = kit();
    s = inList(k);
    key(s.at(0), 'ArrowDown');
    key(s.at(1), 'ArrowDown');
    e = key(s.at(2), 'ArrowUp');
    expect(document.activeElement).toBe(s.at(1));
    expect(focusCalls(k).at(-1)).toEqual([s.R[1]]);
    expect(e.defaultPrevented).toBe(true);
  });

  it('AC-SKB-003 첫 항목의 ↑는 검색칸으로 돌아가고(목록은 열린 채, 호출 없음), 다시 ↓로 들어간다', () => {
    const k = kit();
    const s = inList(k);
    const e = key(s.at(0), 'ArrowUp');
    expect(document.activeElement).toBe(s.input);
    expect(list(k).hidden).toBe(false);
    expect(focusCalls(k)).toHaveLength(1);
    expect(e.defaultPrevented).toBe(true);
    key(s.input, 'ArrowDown');
    expect(document.activeElement).toBe(s.at(0));
    expect(focusCalls(k)).toHaveLength(2);
    expect(focusCalls(k).at(-1)).toEqual([s.R[0]]);
  });

  it('AC-SKB-004 Home·End는 첫·마지막 항목으로 가고, 이미 그 끝이면 아무것도 하지 않는다', () => {
    // (1) End
    let k = kit();
    let s = inList(k);
    let e = key(s.at(0), 'End');
    expect(document.activeElement).toBe(s.at(-1));
    expect(focusCalls(k).at(-1)).toEqual([s.R.at(-1)]);
    expect(e.defaultPrevented).toBe(true);
    // (2) End 뒤 Home
    k = kit();
    s = inList(k);
    key(s.at(0), 'End');
    e = key(s.at(-1), 'Home');
    expect(document.activeElement).toBe(s.at(0));
    expect(focusCalls(k).at(-1)).toEqual([s.R[0]]);
    expect(e.defaultPrevented).toBe(true);
    // (3) 첫 항목에서 Home
    k = kit();
    s = inList(k);
    e = key(s.at(0), 'Home');
    expect(document.activeElement).toBe(s.at(0));
    expect(focusCalls(k)).toHaveLength(1);
    expect(e.defaultPrevented).toBe(false);
    // (4) End 뒤 End
    k = kit();
    s = inList(k);
    key(s.at(0), 'End');
    const after = focusCalls(k).length;
    e = key(s.at(-1), 'End');
    expect(document.activeElement).toBe(s.at(-1));
    expect(focusCalls(k)).toHaveLength(after);
    expect(e.defaultPrevented).toBe(false);
  });

  it('AC-SKB-005 목록 안 Escape는 목록만 닫고 검색칸으로(상자는 열린 채, 전파 멈춤), 검색칸 Escape는 상자를 닫는다', () => {
    const k = kit();
    const s = inList(k);
    key(s.at(0), 'ArrowDown');
    expect(focusCalls(k)).toHaveLength(2);
    const seen: string[] = [];
    k.part('toolbar').addEventListener('keydown', (ev) => seen.push(ev.key));
    const e = key(s.at(1), 'Escape');
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
    expect(box(k).hidden).toBe(false);
    expect(control(k, LABELS.searchOpen).getAttribute('aria-expanded')).toBe('true');
    expect(e.defaultPrevented).toBe(true);
    expect(seen.filter((x) => x === 'Escape')).toHaveLength(0);
    expect(focusCalls(k)).toHaveLength(2);
    // (2) 이어서 검색칸 Escape(REQ-SKB-006, 지금 동작)
    key(s.input, 'Escape');
    expect(box(k).hidden).toBe(true);
    expect(document.activeElement).toBe(control(k, LABELS.searchOpen));
  });

  it('AC-SKB-007 고르면 목록을 닫고 검색칸으로, 숨은 목록에서 검색칸 Enter는 다음 결과로 간다', () => {
    // (1) 검색칸 Enter
    let k = kit();
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    key(input, 'Enter');
    expect(focusCalls(k)).toEqual([[R[0]]]);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(box(k).hidden).toBe(false);
    // (2) ↓ 두 번 뒤 R[1] 누름
    k = kit();
    let s = inList(k);
    key(s.at(0), 'ArrowDown');
    s.at(1).click();
    expect(focusCalls(k)).toHaveLength(3);
    expect(focusCalls(k).at(-1)).toEqual([s.R[1]]);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
    // (3) 조합 중 Enter
    k = kit();
    const composing = openSearch(k, 'mem');
    key(composing, 'Enter', { isComposing: true });
    expect(focusCalls(k)).toEqual([]);
    expect(list(k).hidden).toBe(false);
    // (7) 누름으로 고른 뒤 검색칸 Enter
    k = kit();
    s = inList(k);
    key(s.at(0), 'ArrowDown');
    s.at(1).click();
    expect(focusCalls(k)).toHaveLength(3);
    key(s.input, 'Enter');
    expect(focusCalls(k)).toHaveLength(4);
    expect(focusCalls(k).at(-1)).toEqual([s.R[2]]);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
    expect(box(k).hidden).toBe(false);
    // (8) 목록 Escape 뒤 검색칸 Enter
    k = kit();
    s = inList(k);
    key(s.at(0), 'Escape');
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
    key(s.input, 'Enter');
    expect(focusCalls(k)).toHaveLength(2);
    expect(focusCalls(k).at(-1)).toEqual([s.R[1]]);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
  });

  it('차례로 보기: Enter는 다음, Shift+Enter는 이전 결과로 돌고 몇 번째인지 보인다', () => {
    const k = kit();
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    const n = R.length;
    const count = () => box(k).querySelector('[data-erd-count]')?.textContent;
    expect(count()).toBe(`0/${n}`);
    for (let i = 0; i < n; i++) {
      key(input, 'Enter');
      expect(focusCalls(k).at(-1)).toEqual([R[i]]);
      expect(count()).toBe(`${i + 1}/${n}`);
    }
    key(input, 'Enter');
    expect(focusCalls(k).at(-1)).toEqual([R[0]]);
    key(input, 'Enter', { shiftKey: true });
    expect(focusCalls(k).at(-1)).toEqual([R.at(-1)]);
    expect(count()).toBe(`${n}/${n}`);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    // 새로 입력하면 처음부터, 첫 Shift+Enter는 마지막 결과
    typeInto(input, 'mem');
    expect(count()).toBe(`0/${n}`);
    key(input, 'Enter', { shiftKey: true });
    expect(focusCalls(k).at(-1)).toEqual([R.at(-1)]);
    // 검색칸 ↓는 보던 자리에서 목록을 다시 연다
    key(input, 'ArrowDown');
    expect(list(k).hidden).toBe(false);
    expect(document.activeElement).toBe(item(k, R.at(-1) as string));
  });

  it('차례로 보기: 이전·다음 단추도 같고, 고른 항목에서 이어지며, 결과가 없으면 꺼진다', () => {
    const k = kit();
    const input = openSearch(k);
    const next = control(k, LABELS.searchNext) as HTMLButtonElement;
    const prev = control(k, LABELS.searchPrev) as HTMLButtonElement;
    const count = () => box(k).querySelector('[data-erd-count]')?.textContent;
    expect([next.disabled, prev.disabled, count()]).toEqual([true, true, '']);
    typeInto(input, 'no such thing');
    expect([next.disabled, prev.disabled, count()]).toEqual([true, true, '0/0']);
    key(input, 'Enter');
    expect(focusCalls(k)).toEqual([]);
    typeInto(input, 'mem');
    const R = resultsR(k);
    item(k, R[1] as string).click();
    next.click();
    expect(focusCalls(k)).toEqual([[R[1]], [R[2]]]);
    prev.click();
    expect(focusCalls(k).at(-1)).toEqual([R[1]]);
    expect(count()).toBe(`2/${R.length}`);
  });

  it('차례로 보기: 검색한 뒤 지워진 결과는 건너뛴다', () => {
    const k = kit();
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    const go = k.editor.focusElement.bind(k.editor);
    k.editor.focusElement = (id) => id !== R[1] && go(id);
    key(input, 'Enter');
    key(input, 'Enter');
    expect(box(k).querySelector('[data-erd-count]')?.textContent).toBe(`3/${R.length}`);
  });

  it('AC-SKB-009 입력마다 search는 한 번이고, 목록 키는 search를 부르지 않는다', () => {
    const k = kit();
    const input = openSearch(k);
    const from = k.calls.length;
    typeInto(input, 'm');
    typeInto(input, 'me');
    typeInto(input, 'mem');
    const added = k.calls.slice(from);
    expect(added.filter((c) => c.name === 'search').map((c) => c.args)).toEqual([
      ['m'],
      ['me'],
      ['mem'],
    ]);
    expect([...new Set(added.map((c) => c.name))]).toEqual(['search']);
    // (2) 키 눌림 동안 search 호출 수는 그대로
    const searches = callsOf(k, 'search').length;
    key(input, 'ArrowDown');
    key(document.activeElement as HTMLElement, 'ArrowDown');
    key(document.activeElement as HTMLElement, 'ArrowUp');
    key(document.activeElement as HTMLElement, 'End');
    key(document.activeElement as HTMLElement, 'Escape');
    key(input, 'Enter');
    expect(callsOf(k, 'search')).toHaveLength(searches);
  });

  it('AC-SKB-010 컬럼 결과는 소속 테이블 이름을 결과 글자 뒤에 두고, 테이블 결과와 소속을 못 찾은 컬럼에는 두지 않는다', () => {
    // (1) member_id: 두 테이블의 같은 이름 컬럼
    let k = kit();
    openSearch(k, 'member_id');
    expect(
      [...list(k).querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id),
    ).toEqual(['member.member_id', 'orders.member_id']);
    for (const [id, owner] of [
      ['member.member_id', '회원'],
      ['orders.member_id', '주문'],
    ] as const) {
      const b = item(k, id);
      const text = b.querySelector('[data-erd-result]');
      const name = b.querySelector('[data-erd-owner]');
      expect(text?.textContent).toBe('member_id');
      expect(name?.textContent).toBe(owner);
      expect(text?.nextElementSibling).toBe(name);
    }
    // (2) 테이블 결과에는 소속 이름이 없다
    k = kit();
    openSearch(k, 'orders');
    expect(item(k, 'orders').querySelector('[data-erd-owner]')).toBeNull();
    // (3) 모델에 없는 테이블의 컬럼
    k = kit();
    k.editor.search = () => [
      { kind: 'column', id: 'ghost.col', tableId: 'ghost', physicalName: 'col' },
    ];
    openSearch(k, 'col');
    expect(
      [...list(k).querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id),
    ).toEqual(['ghost.col']);
    const ghost = item(k, 'ghost.col');
    expect(ghost.querySelector('[data-erd-result]')?.textContent).toBe('col');
    expect(ghost.querySelector('[data-erd-owner]')).toBeNull();
    expect(ghost.getAttribute('aria-label')).toBe('col');
  });

  it('AC-SKB-011 접근 이름은 "결과 글자, 소속 이름"이고 목록 구조·tabindex·속성은 그대로다', () => {
    // (1)
    let k = kit();
    openSearch(k, 'member_id');
    expect(item(k, 'member.member_id').getAttribute('aria-label')).toBe('member_id, 회원');
    expect(item(k, 'orders.member_id').getAttribute('aria-label')).toBe('member_id, 주문');
    // 보이는 글자(결과 글자와 소속 이름 사이 공백 하나)가 접근 이름에 들어 있어야 axe label-content-name-mismatch(WCAG 2.5.3)가
    // 통과한다. axe는 문장 부호를 지우고 비교하므로 "member_id 회원"은 "member_id, 회원"에 들어 있다. 공백 글자는 flex 안이라 그려지지 않는다
    expect(item(k, 'member.member_id').textContent).toBe('member_id 회원');
    // (2)
    k = kit();
    openSearch(k, 'orders');
    expect(item(k, 'orders').getAttribute('aria-label')).toBe('주문 (orders)');
    // (3)
    k = kit();
    const input = openSearch(k, 'mem');
    const R = resultsR(k);
    const ul = list(k);
    expect(ul.tagName).toBe('UL');
    expect(ul.getAttribute('aria-label')).toBe(LABELS.searchResults);
    expect(ul.hasAttribute('role')).toBe(false);
    const lis = [...ul.children] as HTMLElement[];
    expect(lis.map((li) => li.tagName)).toEqual(R.map(() => 'LI'));
    expect(lis.map((li) => li.dataset.id)).toEqual(R);
    for (const li of lis) {
      expect(li.children).toHaveLength(1);
      expect(li.firstElementChild?.tagName).toBe('BUTTON');
      expect(li.firstElementChild?.getAttribute('tabindex')).toBe('-1');
    }
    expect(input.hasAttribute('aria-expanded')).toBe(false);
    expect(input.hasAttribute('role')).toBe(false);
    const stops = [...k.part('toolbar').querySelectorAll('[tabindex="0"]')];
    expect(stops).toHaveLength(1);
    expect(stops[0]?.closest('[data-erd-results]')).toBeNull();
  });
});

// 2026-12-24 사용자 요청: 주제 영역 테이블 목록과 같은 느슨한 찾기(ui/name-match.ts)
describe('툴바 검색의 느슨한 찾기', () => {
  const found = (k: Kit, query: string): (string | undefined)[] => {
    const input = control(k, LABELS.search) as HTMLInputElement;
    typeInto(input, query);
    return [...k.part('toolbar').querySelectorAll<HTMLElement>('[data-erd-results] [data-id]')].map(
      (e) => e.dataset.id,
    );
  };

  it('글자 차례·오타·초성으로 찾고, 그대로 맞는 것이 먼저, 비슷하면 테이블이 컬럼보다 먼저다', () => {
    const k = kit();
    control(k, LABELS.searchOpen).click();
    expect(found(k, 'ㅎㅇ')).toEqual(['member']);
    expect(found(k, 'memebr')).toEqual(['member', 'member.member_id', 'orders.member_id']);
    expect(found(k, 'ordid')).toEqual(['orders.order_id']);
    // "ord" 그대로: 테이블 orders, 컬럼 order_id
    expect(found(k, 'ord')).toEqual(['orders', 'orders.order_id']);
    expect(found(k, '  ')).toEqual([]);
  });

  it('지금 탭에 숨은 테이블과 그 컬럼은 느슨하게도 찾지 않는다', () => {
    const k = kit();
    control(k, LABELS.searchOpen).click();
    k.editor.setView({ subjectAreaId: 'sa1' });
    expect(found(k, 'memebr')).toEqual(['member', 'member.member_id']);
    expect(found(k, 'ㅈㅁ')).toEqual([]);
  });

  it('메모·도형 글은 그대로 맞을 때만 찾고, 그대로 맞는 이름 뒤 느슨하게 맞는 이름 앞에 둔다', () => {
    const k = kit();
    control(k, LABELS.searchOpen).click();
    const exact = k.editor.search.bind(k.editor);
    k.editor.search = (q) => [
      ...exact(q),
      ...(q === 'ordid' || q === 'ord'
        ? [{ kind: 'note' as const, id: 'n1', tableId: 'n1', physicalName: 'ordid 메모' }]
        : []),
    ];
    expect(found(k, 'ordid')).toEqual(['n1', 'orders.order_id']);
    expect(found(k, 'ord')).toEqual(['orders', 'orders.order_id', 'n1']);
  });

  it('줄은 200개까지 그리고 안내 줄을 둔다. 그 뒤 결과도 Enter로 돌아보며, 그때 ↓는 마지막 줄로 간다', () => {
    const base = kit();
    const schema = modelOf(base.editor);
    const one = schema.tables[0] as (typeof schema.tables)[number];
    const k = kit({
      schema: {
        ...schema,
        tables: Array.from({ length: 250 }, (_, i) => ({
          ...one,
          id: `t${i}`,
          physicalName: `zone_${i}`,
          columns: one.columns.map((c) => ({ ...c, id: `t${i}.${c.id}` })),
        })),
        relationships: [],
        subjectAreas: [],
        groups: [],
      },
    });
    control(k, LABELS.searchOpen).click();
    expect(found(k, 'zone')).toHaveLength(200);
    const results = k.part('toolbar').querySelector('[data-erd-results]') as HTMLElement;
    expect(results.lastElementChild?.textContent).toBe(LABELS.areaNarrow);
    const input = control(k, LABELS.search) as HTMLInputElement;
    key(input, 'Enter', { shiftKey: true });
    const count = k.part('toolbar').querySelector('[data-erd-count]');
    expect(count?.textContent).toBe('250/250');
    key(input, 'ArrowDown');
    expect(document.activeElement).toBe(results.querySelectorAll('button')[199]);
  });
});

// SPEC-EDIT-001 M4 툴바 검색의 그룹 결과와 접힌 그룹 숨은 소속 고르기(REQ-EDIT-012, AC-EDIT-012 (5)(6)·(7)~(12), design.md DE6)
describe('SPEC-EDIT-001 툴바 그룹 검색', () => {
  const openSearch = (k: Kit, query: string): HTMLInputElement => {
    control(k, LABELS.searchOpen).click();
    const input = control(k, LABELS.search) as HTMLInputElement;
    typeInto(input, query);
    return input;
  };
  const list = (k: Kit) => k.part('toolbar').querySelector('[data-erd-results]') as HTMLElement;
  const item = (k: Kit, id: string) =>
    k
      .part('toolbar')
      .querySelector(`[data-erd-results] [data-id="${id}"] > button`) as HTMLButtonElement;
  /** 감시 기록 가운데 모델 변경과 이동 호출만 차례로(execute는 명령 종류까지) */
  const trail = (k: Kit, from: number) =>
    k.calls
      .slice(from)
      .filter((c) => c.name === 'execute' || c.name === 'focusElement')
      .map((c) =>
        c.name === 'execute'
          ? `execute:${(c.args[0] as { type: string }).type}`
          : `focusElement:${c.args[0] as string}`,
      );
  const collapsedOf = (k: Kit, id: string) =>
    modelOf(k.editor).groups.find((g) => g.id === id)?.collapsed;
  const g0 = async () => (await import('../support/group-schema.js')).groupSchema();
  const collapse = (k: Kit) =>
    k.editor.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } });
  const searches = (k: Kit) => callsOf(k, 'search').length;

  it('AC-EDIT-012 그룹 결과 줄', async () => {
    const k = kit({ schema: await g0() });
    const input = openSearch(k, '주문 처리');
    const node = item(k, 'g1');
    // (5) 결과 줄 글 "주문 처리", 흐린 보조 글 "그룹"
    expect(node.querySelector('[data-erd-result]')?.textContent).toBe('주문 처리');
    expect(node.querySelector('[data-erd-owner]')?.textContent).toBe(LABELS.group);
    expect(LABELS.group).toBe('그룹');
    expect(node.getAttribute('aria-label')).toBe('주문 처리, 그룹');
    const from = k.calls.length;
    key(input, 'ArrowDown');
    expect(trail(k, from)).toEqual(['focusElement:g1']);
    expect(k.editor.getSelection()).toEqual(['g1']);
    // (6) 이어서 Enter(단추 기본 동작 = 누름): 목록 닫힘, DOM 초점 검색칸, 선택 그대로
    node.click();
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(k.editor.getSelection()).toEqual(['g1']);
    expect(trail(k, from)).toEqual(['focusElement:g1', 'focusElement:g1']);
    expect(searches(k)).toBe(1);
  });

  it('AC-EDIT-012 숨은 소속 미리 보기와 고르기 (7)~(12)', async () => {
    // (7) 접고 d를 잰 뒤 ↓·↑로 order_item 테이블 결과까지: 미리 보기는 focusElement만, 모델 그대로
    let k = kit({ schema: await g0() });
    collapse(k);
    const d = k.undoDepth();
    // "order_i": order_item 테이블 다음에 컬럼 order_item.order_id(↓·↑로 옮길 이웃)
    let input = openSearch(k, 'order_i');
    const ids = [...list(k).querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id);
    expect(ids.slice(0, 2)).toEqual(['order_item', 'order_item.order_id']);
    let from = k.calls.length;
    key(input, 'ArrowDown');
    key(item(k, ids[0] as string), 'ArrowDown');
    key(item(k, ids[1] as string), 'ArrowUp');
    expect(trail(k, from)).toEqual([
      'focusElement:order_item',
      `focusElement:${ids[1] as string}`,
      'focusElement:order_item',
    ]);
    expect(collapsedOf(k, 'g1')).toBe(true);
    expect(k.undoDepth()).toBe(d);
    // (8) 이어서 그 결과에서 Enter(누름): updateGroup 하나 → focusElement 한 번
    from = k.calls.length;
    item(k, 'order_item').click();
    expect(trail(k, from)).toEqual(['execute:updateGroup', 'focusElement:order_item']);
    const cmd = callsOf(k, 'execute').at(-1)?.args[0] as { groupId: string; set: object };
    expect(cmd.groupId).toBe('g1');
    expect(Object.keys(cmd.set)).toEqual(['collapsed']);
    expect(collapsedOf(k, 'g1')).toBeUndefined();
    expect(k.undoDepth()).toBe(d + 1);
    expect(list(k).hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    // (9) 이어서 실행 취소 한 번: 다시 접힘
    k.editor.undo();
    expect(collapsedOf(k, 'g1')).toBe(true);
    expect(k.undoDepth()).toBe(d);
    expect(searches(k)).toBe(1);

    // (10) 컬럼 결과 포인터 누름: updateGroup 하나 뒤 focusElement(컬럼) 한 번
    k = kit({ schema: await g0() });
    collapse(k);
    openSearch(k, 'order_id');
    from = k.calls.length;
    item(k, 'order_item.order_id').click();
    expect(trail(k, from)).toEqual(['execute:updateGroup', 'focusElement:order_item.order_id']);
    expect(collapsedOf(k, 'g1')).toBeUndefined();

    // 검색칸 Enter(첫 결과 고르기)도 고르기다
    k = kit({ schema: await g0() });
    collapse(k);
    input = openSearch(k, 'order_item');
    from = k.calls.length;
    key(input, 'Enter');
    expect(trail(k, from)).toEqual(['execute:updateGroup', 'focusElement:order_item']);

    // (11) 읽기 전용: 고르기도 focusElement만
    k = kit({ schema: await g0(), readOnly: true });
    collapse(k);
    const before = k.editor.serialize('json');
    input = openSearch(k, 'order_item');
    from = k.calls.length;
    key(input, 'ArrowDown');
    item(k, 'order_item').click();
    expect(trail(k, from)).toEqual(['focusElement:order_item', 'focusElement:order_item']);
    expect(k.editor.serialize('json')).toBe(before);

    // (12) 접힌 그룹의 그룹 결과를 고름: 펼치지 않음
    k = kit({ schema: await g0() });
    collapse(k);
    openSearch(k, '주문 처리');
    from = k.calls.length;
    item(k, 'g1').click();
    expect(trail(k, from)).toEqual(['focusElement:g1']);
    expect(collapsedOf(k, 'g1')).toBe(true);

    // 펼친 그룹의 소속 결과를 고르면 모델 변경 없이 focusElement만(지금 동작 그대로)
    k = kit({ schema: await g0() });
    openSearch(k, 'order_item');
    from = k.calls.length;
    item(k, 'order_item').click();
    expect(trail(k, from)).toEqual(['focusElement:order_item']);
    expect(searches(k)).toBe(1);
  });
});
