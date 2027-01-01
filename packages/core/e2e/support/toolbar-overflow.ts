// 툴바 넘침 메뉴(design.md §4.1, M4) 아래의 컨트롤을 시험에서 다루는 도구.
// 툴바 자리가 좁으면 툴바 뒤쪽 묶음이 넘침 메뉴로 들어간다. 사용자가 하듯 "더 보기"를 눌러 연 뒤 조작한다.
// SPEC-UI-003 C2(design.md §8.1·§8.2): 보기·다이어그램 패널, 자동 배치 메뉴, 검색 상자 안의 컨트롤은 그 팝업을 여는 단추를 먼저 누른다.
import type { Locator } from '@playwright/test';
import { LABELS } from '../../src/ui/labels.js';

/** 툴바 안 팝업(패널·자동 배치 메뉴·검색 상자) */
const POPUPS = '[data-erd-toolbar-panel],[data-erd-tool-menu],[data-erd-search]';

/**
 * 사용자 동작(누르기·입력·고르기) 전에 대상이 닫힌 넘침 메뉴 안이면 "더 보기"를 눌러 열고, 닫힌 툴바 팝업 안이면 그 팝업을 여는 단추를
 * 누른다(그 단추가 넘침 메뉴 안이면 "더 보기" 먼저)
 */
export async function reveal(target: Locator): Promise<void> {
  if ((await target.count()) === 0 || (await target.isVisible())) return;
  // 같은 에디터의 툴바(대응표 시험은 에디터 둘)
  const toolbar = target.locator('xpath=ancestor::*[@data-erd-part="toolbar"]');
  const popupId = await target.evaluate((e, selector) => e.closest(selector)?.id ?? null, POPUPS);
  const opener = popupId ? toolbar.locator(`[aria-controls="${popupId}"]`) : null;
  const more = toolbar.locator(`button[aria-label="${LABELS.more}"]`);
  const node = opener ?? target;
  const inOverflow = await node.evaluate((e) => e.closest('[data-erd-overflow]') !== null);
  if (
    inOverflow &&
    (await more.isVisible()) &&
    (await more.getAttribute('aria-expanded')) !== 'true'
  )
    await more.click();
  if (opener && (await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
}

const ACTIONS = new Set(['click', 'dblclick', 'fill', 'press', 'selectOption', 'check', 'uncheck']);

/**
 * 같은 Locator인데 사용자 동작 메서드만 먼저 reveal한다. 읽기(getAttribute·evaluate)와 expect 단언은 그대로 Locator로 간다
 */
export function revealing(all: Locator): Locator {
  // 실행 취소·다시 실행은 단추와 편집 메뉴 줄 두 곳에 있다: 앞의 단추를 쓴다
  const target = all.first();
  return new Proxy(target, {
    get(t, name, receiver) {
      const value: unknown = Reflect.get(t, name, receiver);
      if (typeof value !== 'function') return value;
      if (typeof name === 'string' && ACTIONS.has(name)) {
        return async (...args: unknown[]) => {
          await reveal(t);
          return (value as (...a: unknown[]) => unknown).apply(t, args);
        };
      }
      return (value as (...a: unknown[]) => unknown).bind(t);
    },
  });
}

/** 가져오기 칸을 열고 형식을 고른다(파일 메뉴가 열려 있어야 한다) */
export async function openImport(menu: Locator, format: string): Promise<void> {
  await menu.locator('[data-action="import"]').click();
  await menu.locator('[data-erd-import] select').selectOption(format);
}
