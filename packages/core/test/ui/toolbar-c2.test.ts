// @vitest-environment happy-dom
// SPEC-UI-003 M4 툴바 C2(design.md §8.1~§8.3, REQ-TED-018~020): 묶음·구분선·패널 단추, roving의 끝, 비활성 건너뜀, 읽기 전용의 빈 묶음,
// 보기·다이어그램 패널과 파일 메뉴 열고 닫기, 패널 안 라디오 키, 자동 배치 메뉴, 넘침 메뉴 안 검색 상자의 Escape 두 단계,
// 넓어질 때 초점이 든 묶음(AC-TED-020 (5)). happy-dom은 Tab 키로 초점을 옮기지 않고 배치를 계산하지 않는다 — Tab 경로와 실제 폭은 e2e가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import type { UiPartFactory } from '../../src/ui/types.js';
import { key, mountKit, typeInto, type Kit } from './kit.js';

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
const bar = (k: Kit): HTMLElement => k.part('toolbar');
const control = (k: Kit, label: string): HTMLElement => {
  const found = bar(k).querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`no control ${label}`);
  return found;
};
const panel = (k: Kit, kind: 'view' | 'diagram'): HTMLElement =>
  bar(k).querySelector(`[data-erd-toolbar-panel="${kind}"]`) as HTMLElement;
const active = (): string | null => document.activeElement?.getAttribute('aria-label') ?? null;
const shownOnBar = (node: Element): boolean =>
  !(node as HTMLElement).hidden && node.closest('[hidden]') === null;

/** roving 순서(AC-TED-018 (3)). SPEC-CANVAS-001 M4: 테이블 추가·그룹 만들기는 아래 편집 도구 막대로 옮겨 첫 컨트롤은 실행 취소다 */
const ROVING = [
  LABELS.undo,
  LABELS.redo,
  LABELS.copy,
  LABELS.paste,
  LABELS.autoLayout,
  LABELS.searchOpen,
  LABELS.fitAll,
  LABELS.viewPanel,
  LABELS.targetDb,
  LABELS.filePanel,
];

/** 첫 컨트롤에서 ArrowRight를 끝까지(멈출 때까지) 누르며 지나간 컨트롤 이름을 모은다 */
function walkRight(k: Kit): string[] {
  const first = control(k, LABELS.undo);
  first.focus();
  const seen = [active() ?? ''];
  for (let i = 0; i < 30; i++) {
    key(document.activeElement as HTMLElement, 'ArrowRight');
    const now = active() ?? '';
    if (now === seen[seen.length - 1]) break;
    seen.push(now);
  }
  return seen;
}

