// SPEC-MDVIEW-001 M2 — 이미지 캐시 브라우저 확인. 실제 엔진(createErd, WebGL2 SwiftShader), 실제 2D 캔버스 PNG 인코딩·해독,
// 실제 스크롤과 IntersectionObserver로 AC-MDV-014 (나)(다시 시작 뒤 엔진 없이 저장 이미지)와 015 (나)(여유 영역 밖 표시 캔버스 비우기,
// 돌아온 뒤 무손실 다시 그리기)를 본다. 기능 표면표 항목을 맡지 않으므로 [F-xx]를 달지 않는다(plan.md B-3).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page } from '@playwright/test';
import type { StartOptions } from './support/page-api.js';
import './support/page-api.js';

interface PageLog {
  readonly errors: string[];
}

const test = base.extend<{ log: PageLog }>({
  log: async ({ page }, use) => {
    const log: PageLog = { errors: [] };
    page.on('pageerror', (error) => log.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      // 오류와, 이 패키지의 저장소 실패 경고(REQ-MDV-016). SwiftShader의 GL 성능 경고(ReadPixels)는 보지 않는다
      const text = message.text();
      if (message.type() === 'error' || text.startsWith('[erd-js]')) log.errors.push(text);
    });
    await use(log);
  },
});

const baseUrl = (): string => {
  const url = process.env.ERD_MD_E2E_BASE_URL;
  if (!url) throw new Error('ERD_MD_E2E_BASE_URL is not set (global setup did not run)');
  return url;
};

/** 클릭 방식 + 페이지 안 메모리 저장소 + 버전 문자열 t1(웹 글꼴 대기 끔, design.md §3.3 권장) */
const CACHED: StartOptions = { activation: 'click', noWebFonts: true, cache: { version: 't1' } };
const names20 = Array.from({ length: 20 }, (_, i) => `b${String(i + 1).padStart(2, '0')}`);

async function open(page: Page, options: StartOptions): Promise<string[]> {
  await page.goto(`${baseUrl()}pool.html`);
  await page.waitForFunction(() => 'erdMd' in window);
  return page.evaluate((o) => window.erdMd.start(o), options);
}

/** 모든 블록이 첫 이미지를 갖고(캡처 엔진 없음) 저장소에 20개가 쓰일 때까지 기다린다 */
async function waitFirstImages(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const md = window.erdMd;
      const states = md.states();
      return (
        md.engineCount() === 0 &&
        md.storeInfo().keys === 20 &&
        Object.entries(states).every(([n, s]) => s === 'detached' && md.stillKind(n) === 'snapshot')
      );
    },
    undefined,
    { timeout: 120_000, polling: 100 },
  );
}

/** 블록을 화면 가운데로 옮기고 표시 캔버스가 다시 그려질 때까지 기다린 뒤 첫 시작의 캡처 프레임과 비교한다 */
async function compareInView(page: Page, name: string) {
  await page.evaluate((n) => {
    (document.querySelector(`section[data-name="${n}"]`) as HTMLElement).scrollIntoView({
      block: 'center',
    });
  }, name);
  await page.waitForFunction((n) => (window.erdMd.stillPixelSize(n)?.width ?? 0) > 0, name, {
    timeout: 10_000,
  });
  return page.evaluate((n) => window.erdMd.compareSnapshot(n), name);
}

