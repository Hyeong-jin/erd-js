// Next.js App Router 예제 브라우저 시험 (SPEC-UI-001 M6, AC-UI-019, AC-UI-013의 Next.js 예제 Given, plan.md B-1).
// next build 결과를 next start로 띄우고(playwright.config.ts), 두 경로를 연다.
//   /       서버 컴포넌트가 erd → JSON(@erd-js/core/model), 클라이언트 컴포넌트가 ErdEditor + 내장 UI
//   /direct 서버 컴포넌트가 ErdEditor를 직접 그림 — @erd-js/react 결과물의 "use client"를 Next.js가 경계로 알아봐야 동작한다
// 판정: 서버 HTML은 지정 크기의 빈 자리표시 하나(캔버스 없음), 브라우저에서 캔버스가 하나 생기고 무언가 그려지며(색 여러 개),
// WebGL 컨텍스트 1개, 콘솔 오류·페이지 오류·하이드레이션 경고 없음, 서버 로그에 window·document 관련 오류 없음.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../../packages/core/e2e/support/png.js';

const SERVER_LOG = new URL('../.next/e2e-server.log', import.meta.url);
const PLACEHOLDER = '<div style="width:960px;height:560px"></div>';

/** 페이지 안 WebGL 컨텍스트 생성 수와 콘솔 오류·경고를 모은다 */
async function watch(page: Page): Promise<{ problems: string[] }> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error') problems.push(`console.error: ${text}`);
    else if (/hydrat|did not match|Too many active WebGL contexts/i.test(text)) {
      problems.push(`console.${m.type()}: ${text}`);
    }
  });
  await page.addInitScript(() => {
    const w = window as unknown as { webglContexts: number };
    w.webglContexts = 0;
    const seen = new WeakSet<HTMLCanvasElement>();
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      const ctx = (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      if (ctx && (type === 'webgl2' || type === 'webgl') && !seen.has(this)) {
        seen.add(this);
        w.webglContexts++;
      }
      return ctx;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  return { problems };
}

/** 캔버스 영역 스크린숏의 서로 다른 색 수와 가장 흔한 색이 아닌 픽셀 비율 */
async function painted(page: Page, selector: string): Promise<{ colors: number; ink: number }> {
  const canvas = page.locator(`${selector} canvas`);
  const image = decodePng(await canvas.screenshot());
  const counts = new Map<number, number>();
  for (let i = 0; i < image.data.length; i += 4) {
    const key =
      ((image.data[i] as number) << 16) |
      ((image.data[i + 1] as number) << 8) |
      (image.data[i + 2] as number);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const total = image.width * image.height;
  const top = Math.max(...counts.values());
  return { colors: counts.size, ink: (total - top) / total };
}

for (const route of [
  { path: '/', selector: '[data-example="client-editor"]', ui: true },
  { path: '/direct', selector: '[data-example="direct-editor"]', ui: false },
]) {
  test(`AC-UI-019 ${route.path}: 서버 HTML은 빈 자리표시, 브라우저에서 에디터가 그려지고 오류·경고가 없다`, async ({
    page,
    request,
  }) => {
    // 서버 HTML: 지정 크기의 빈 div 하나, 캔버스 없음
    const response = await request.get(route.path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`${route.selector.slice(1, -1)}>${PLACEHOLDER}</div>`);
    expect(html).not.toContain('<canvas');

    const { problems } = await watch(page);
    await page.goto(route.path);
    const canvas = page.locator(`${route.selector} canvas`);
    await expect(canvas).toHaveCount(1);
    // 다이어그램(테이블 머리·글자·관계선)이 그려질 때까지 기다린다: 색이 여러 개이고 바탕 아닌 픽셀이 1% 넘게
    await expect
      .poll(
        async () => {
          const p = await painted(page, route.selector);
          return p.colors >= 16 && p.ink > 0.01;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
    const p = await painted(page, route.selector);
    console.log(`[AC-UI-019 ${route.path}] canvas colors=${p.colors} ink=${p.ink.toFixed(4)}`);
    expect(
      await page.evaluate(() => (window as unknown as { webglContexts: number }).webglContexts),
    ).toBe(1);
    await expect(page.locator(`${route.selector} [data-erd-part="toolbar"]`)).toHaveCount(
      route.ui ? 1 : 0,
    );
    expect(problems).toEqual([]);

    const log = readFileSync(SERVER_LOG, 'utf8');
    console.log(`[AC-UI-019 ${route.path}] server log:\n${log.trim()}`);
    expect(log).not.toMatch(/window is not defined|document is not defined|ReferenceError/);
    expect(log).not.toMatch(/\b(window|document)\b.*\b(error|undefined)\b/i);
  });
}