describe('AC-TED-018 툴바 묶음과 키보드 (REQ-TED-018)', () => {
  // SPEC-CANVAS-001 design.md §12.1: 만들기 묶음(groupCreate)이 막대로 옮겨 묶음 넷, 구분선 셋이다
  it('(2) 툴바 직속 자식은 묶음 넷 사이 구분선 셋, 그 뒤 보기·다이어그램(빈 동안 숨김)·대상 DB·파일', () => {
    const k = kit();
    const kids = [...bar(k).children].filter(
      (c) =>
        !c.hasAttribute('data-erd-overflow') &&
        !c.hasAttribute('data-erd-toolbar-panel') &&
        c.getAttribute('aria-label') !== LABELS.more,
    );
    expect(
      kids.map((c) => [c.getAttribute('role') ?? c.tagName, c.getAttribute('aria-label')]),
    ).toEqual([
      ['group', LABELS.groupHistory],
      ['separator', null],
      ['group', LABELS.groupClipboard],
      ['separator', null],
      ['group', LABELS.groupArrange],
      ['separator', null],
      ['group', LABELS.groupFind],
      ['BUTTON', LABELS.viewPanel],
      ['BUTTON', LABELS.diagramPanel],
      ['LABEL', null],
      ['BUTTON', LABELS.filePanel],
    ]);
    expect(control(k, LABELS.diagramPanel).hidden).toBe(true);
    for (const b of kids.slice(-4).filter((c) => c.tagName === 'BUTTON')) {
      expect(b.getAttribute('aria-haspopup')).toBe('dialog');
      expect(b.getAttribute('aria-expanded')).toBe('false');
      expect(b.textContent).toBe(b.getAttribute('aria-label'));
    }
    for (const s of kids.filter((c) => c.getAttribute('role') === 'separator'))
      expect(shownOnBar(s)).toBe(true);
  });

  it('(3) ArrowRight는 툴바 위 컨트롤을 차례로 지나 마지막(파일)에서 멈춘다(처음으로 돌지 않음)', () => {
    const k = kit();
    expect(walkRight(k)).toEqual(ROVING);
    const last = control(k, LABELS.filePanel);
    expect(document.activeElement).toBe(last);
    key(last, 'ArrowRight');
    expect(document.activeElement).toBe(last);
    expect(last.tabIndex).toBe(0);
  });

  it('(3a) 첫 컨트롤(실행 취소)의 ArrowLeft는 초점과 tabindex를 그대로 둔다(마지막으로 돌지 않음)', () => {
    const k = kit();
    const first = control(k, LABELS.undo);
    first.focus();
    const before = [...bar(k).querySelectorAll('[tabindex="0"]')];
    key(first, 'ArrowLeft');
    expect(document.activeElement).toBe(first);
    const after = [...bar(k).querySelectorAll('[tabindex="0"]')];
    expect(after).toEqual(before);
    expect(after).toEqual([first]);
  });

  it('(4) 시험 도구가 복사 단추를 비활성으로 만들면 ArrowRight 반복이 그 단추를 건너뛴다', () => {
    const k = kit();
    const copy = control(k, LABELS.copy) as HTMLButtonElement;
    copy.disabled = true;
    let focusedCopy = false;
    copy.addEventListener('focus', () => (focusedCopy = true));
    expect(walkRight(k)).toEqual(ROVING.filter((l) => l !== LABELS.copy));
    expect(focusedCopy).toBe(false);
  });

  it('(5) 선택이 없으면 자동 배치 메뉴의 "선택" 항목은 비활성이고, 테이블을 고르면 활성이다', async () => {
    const k = kit();
    const selection = control(k, LABELS.layoutSelection) as HTMLButtonElement;
    expect(selection.disabled).toBe(true);
    k.select(['member']);
    await k.frame();
    expect(selection.disabled).toBe(false);
  });

  it('(7) 읽기 전용: 숨지 않은 묶음은 클립보드·찾기, 그 사이 구분선 하나, 보기·대상 DB·파일은 보이고 tabindex=0은 복사 하나', () => {
    const k = kit({ readOnly: true });
    const groups = [...bar(k).children].filter((c) => c.getAttribute('role') === 'group');
    expect(groups.filter(shownOnBar).map((g) => g.getAttribute('aria-label'))).toEqual([
      LABELS.groupClipboard,
      LABELS.groupFind,
    ]);
    for (const hidden of [LABELS.groupHistory, LABELS.groupArrange])
      expect((control(k, hidden) as HTMLElement).hidden, hidden).toBe(true);
    const separators = [...bar(k).children].filter((c) => c.getAttribute('role') === 'separator');
    const shownSeparators = separators.filter(shownOnBar);
    expect(shownSeparators).toHaveLength(1);
    // 보이는 직속 자식 차례: 클립보드 → 구분선 → 찾기 → 보기 → 대상 DB → 파일
    expect(
      [...bar(k).children]
        .filter(shownOnBar)
        .map((c) => `${c.getAttribute('role') ?? c.tagName}:${c.getAttribute('aria-label') ?? ''}`),
    ).toEqual([
      `group:${LABELS.groupClipboard}`,
      'separator:',
      `group:${LABELS.groupFind}`,
      `BUTTON:${LABELS.viewPanel}`,
      'LABEL:',
      `BUTTON:${LABELS.filePanel}`,
    ]);
    for (const label of [LABELS.viewPanel, LABELS.targetDb, LABELS.filePanel])
      expect(shownOnBar(control(k, label)), label).toBe(true);
    expect([...bar(k).querySelectorAll('[tabindex="0"]')]).toEqual([control(k, LABELS.copy)]);
  });
});

