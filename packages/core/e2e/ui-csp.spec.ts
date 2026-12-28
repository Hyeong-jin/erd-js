// SPEC-UI-002 M4 — 엄격한 CSP 페이지 (AC-UIH-019; REQ-UIH-017·018, design.md §7.3).
// csp.html(support/site.ts)은 meta CSP `style-src 'nonce-…'`('unsafe-inline' 없음)이고 진입점 csp.js(support/csp-entry.ts)만 연다.
// 기존 하네스 번들을 쓰지 않는다: 하네스가 쓰는 style 속성이 위반을 내면 core의 것과 가를 수 없다.
// 순서(스파이크 S1과 같음, progress.md §E.2 M1): 모든 내장 부품으로 에디터 만들기 → 툴바 검색 "mem" → 가져오기·내보내기 메뉴 열기 →
// Escape로 닫기 → 테이블 member 이름 누르기(속성 패널) → release(). 그동안 securitypolicyviolation 사건을 모은다.
// 공유 스타일 요소는 해제 뒤에도 문서에 남으므로(design.md §7.1) 경우마다 새 페이지(새 브라우저 맥락)에서 시작한다.
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { CspViolation } from './support/csp-entry.js';

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

interface CspRun {
  readonly violations: CspViolation[];
  readonly toolbarDisplay: string;
  readonly menuListStyle: string | null;
  readonly inspectorShowsMember: boolean;
  /** 손잡이 막대 끌기 뒤 카드 좌표가 바뀌었는지 */
  readonly cardMoved: boolean;
  readonly pageErrors: string[];
}

/** 새 맥락에서 csp.html을 열고 순서를 돌린다. withNonce면 erdUi에 페이지 nonce를 styleNonce로 준다 */
async function run(browser: Browser, withNonce: boolean): Promise<CspRun> {
  const url = process.env.ERD_E2E_BASE_URL;
  if (!url) throw new Error('ERD_E2E_BASE_URL is not set (global setup did not run)');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${url}csp.html`);
    await page.waitForFunction(() => 'erdCsp' in window);
    await page.evaluate((nonce) => {
      const c = window.erdCsp;
      c.mount(nonce ? { styleNonce: c.nonce() } : {});
    }, withNonce);
    await frames(page);
    // 검색 입력칸이 넘침 안에 있을 수 있어 DOM으로 값을 넣고 input 사건을 낸다
    await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('[data-erd-search] input');
      if (!input) throw new Error('no toolbar search input');
      input.focus();
      input.value = 'mem';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await frames(page);
    // 파일 단추(SPEC-UI-003 W3, 접근 이름 "파일"). 넘침 메뉴로 가지 않지만 DOM click으로 연다
    await page.evaluate(() => {
      const opener = document.querySelector<HTMLButtonElement>(
        '[data-erd-part="toolbar"] button[aria-label="파일"]',
      );
      if (!opener) throw new Error('no import/export menu button');
      opener.click();
    });
    await frames(page);
    const menuListStyle = await page.evaluate(() => {
      const ul = document.querySelector('[data-erd-part="importExportMenu"] ul');
      return ul ? getComputedStyle(ul).listStyleType : null;
    });
    await page.keyboard.press('Escape');
    await frames(page);
    const p = await page.evaluate(() => window.erdCsp.namePoint('member'));
    if (!p) throw new Error('no name rect for member');
    await page.mouse.click(p.x, p.y);
    await frames(page, 5);
    const inspectorShowsMember = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLInputElement>('[data-erd-part="inspector"] input')].some(
        (i) => i.value === 'member',
      ),
    );
    const toolbarDisplay = await page.evaluate(() => {
      const bar = document.querySelector('[data-erd-part="toolbar"]');
      return bar ? getComputedStyle(bar).display : '';
    });
    // SPEC-VIEW-001 M4(AC-VIEW-006 (나)): 보기 카드 손잡이 막대를 한 번 끌어 CSSOM left·top을 쓴다
    const cardBox = () =>
      page.evaluate(() => {
        const r = document.querySelector('[data-erd-view-card]')?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y } : null;
      });
    const before = await cardBox();
    if (!before) throw new Error('no view card');
    await page.mouse.move(before.x + 100, before.y + 8);
    await page.mouse.down();
    await page.mouse.move(before.x - 200, before.y - 200, { steps: 5 });
    await page.mouse.move(before.x - 400, before.y - 300, { steps: 5 });
    await page.mouse.up();
    await frames(page);
    const after = await cardBox();
    const cardMoved = after !== null && (after.x !== before.x || after.y !== before.y);
    await page.evaluate(() => window.erdCsp.release());
    await frames(page);
    const violations = await page.evaluate(() => window.erdCsp.violations());
    return {
      violations,
      toolbarDisplay,
      menuListStyle,
      inspectorShowsMember,
      cardMoved,
      pageErrors,
    };
  } finally {
    await context.close();
  }
}

test.describe('AC-UIH-019 엄격한 CSP 페이지', () => {
  test('AC-UIH-019 (1) styleNonce에 페이지 nonce를 주면 만들기·조작·해제 동안 CSP 위반이 0건이고 스타일이 적용된다', async ({
    browser,
  }) => {
    const r = await run(browser, true);
    expect(r.pageErrors, 'page errors').toEqual([]);
    expect(r.violations).toEqual([]);
    // 스타일 적용 증거: 공유 스타일 요소의 규칙(툴바 inline-flex)과 메뉴 목록(CSSOM list-style:none)
    expect(r.toolbarDisplay).toBe('inline-flex');
    expect(r.menuListStyle).toBe('none');
    // 순서가 실제로 돌았는지: 테이블을 눌러 속성 패널이 member를 보인다
    expect(r.inspectorShowsMember).toBe(true);
    // 끈 카드가 옮겨졌고(CSSOM 위치) 그래도 위반 0건(위 단정)
    expect(r.cardMoved).toBe(true);
  });

  test('AC-UIH-019 (2) 대조: styleNonce 없이 같은 순서면 style-src-elem 위반이 1건 이상이다', async ({
    browser,
  }) => {
    const r = await run(browser, false);
    expect(r.pageErrors, 'page errors').toEqual([]);
    const elem = r.violations.filter((v) => v.violatedDirective === 'style-src-elem');
    expect(elem.length).toBeGreaterThanOrEqual(1);
  });
});
