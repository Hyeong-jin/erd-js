// @vitest-environment happy-dom
// SPEC-UI-001 M4 툴바 넘침 메뉴 (design.md §4.1 "가로 공간이 모자라면 뒤쪽 버튼부터 넘침 메뉴로", M3 가정 11의 후속).
// happy-dom은 배치를 계산하지 않으므로 툴바의 내용 폭(scrollWidth)과 보이는 폭(clientWidth)을 흉내 낸다:
// 툴바의 보이는 직속 묶음 하나 = 100px, "더 보기" 버튼 = 40px.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import { key, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

function narrowKit(width: { value: number }): Kit {
  const k = mountKit();
  kits.push(k);
  const bar = k.part('toolbar');
  Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => width.value });
  Object.defineProperty(bar, 'scrollWidth', {
    configurable: true,
    get: () =>
      [...bar.children]
        .filter((c) => !(c as HTMLElement).hidden && !c.hasAttribute('data-erd-overflow'))
        .reduce((sum, c) => sum + (c.getAttribute('aria-label') === LABELS.more ? 40 : 100), 0),
  });
  return k;
}
const relayout = async (k: Kit): Promise<void> => {
  window.dispatchEvent(new Event('resize'));
  await k.frame();
};
const more = (k: Kit): HTMLButtonElement =>
  k.part('toolbar').querySelector(`[aria-label="${LABELS.more}"]`) as HTMLButtonElement;
const popup = (k: Kit): HTMLElement =>
  k.part('toolbar').querySelector('[data-erd-overflow]') as HTMLElement;
const inBar = (k: Kit): number =>
  [...k.part('toolbar').children].filter(
    (c) => !(c as HTMLElement).hidden && !c.hasAttribute('data-erd-overflow'),
  ).length;

describe('툴바 넘침 메뉴 (design.md §4.1)', () => {
  it('넉넉하면 "더 보기"를 숨기고 모든 묶음이 툴바에 있다', async () => {
    const k = narrowKit({ value: 5000 });
    await relayout(k);
    expect(more(k).hidden).toBe(true);
    expect(popup(k).children).toHaveLength(0);
    // 직속 자식 8개: 묶음 넷(되돌리기·편집·배치·찾기), 구분선 하나, 늘 남는 셋(파일·보기·대상 DB)
    expect(inBar(k)).toBe(8);
  });

  it('좁으면 뒤쪽 묶음부터 넘침 메뉴로 옮기고(순서 유지) "더 보기"가 aria-haspopup·aria-expanded=false로 나타난다', async () => {
    const width = { value: 5000 };
    const k = narrowKit(width);
    await relayout(k);
    width.value = 350; // 패널 단추 셋(300) + 더 보기(40)
    await relayout(k);
    expect(more(k).hidden).toBe(false);
    expect(more(k).getAttribute('aria-haspopup')).toBe('true');
    expect(more(k).getAttribute('aria-expanded')).toBe('false');
    expect(inBar(k)).toBe(4); // 더 보기 + 패널 단추 셋
    expect(popup(k).hidden).toBe(true);
    const moved = popup(k).querySelectorAll('[aria-label]');
    expect(moved[0]?.getAttribute('aria-label')).toBe(LABELS.groupHistory);
    expect(popup(k).lastElementChild?.getAttribute('aria-label')).toBe(LABELS.groupFind);
    // 닫힌 넘침 메뉴의 컨트롤은 roving 순서에 없다(Tab·방향키로 닿지 않음). 검색 상자 안 단추는 상자가 숨어 닿지 않는다
    for (const c of popup(k).querySelectorAll('button')) {
      const box = c.closest<HTMLElement>('[data-erd-search]');
      if (box) expect(box.hidden).toBe(true);
      else expect(c.tabIndex).toBe(-1);
    }
  });

  it('"더 보기"를 누르면 열려 첫 항목에 초점이 가고, 방향키는 넘침 메뉴 안까지 이어지며, Escape는 닫고 "더 보기"로 돌아온다', async () => {
    const width = { value: 350 };
    const k = narrowKit(width);
    await relayout(k);
    more(k).focus();
    more(k).click();
    expect(popup(k).hidden).toBe(false);
    expect(more(k).getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(LABELS.undo);
    key(document.activeElement as HTMLElement, 'ArrowRight');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(LABELS.redo);
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(more(k));
    key(more(k), 'ArrowRight');
    const event = key(document.activeElement as HTMLElement, 'Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(popup(k).hidden).toBe(true);
    expect(document.activeElement).toBe(more(k));
    expect(more(k).getAttribute('aria-expanded')).toBe('false');
  });

  it('넘침 메뉴 안의 동작은 툴바와 같은 공개 API를 부르고, 초점이 넘침 메뉴와 "더 보기" 밖으로 나가면 닫힌다', async () => {
    const k = narrowKit({ value: 350 });
    await relayout(k);
    more(k).click();
    const undo = popup(k).querySelector(`[aria-label="${LABELS.undo}"]`) as HTMLButtonElement;
    undo.focus();
    undo.click();
    expect(k.calls.filter((c) => c.name === 'undo')).toEqual([{ name: 'undo', args: [] }]);
    expect(popup(k).hidden).toBe(false);
    k.host.focus();
    expect(popup(k).hidden).toBe(true);
  });

  it('다시 넓어지면 묶음이 툴바로 돌아오고 "더 보기"가 사라진다. 지금 roving 버튼이 숨으면 첫 컨트롤이 그 자리를 잇는다', async () => {
    const width = { value: 5000 };
    const k = narrowKit(width);
    await relayout(k);
    const menuButton = k
      .part('toolbar')
      .querySelector(`[aria-label="${LABELS.searchOpen}"]`) as HTMLButtonElement;
    menuButton.focus();
    expect(menuButton.tabIndex).toBe(0);
    width.value = 350;
    await relayout(k);
    expect(menuButton.tabIndex).toBe(-1);
    const current = k.part('toolbar').querySelectorAll('[tabindex="0"]');
    expect(current).toHaveLength(1);
    // 묶음이 모두 넘치면 툴바 위 첫 roving 컨트롤은 "파일" 단추다
    expect(current[0]?.getAttribute('aria-label')).toBe(LABELS.filePanel);
    width.value = 5000;
    await relayout(k);
    expect(more(k).hidden).toBe(true);
    expect(inBar(k)).toBe(8);
    expect(k.part('toolbar').lastElementChild?.hasAttribute('data-erd-overflow')).toBe(true);
  });
});