describe('AC-TED-019 패널 열고 닫기 (REQ-TED-019)', () => {
  it('(1) "보기"를 누르면 보기 패널(role=dialog, 단추 글자로 이름)이 열리고 첫 컨트롤(고른 이름 라디오)에 초점, 라디오 묶음 2·눌림 8', () => {
    const k = kit();
    const view = control(k, LABELS.viewPanel);
    view.click();
    const box = panel(k, 'view');
    expect(box.hidden).toBe(false);
    expect(box.getAttribute('role')).toBe('dialog');
    expect(box.hasAttribute('aria-modal')).toBe(false);
    const labelledBy = document.getElementById(box.getAttribute('aria-labelledby') ?? '');
    expect(labelledBy?.textContent).toBe(LABELS.viewPanel);
    expect(view.contains(labelledBy)).toBe(true);
    expect(view.getAttribute('aria-expanded')).toBe('true');
    expect(view.getAttribute('aria-controls')).toBe(box.id);
    expect(document.activeElement).toBe(control(k, LABELS.namesLogical));
    expect(box.querySelectorAll('[role="radiogroup"]')).toHaveLength(2);
    expect(box.querySelectorAll('[aria-pressed]')).toHaveLength(8);
  });

  it('(2)(3) "다이어그램"을 누르면 보기 패널이 닫히고 다이어그램 패널이 열린다. Escape는 닫고 "다이어그램" 단추로 돌아간다', () => {
    const k = kit();
    control(k, LABELS.viewPanel).click();
    const diagram = control(k, LABELS.diagramPanel);
    diagram.click();
    expect(panel(k, 'view').hidden).toBe(true);
    expect(control(k, LABELS.viewPanel).getAttribute('aria-expanded')).toBe('false');
    expect(panel(k, 'diagram').hidden).toBe(false);
    expect(diagram.getAttribute('aria-expanded')).toBe('true');
    const event = key(document.activeElement as HTMLElement, 'Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(panel(k, 'diagram').hidden).toBe(true);
    expect(document.activeElement).toBe(diagram);
    expect(diagram.getAttribute('aria-expanded')).toBe('false');
  });

  it('(4) 초점이 패널과 그 단추 밖으로 나가면 패널이 닫힌다', () => {
    const k = kit();
    control(k, LABELS.viewPanel).click();
    expect(panel(k, 'view').hidden).toBe(false);
    k.host.focus();
    expect(panel(k, 'view').hidden).toBe(true);
  });

  it('(5) 보기 패널의 "물리명"은 setView({ names: "physical" }) 하나다(U-08과 같은 함수)', () => {
    const k = kit();
    control(k, LABELS.viewPanel).click();
    control(k, LABELS.namesPhysical).click();
    expect(k.calls.filter((c) => c.name === 'setView').map((c) => c.args[0])).toEqual([
      { names: 'physical' },
    ]);
    expect(k.editor.getView().names).toBe('physical');
  });

  it('(6) 대상 DB 선택 상자는 툴바 위에 바로 있고 보이는 이름표 "대상 DB"와 연결된다', () => {
    const k = kit();
    const select = control(k, LABELS.targetDb);
    expect(select.tagName).toBe('SELECT');
    const label = select.closest('label');
    expect(label?.parentElement).toBe(bar(k));
    expect(label?.textContent).toContain(LABELS.targetDb);
  });

  it('(7) importExportMenu를 호스트 부품으로 바꾸면 "파일" 단추가 하나 있고(aria-haspopup=dialog, aria-expanded=false) 메뉴 자리는 숨는다(개정 W4)', () => {
    const hostMenu: UiPartFactory = (slot) => {
      const node = slot.ownerDocument.createElement('div');
      slot.appendChild(node);
      return () => node.remove();
    };
    const k = kit({ ui: { importExportMenu: hostMenu } });
    const files = bar(k).querySelectorAll(`[aria-label="${LABELS.filePanel}"]`);
    expect(files).toHaveLength(1);
    expect(files[0]?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(files[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(k.ui.slot('importExportMenu')?.hidden).toBe(true);
  });

  it('(8) "파일"을 누르면 가져오기·내보내기 메뉴가 열리고 단추의 aria-expanded·aria-controls가 그 메뉴를 가리킨다', () => {
    const k = kit();
    const file = control(k, LABELS.filePanel);
    file.click();
    const menu = k.part('importExportMenu');
    expect(menu.hidden).toBe(false);
    expect(menu.getAttribute('aria-label')).toBe(LABELS.importExport);
    expect(file.getAttribute('aria-expanded')).toBe('true');
    expect(file.getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.id).not.toBe('');
  });

  /** 시험용 호스트 부품: 메뉴 자리에 div[data-host-part]와 단추 "가져오기…"·"내보내기…", 누르면 기록 */
  const recordingHostMenu =
    (log: string[]): UiPartFactory =>
    (slot) => {
      const box = slot.ownerDocument.createElement('div');
      box.dataset.hostPart = 'importExportMenu';
      for (const text of ['가져오기…', '내보내기…']) {
        const b = slot.ownerDocument.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.addEventListener('click', () => log.push(text));
        box.appendChild(b);
      }
      slot.appendChild(box);
      return () => box.remove();
    };

  it('(15) 호스트 부품: "파일"이 메뉴 자리를 팝업으로 연다(role=dialog, 접근 이름, aria-controls=자리 id, 초점 "가져오기…"), Escape는 닫고 "파일"로, 보기는 한 번에 하나, 바깥 누름·자리 안 단추 누름은 닫음, 해제 뒤 자리가 빈다', () => {
    const log: string[] = [];
    const k = kit({ ui: { importExportMenu: recordingHostMenu(log) } });
    const file = control(k, LABELS.filePanel);
    const slot = k.ui.slot('importExportMenu') as HTMLElement;
    const host = slot.querySelector<HTMLElement>('[data-host-part]');
    expect(host?.parentElement).toBe(slot);
    // 열기
    file.click();
    expect(slot.hidden).toBe(false);
    expect(slot.getAttribute('role')).toBe('dialog');
    expect(slot.getAttribute('aria-label')).toBe(LABELS.importExport);
    expect(file.getAttribute('aria-expanded')).toBe('true');
    expect(slot.id).not.toBe('');
    expect(file.getAttribute('aria-controls')).toBe(slot.id);
    expect(document.activeElement?.textContent).toBe('가져오기…');
    // Escape
    key(document.activeElement as HTMLElement, 'Escape');
    expect(slot.hidden).toBe(true);
    expect(document.activeElement).toBe(file);
    expect(file.getAttribute('aria-expanded')).toBe('false');
    // 다시 열고 보기 누름: 한 번에 하나
    file.click();
    expect(slot.hidden).toBe(false);
    control(k, LABELS.viewPanel).click();
    expect(slot.hidden).toBe(true);
    expect(panel(k, 'view').hidden).toBe(false);
    // 다시 열고 바깥(캔버스 호스트) 누름
    file.click();
    expect(slot.hidden).toBe(false);
    k.host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(slot.hidden).toBe(true);
    // 다시 열고 "내보내기…" 누름: 호스트 기록 한 번, 그 뒤 닫힘
    file.click();
    [...slot.querySelectorAll('button')].find((b) => b.textContent === '내보내기…')?.click();
    expect(log).toEqual(['내보내기…']);
    expect(slot.hidden).toBe(true);
    // 해제
    k.destroy();
    expect(slot.children).toHaveLength(0);
  });

  it('(15) 호스트 부품: 열린 자리에서 초점이 자리와 "파일" 밖으로 나가면 닫히고 초점은 옮긴 곳 그대로', () => {
    const k = kit({ ui: { importExportMenu: recordingHostMenu([]) } });
    const file = control(k, LABELS.filePanel);
    const slot = k.ui.slot('importExportMenu') as HTMLElement;
    file.click();
    const inside = document.activeElement as HTMLElement;
    k.host.focus();
    inside.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: k.host }));
    expect(slot.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
  });

  it('(16) importExportMenu: false면 "파일" 단추가 없다(REQ-UIH-011 그대로)', () => {
    const k = kit({ ui: { importExportMenu: false } });
    expect(bar(k).querySelectorAll(`[aria-label="${LABELS.filePanel}"]`)).toHaveLength(0);
  });

  it('(9) "자동 배치"는 role=menu를 열고(항목 menuitem, 메뉴 안 tabindex=0 없음) 초점은 "전체", 누르면 relayout("all") 뒤 닫힌다', () => {
    const k = kit();
    const open = control(k, LABELS.autoLayout);
    expect(open.getAttribute('aria-haspopup')).toBe('menu');
    open.click();
    const menu = bar(k).querySelector('[role="menu"]') as HTMLElement;
    expect(menu.hidden).toBe(false);
    // SPEC-LAYOUT-001 M8(UI-003 §8.1 0.1.27): 세 번째 항목 "겹침 풀기"
    expect([...menu.querySelectorAll('button')].map((b) => b.getAttribute('role'))).toEqual([
      'menuitem',
      'menuitem',
      'menuitem',
    ]);
    expect(menu.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
    expect(active()).toBe(LABELS.layoutAll);
    (document.activeElement as HTMLElement).click();
    expect(k.calls.filter((c) => c.name === 'relayout').map((c) => c.args)).toEqual([['all']]);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(open);
  });

  it('(9) 선택이 있으면 ArrowDown이 "선택" → "겹침 풀기" → "전체"로 돌고, 선택이 없으면 비활성 "선택"을 건너뛴다', async () => {
    const k = kit();
    const open = control(k, LABELS.autoLayout);
    open.click();
    key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(active()).toBe(LABELS.layoutOverlaps);
    key(document.activeElement as HTMLElement, 'Escape');
    k.select(['member']);
    await k.frame();
    open.click();
    key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(active()).toBe(LABELS.layoutSelection);
    key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(active()).toBe(LABELS.layoutOverlaps);
    key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(active()).toBe(LABELS.layoutAll);
  });

  it('(10) 파일 메뉴에서 초점이 메뉴와 단추 밖으로 나가면 닫히고 초점은 옮겨 간 곳 그대로다', () => {
    const k = kit();
    const file = control(k, LABELS.filePanel);
    file.click();
    k.host.focus();
    expect(k.part('importExportMenu').hidden).toBe(true);
    expect(file.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(k.host);
  });

  it('(11) 파일 메뉴를 연 채 "보기"를 누르면 메뉴가 닫히고 보기 패널이 열린다. 다시 "파일"을 누르면 그 반대다', () => {
    const k = kit();
    const file = control(k, LABELS.filePanel);
    const view = control(k, LABELS.viewPanel);
    file.click();
    view.click();
    expect(k.part('importExportMenu').hidden).toBe(true);
    expect(file.getAttribute('aria-expanded')).toBe('false');
    expect(panel(k, 'view').hidden).toBe(false);
    expect(view.getAttribute('aria-expanded')).toBe('true');
    file.click();
    expect(panel(k, 'view').hidden).toBe(true);
    expect(view.getAttribute('aria-expanded')).toBe('false');
    expect(k.part('importExportMenu').hidden).toBe(false);
    expect(file.getAttribute('aria-expanded')).toBe('true');
  });

  it('(12) 이름 radiogroup: 방향키는 옮기는 즉시 고르고 끝에서 돈다. 닫으면 패널 안 tabindex=0이 없고, 다시 열면 고른 라디오에 초점', () => {
    const k = kit();
    const view = control(k, LABELS.viewPanel);
    view.click();
    const box = panel(k, 'view');
    const group = box.querySelector(`[aria-label="${LABELS.names}"]`) as HTMLElement;
    const logical = control(k, LABELS.namesLogical);
    expect(document.activeElement).toBe(logical);
    const order: string[] = [];
    for (const keyName of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      const event = key(document.activeElement as HTMLElement, keyName);
      expect(event.defaultPrevented).toBe(true);
      const names = k.editor.getView().names;
      order.push(names);
      const focused = document.activeElement as HTMLElement;
      expect(focused.dataset.value).toBe(names);
      expect(focused.getAttribute('aria-checked')).toBe('true');
      expect([...group.querySelectorAll('[tabindex="0"]')]).toEqual([focused]);
      expect(box.hidden).toBe(false);
    }
    expect(order).toEqual(['physical', 'both', 'logical', 'both']);
    key(document.activeElement as HTMLElement, 'Escape');
    expect(box.hidden).toBe(true);
    expect(box.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
    for (const r of box.querySelectorAll('[role="radio"]'))
      expect((r as HTMLElement).tabIndex).toBe(-1);
    expect(bar(k).querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    view.click();
    for (const g of box.querySelectorAll('[role="radiogroup"]')) {
      const zero = [...g.querySelectorAll('[tabindex="0"]')];
      expect(zero).toHaveLength(1);
      expect(zero[0]?.getAttribute('aria-checked')).toBe('true');
    }
    expect(document.activeElement).toBe(control(k, LABELS.namesBoth));
  });

  it('(12) Space·Enter는 초점 라디오를 고르고, 이미 골랐으면 setView를 부르지 않는다', () => {
    const k = kit();
    control(k, LABELS.viewPanel).click();
    key(document.activeElement as HTMLElement, ' ');
    expect(k.calls.filter((c) => c.name === 'setView')).toHaveLength(0);
    control(k, LABELS.notationIdef1x).focus();
    key(document.activeElement as HTMLElement, 'Enter');
    expect(k.calls.filter((c) => c.name === 'setView').map((c) => c.args[0])).toEqual([
      { notation: 'idef1x' },
    ]);
  });
});

/** 넘침 스텁(toolbar-overflow.test.ts와 같은 방식): 툴바의 보이는 직속 자식 하나 = 100px, "더 보기" = 40px */
function narrowKit(width: { value: number }): Kit {
  const k = kit();
  const b = bar(k);
  Object.defineProperty(b, 'clientWidth', { configurable: true, get: () => width.value });
  Object.defineProperty(b, 'scrollWidth', {
    configurable: true,
    get: () =>
      [...b.children]
        .filter(
          (c) =>
            !(c as HTMLElement).hidden &&
            !c.hasAttribute('data-erd-overflow') &&
            (c as HTMLElement).style.position !== 'fixed',
        )
        .reduce((sum, c) => sum + (c.getAttribute('aria-label') === LABELS.more ? 40 : 100), 0),
  });
  return k;
}
const relayout = async (k: Kit): Promise<void> => {
  window.dispatchEvent(new Event('resize'));
  await k.frame();
};

describe('AC-TED-019 (13) 넘침 메뉴 안 검색 상자의 Escape 두 단계', () => {
  it('첫 Escape는 검색 상자만 닫고 검색 단추로, 둘째 Escape는 넘침 메뉴를 닫고 "더 보기"로 간다', async () => {
    const k = narrowKit({ value: 450 });
    await relayout(k);
    const more = control(k, LABELS.more);
    const overflow = bar(k).querySelector('[data-erd-overflow]') as HTMLElement;
    more.click();
    const open = control(k, LABELS.searchOpen);
    expect(overflow.contains(open)).toBe(true);
    open.click();
    const input = control(k, LABELS.search);
    expect(document.activeElement).toBe(input);
    key(input, 'Escape');
    expect(input.closest('[data-erd-search]')?.hasAttribute('hidden')).toBe(true);
    expect(overflow.hidden).toBe(false);
    expect(document.activeElement).toBe(open);
    key(open, 'Escape');
    expect(overflow.hidden).toBe(true);
    expect(document.activeElement).toBe(more);
  });

  it('AC-SKB-006 넘침 메뉴 안 결과 목록의 Escape 세 단계', async () => {
    const k = narrowKit({ value: 450 });
    await relayout(k);
    const more = control(k, LABELS.more);
    const overflow = bar(k).querySelector('[data-erd-overflow]') as HTMLElement;
    more.click();
    const open = control(k, LABELS.searchOpen);
    expect(overflow.contains(open)).toBe(true);
    open.click();
    const input = control(k, LABELS.search) as HTMLInputElement;
    typeInto(input, 'mem');
    const searchBox = input.closest('[data-erd-search]') as HTMLElement;
    const results = searchBox.querySelector('[data-erd-results]') as HTMLElement;
    const first = results.querySelector('[data-id] > button') as HTMLButtonElement;
    key(input, 'ArrowDown');
    expect(document.activeElement).toBe(first);
    // 첫 Escape: 결과 목록만 닫고 검색칸으로
    key(first, 'Escape');
    expect(results.hidden).toBe(true);
    expect(searchBox.hidden).toBe(false);
    expect(overflow.hidden).toBe(false);
    expect(document.activeElement).toBe(input);
    // 둘째: 검색 상자를 닫고 "검색 열기"로
    key(input, 'Escape');
    expect(searchBox.hidden).toBe(true);
    expect(overflow.hidden).toBe(false);
    expect(document.activeElement).toBe(open);
    // 셋째: 넘침 메뉴를 닫고 "더 보기"로
    key(open, 'Escape');
    expect(overflow.hidden).toBe(true);
    expect(document.activeElement).toBe(more);
  });
});

describe('AC-TED-020 (5) 넓어질 때 초점이 든 묶음은 시험 삽입에서 빠진다 (design.md §8.3 N6-07)', () => {
  it('메뉴 안 복사에 초점을 둔 채 넓히면 되돌리기만 돌아오고, 캔버스로 초점을 옮긴 다음 프레임에 네 묶음이 모두 돌아온다', async () => {
    // 패널 단추 셋(300) + 더 보기(40). SPEC-CANVAS-001 M4에서 만들기 묶음이 빠져 450이면 되돌리기 묶음이 툴바에 남으므로 350으로 좁힌다
    const width = { value: 350 };
    const k = narrowKit(width);
    await relayout(k);
    const overflow = bar(k).querySelector('[data-erd-overflow]') as HTMLElement;
    const group = (label: string): HTMLElement => control(k, label);
    const four = [
      LABELS.groupHistory,
      LABELS.groupClipboard,
      LABELS.groupArrange,
      LABELS.groupFind,
    ];
    for (const label of four) expect(overflow.contains(group(label)), label).toBe(true);
    const more = control(k, LABELS.more);
    more.click();
    const copy = control(k, LABELS.copy);
    copy.focus();
    const clipboard = group(LABELS.groupClipboard);
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((list) => records.push(...list));
    observer.observe(bar(k), { childList: true, subtree: true });
    width.value = 5000;
    await relayout(k);
    records.push(...observer.takeRecords());
    observer.disconnect();
    expect(document.activeElement).toBe(copy);
    expect(overflow.hidden).toBe(false);
    const touched = records.some(
      (r) => [...r.addedNodes].includes(clipboard) || [...r.removedNodes].includes(clipboard),
    );
    expect(touched).toBe(false);
    expect(group(LABELS.groupHistory).parentElement).toBe(bar(k));
    expect([...overflow.children].map((c) => c.getAttribute('aria-label'))).toEqual([
      LABELS.groupClipboard,
      LABELS.groupArrange,
      LABELS.groupFind,
    ]);
    k.host.focus();
    await k.frame();
    for (const label of four) expect(group(label).parentElement, label).toBe(bar(k));
    expect(more.hidden).toBe(true);
  });
});

describe('실행 취소·다시 실행 단추와 단축키 표시(2026-12-22 사용자 요청)', () => {
  it('호스트 기록(옵션 history)에 되돌릴 것·다시 실행할 것이 없으면 꺼지고, 알리면 다시 맞춘다', async () => {
    let undo = false;
    let redo = false;
    const listeners = new Set<() => void>();
    const k = kit({
      ui: {
        history: {
          canUndo: () => undo,
          canRedo: () => redo,
          subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
    });
    const states = () =>
      [LABELS.undo, LABELS.redo].map((l) => (control(k, l) as HTMLButtonElement).disabled);
    expect(states()).toEqual([true, true]);
    undo = true;
    for (const l of listeners) l();
    await k.frame();
    expect(states()).toEqual([false, true]);
    // 초점이 있던 단추가 꺼지면 켜진 쪽으로 옮긴다
    control(k, LABELS.undo).focus();
    undo = false;
    redo = true;
    for (const l of listeners) l();
    await k.frame();
    expect(states()).toEqual([true, false]);
    expect(active()).toBe(LABELS.redo);
    k.destroy();
    expect(listeners.size).toBe(0);
  });

  it('옵션 shortcuts의 키를 툴팁·메뉴에 보이고 접근 이름과 글자는 그대로다', () => {
    const k = kit({ ui: { shortcuts: { undo: ['Mod+Z'], layoutAll: ['Shift+L'], redo: null } } });
    expect(control(k, LABELS.undo).title).toBe(`${LABELS.undo} (Ctrl+Z)`);
    expect(control(k, LABELS.undo).getAttribute('aria-keyshortcuts')).toBe('Control+Z');
    expect(control(k, LABELS.redo).title).toBe(LABELS.redo);
    const all = control(k, LABELS.layoutAll);
    expect(all.dataset.erdKey).toBe('Shift+L');
    expect(all.textContent).toBe(LABELS.layoutAll);
  });
});
