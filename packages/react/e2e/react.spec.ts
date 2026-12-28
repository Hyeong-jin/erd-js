// SPEC-UI-001 M5 — ErdEditor 브라우저 확인(AC-UI-013, REQ-UI-013). React 18과 React 19 페이지에서 같은 시험을 돈다.
// 페이지(support/site.ts)는 버전마다 서버 렌더 HTML을 #app에 담고, 브라우저에서 StrictMode로 하이드레이션한다.
// 엔진은 실제 WebGL2(SwiftShader)이고 내장 UI는 erdUi로 붙는다. Next.js App Router 예제 빌드는 M6 몫이다.
import { test as base, expect, type Page } from '@playwright/test';
import './support/page-api.js';

interface PageLog {
  readonly errors: string[];
  readonly warnings: string[];
}

const test = base.extend<{ log: PageLog }>({
  log: async ({ page }, use) => {
    const log: PageLog = { errors: [], warnings: [] };
    page.on('pageerror', (error) => log.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') log.errors.push(message.text());
      if (message.type() === 'warning') log.warnings.push(message.text());
    });
    await use(log);
  },
});

const baseUrl = (): string => {
  const url = process.env.ERD_REACT_E2E_BASE_URL;
  if (!url) throw new Error('ERD_REACT_E2E_BASE_URL is not set (global setup did not run)');
  return url;
};

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

const EMPTY_PLACEHOLDER = '<div style="width:960px;height:600px"></div>';
const UI_PARTS = [
  'toolbar',
  'importExportMenu',
  'inspector',
  'zoomButtons',
  'minimap',
  'tooltip',
  'inlineEditor',
  'contextMenu',
];

/** 엔진·컨텍스트·UI 부품이 하나씩 붙을 때까지 기다린다 */
async function waitMounted(page: Page): Promise<void> {
  await page.waitForFunction(() => window.erdReact?.stats().canvases === 1);
  await frames(page);
}

/** 하이드레이션 불일치와 WebGL 컨텍스트 과다 경고(브라우저 문구) */
const relevantWarnings = (log: PageLog) =>
  log.warnings.filter((w) => /hydrat|did not match|Too many active WebGL contexts/i.test(w));

for (const major of ['18', '19'] as const) {
  test.describe(`React ${major}`, () => {
    test(`AC-UI-013 [React ${major}] 서버 HTML은 지정한 크기의 빈 자리표시 하나, 하이드레이션 경고 없이 엔진·컨텍스트·UI가 하나씩 붙고 UI가 동작한다`, async ({
      page,
      request,
      log,
    }) => {
      const url = `${baseUrl()}react${major}.html`;
      // 서버 HTML(브라우저가 실행하기 전 응답 본문): #app 안에는 빈 자리표시 div 하나뿐
      const body = await (await request.get(url)).text();
      const app = /<div id="app">(.*?)<\/div><script/s.exec(body)?.[1];
      expect(app).toBe(EMPTY_PLACEHOLDER);

      await page.goto(url);
      await waitMounted(page);
      expect(await page.evaluate(() => window.erdReact.version)).toMatch(
        new RegExp(`^${major}\\.`),
      );
      expect(await page.evaluate(() => window.erdReact.serverHtml)).toBe(EMPTY_PLACEHOLDER);

      const stats = await page.evaluate(() => window.erdReact.stats());
      expect(stats.canvases).toBe(1);
      expect(stats.liveContexts).toBe(1);
      expect(stats.hasEditor).toBe(true);
      // StrictMode의 두 번 마운트: 첫 엔진은 해제되어 컨텍스트를 잃었다(만든 수 2, 살아 있는 수 1)
      expect(stats.contexts).toBe(2);
      for (const part of UI_PARTS) expect(stats.parts[part], part).toBe(1);

      // 내장 UI가 사용자 입력으로 동작한다: 확대 버튼을 누르면 배율이 커진다
      const before = await page.evaluate(() => window.erdReact.zoom());
      await page.getByRole('button', { name: '확대', exact: true }).click();
      await frames(page);
      const after = await page.evaluate(() => window.erdReact.zoom());
      expect(before).not.toBeNull();
      expect(after).toBeGreaterThan(before ?? Infinity);

      expect(await page.evaluate(() => window.erdReact.recoverableErrors())).toEqual([]);
      expect(log.errors).toEqual([]);
      expect(relevantWarnings(log)).toEqual([]);
    });

    test(`AC-UI-013 [React ${major}] schema 속성을 컬럼 하나만 다른 값으로 바꾸면 변경 원인은 replace, 실행 취소 기록은 비고, 엔진이 새 값을 그린다`, async ({
      page,
      log,
    }) => {
      await page.goto(`${baseUrl()}react${major}.html`);
      await waitMounted(page);
      expect(await page.evaluate(() => window.erdReact.memberNameType())).toBe('VARCHAR');
      await page.evaluate(() => window.erdReact.clearCauses());

      await page.evaluate(() => window.erdReact.setSchema('b'));
      await page.waitForFunction(() => window.erdReact.causes().length > 0);
      await frames(page);
      expect(await page.evaluate(() => window.erdReact.causes())).toEqual(['replace']);
      expect(await page.evaluate(() => window.erdReact.memberNameType())).toBe('TEXT');
      expect(await page.evaluate(() => window.erdReact.serializedMemberNameType())).toBe('TEXT');
      expect(await page.evaluate(() => window.erdReact.undo())).toBe(false);
      // 교체는 엔진을 다시 만들지 않는다
      const stats = await page.evaluate(() => window.erdReact.stats());
      expect(stats.canvases).toBe(1);
      expect(stats.liveContexts).toBe(1);
      expect(log.errors).toEqual([]);
      expect(relevantWarnings(log)).toEqual([]);
    });

    test(`AC-UI-013 [React ${major}] StrictMode에서 마운트·언마운트를 되풀이해도 살아 있는 엔진·WebGL 컨텍스트·UI 부품은 하나다`, async ({
      page,
      log,
    }) => {
      await page.goto(`${baseUrl()}react${major}.html`);
      await waitMounted(page);
      for (let k = 0; k < 5; k++) {
        await page.evaluate(() => window.erdReact.unmount());
        await frames(page, 1);
        const gone = await page.evaluate(() => window.erdReact.stats());
        expect(gone.canvases, `unmount ${k}`).toBe(0);
        expect(gone.liveContexts, `unmount ${k}`).toBe(0);
        expect(Object.keys(gone.parts), `unmount ${k}`).toEqual([]);

        await page.evaluate(() => window.erdReact.mount());
        await waitMounted(page);
        const stats = await page.evaluate(() => window.erdReact.stats());
        expect(stats.canvases, `mount ${k}`).toBe(1);
        expect(stats.liveContexts, `mount ${k}`).toBe(1);
        for (const part of UI_PARTS) expect(stats.parts[part], `mount ${k} ${part}`).toBe(1);
      }
      // 첫 하이드레이션 2개 + 마운트 5번 × StrictMode 2개
      expect((await page.evaluate(() => window.erdReact.stats())).contexts).toBe(12);
      expect(log.errors).toEqual([]);
      expect(relevantWarnings(log)).toEqual([]);
    });
  });
}