test.describe('AC-MDV-014 (나) 다시 시작하면 엔진 없이 저장된 이미지', () => {
  test('AC-MDV-014 (나) 첫 이미지를 모두 찍어 저장한 뒤 release하고 같은 저장소·버전으로 다시 시작하면 누르기 전 새 엔진이 0개, 모든 블록이 snapshot, 각 이미지가 첫 캡처 프레임과 차이 비율 0.001 이하', async ({
    page,
    log,
  }) => {
    expect(await open(page, CACHED)).toEqual(names20);
    await waitFirstImages(page);
    const first = await page.evaluate(() => ({
      records: window.erdMd.records().length,
      store: window.erdMd.storeInfo(),
    }));
    expect(first.records).toBe(20);
    expect(first.store).toEqual({ gets: 20, sets: 20, keys: 20, types: ['image/png'] });

    await page.evaluate(() => {
      window.erdMd.release();
      window.scrollTo(0, 0);
    });
    expect(await page.evaluate((o) => window.erdMd.start(o), CACHED)).toEqual(names20);
    await page.waitForFunction(
      () => {
        const md = window.erdMd;
        return (
          md.storeInfo().gets === 40 &&
          Object.keys(md.states()).every((n) => md.stillKind(n) === 'snapshot')
        );
      },
      undefined,
      { timeout: 60_000, polling: 100 },
    );
    const after = await page.evaluate(() => ({
      records: window.erdMd.records().length,
      engines: window.erdMd.engineCount(),
      states: [...new Set(Object.values(window.erdMd.states()))],
      store: window.erdMd.storeInfo(),
    }));
    // 다시 시작한 뒤 새 엔진 기록 0개, 저장소 쓰기 없음
    expect(after).toEqual({
      records: 20,
      engines: 0,
      states: ['pending'],
      store: { gets: 40, sets: 20, keys: 20, types: ['image/png'] },
    });
    const ratios: Record<string, number | null> = {};
    for (const name of names20) ratios[name] = (await compareInView(page, name))?.ratio ?? null;
    for (const name of names20) expect(ratios[name], name).not.toBeNull();
    for (const name of names20) expect(ratios[name] as number, name).toBeLessThanOrEqual(0.001);
    // 그동안에도 엔진을 만들지 않았다
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(20);
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-015 (나) 여유 영역 밖 표시 캔버스 비우기와 무손실 다시 그리기', () => {
  test('AC-MDV-015 (나) 맨 아래에서 B1~B3 표시 캔버스 픽셀 크기가 0, 맨 위로 돌아오면 다시 그려지고 첫 캡처 프레임과 차이 비율 0.001 이하, 패키지 소스에 createObjectURL 없음', async ({
    page,
    log,
  }) => {
    await open(page, CACHED);
    await waitFirstImages(page);
    const top = ['b01', 'b02', 'b03'];
    const beforeSizes = await page.evaluate(
      (ns) => ns.map((n) => window.erdMd.stillPixelSize(n)),
      top,
    );
    for (const size of beforeSizes) expect(size?.width ?? 0).toBeGreaterThan(0);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(
      (ns) => ns.every((n) => window.erdMd.stillPixelSize(n)?.width === 0),
      top,
      { timeout: 10_000 },
    );
    const bottom = await page.evaluate((ns) => ns.map((n) => window.erdMd.stillPixelSize(n)), top);
    expect(bottom).toEqual(top.map(() => ({ width: 0, height: 0 })));
    // 자리 높이는 그대로라 문서 높이가 변하지 않는다
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(
      (ns) => ns.every((n) => (window.erdMd.stillPixelSize(n)?.width ?? 0) > 0),
      top,
      { timeout: 10_000 },
    );
    for (const name of top) {
      const result = await page.evaluate((n) => window.erdMd.compareSnapshot(n), name);
      expect(result, name).not.toBeNull();
      expect(result?.ratio as number, name).toBeLessThanOrEqual(0.001);
    }
    // 그동안 엔진을 다시 만들지 않았다
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(20);
    expect(log.errors).toEqual([]);

    // grep -rn "createObjectURL" packages/markdown/src → 0줄
    const src = fileURLToPath(new URL('../src/', import.meta.url));
    const hits = readdirSync(src)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        readFileSync(`${src}${f}`, 'utf8')
          .split('\n')
          .filter((line) => line.includes('createObjectURL'))
          .map((line) => `${f}: ${line}`),
      );
    expect(hits).toEqual([]);
  });
});

test.describe('sync-audit F2 그만둔 캡처는 저장하지 않는다 (REQ-MDV-005·006·015)', () => {
  /**
   * 첫 캡처 엔진이 붙는 순간(DOM 변화 알림, 안정 판정 프레임보다 앞)에 블록을 활성화하고 800 ms 뒤 저장소 쓰기 수를 본다.
   * other: 상한 1에서 다른 블록 활성화(캡처를 그만두고 대기열로), same: 캡처 중인 블록 활성화
   */
  const abortAtAttach = (page: Page, variant: 'other' | 'same') =>
    page.evaluate(async (v) => {
      const md = window.erdMd;
      const names = md.start({
        activation: 'click',
        noWebFonts: true,
        cache: { version: `f2-${v}` },
        maxEngines: 1,
      });
      const result = await new Promise<{ captured: string; target: string; ok: boolean }>(
        (resolve) => {
          const watch = new MutationObserver(() => {
            const live = md.records().find((r) => r.releasedAt === null);
            if (!live) return;
            watch.disconnect();
            const target = v === 'same' ? live.block : (names.find((n) => n !== live.block) ?? '');
            resolve({ captured: live.block, target, ok: md.activate(target, false) });
          });
          watch.observe(document.body, { childList: true, subtree: true });
        },
      );
      const setsAtAbort = md.storeInfo().sets;
      await new Promise((r) => setTimeout(r, 800));
      return {
        ...result,
        setsAtAbort,
        setsAfter: md.storeInfo().sets,
        capturedKind: md.stillKind(result.captured),
      };
    }, variant);

  test('sync-audit F2 상한 1에서 캡처 중 다른 블록을 활성화하면 그 캡처는 저장하지 않고 원문을 보이며, 비활성화 뒤 다시 찍어 저장한다', async ({
    page,
    log,
  }) => {
    await page.goto(`${baseUrl()}pool.html`);
    await page.waitForFunction(() => 'erdMd' in window);
    const r = await abortAtAttach(page, 'other');
    console.log(`[F2 other] ${JSON.stringify(r)}`);
    expect(r.ok).toBe(true);
    expect(r.setsAtAbort).toBe(0);
    expect(r.setsAfter).toBe(0);
    expect(r.capturedKind).toBe('source');
    // 자리 밖 누름으로 비활성화하면 대기열로 돌아간 블록을 다시 찍어 저장한다
    await page.evaluate(() =>
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
    );
    await page.waitForFunction(
      (n) => window.erdMd.stillKind(n) === 'snapshot' && window.erdMd.storeInfo().sets > 0,
      r.captured,
      { timeout: 60_000, polling: 100 },
    );
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBeNull();
    expect(log.errors).toEqual([]);
  });

  test('sync-audit F2 캡처 중인 같은 블록을 활성화하면 그 캡처는 저장하지 않는다', async ({
    page,
    log,
  }) => {
    await page.goto(`${baseUrl()}pool.html`);
    await page.waitForFunction(() => 'erdMd' in window);
    const r = await abortAtAttach(page, 'same');
    console.log(`[F2 same] ${JSON.stringify(r)}`);
    expect(r.ok).toBe(true);
    expect(r.target).toBe(r.captured);
    expect(r.setsAtAbort).toBe(0);
    expect(r.setsAfter).toBe(0);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe(r.captured);
    expect(log.errors).toEqual([]);
  });
});
