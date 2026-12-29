// SPEC-MDVIEW-001 M1 — 클릭 활성화 브라우저 확인. 실제 엔진(createErd, WebGL2 SwiftShader), 실제 내장 UI(erdUi), 실제 스크롤·키·포인터로
// AC-MDV-003(엔진 수·이미지·해제), 004(활성화), 007(비활성화 단계), 008(휠·터치 스크롤), 009(실패 경로), 011(크게 보기),
// 012(키보드·보조 기술), 013 (가)(줄 안·크게 보기 구성)을 본다. 기능 표면표 항목을 맡지 않으므로 [F-xx]를 달지 않는다(plan.md B-3).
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
      if (message.type() === 'error') log.errors.push(message.text());
    });
    await use(log);
  },
});

const baseUrl = (): string => {
  const url = process.env.ERD_MD_E2E_BASE_URL;
  if (!url) throw new Error('ERD_MD_E2E_BASE_URL is not set (global setup did not run)');
  return url;
};

/** 클릭 방식 기본 시작 옵션: 웹 글꼴 대기 끔(design.md §3.3 권장) */
const CLICK: StartOptions = { activation: 'click', noWebFonts: true };
/** 실제 내장 UI 활성 옵션(design.md §5.2 결정안) */
const UI: StartOptions = {
  ...CLICK,
  active: { ui: true, readOnly: true, hideInline: ['inspector', 'minimap'] },
};

async function open(page: Page, file: string, options: StartOptions): Promise<string[]> {
  await page.goto(`${baseUrl()}${file}`);
  await page.waitForFunction(() => 'erdMd' in window);
  return page.evaluate((o) => window.erdMd.start(o), options);
}

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

/** 모든 블록이 첫 이미지를 갖거나 미지원이 될 때까지 기다린다(캡처 엔진 없음) */
async function waitImages(page: Page, timeoutMs = 90_000): Promise<Record<string, string | null>> {
  await page.waitForFunction(
    () => {
      const md = window.erdMd;
      const states = md.states();
      return (
        md.engineCount() === 0 &&
        Object.entries(states).every(
          ([n, s]) => s === 'unsupported' || (s === 'detached' && md.stillKind(n) === 'snapshot'),
        )
      );
    },
    undefined,
    { timeout: timeoutMs, polling: 100 },
  );
  return page.evaluate(() => window.erdMd.states());
}

const names20 = Array.from({ length: 20 }, (_, i) => `b${String(i + 1).padStart(2, '0')}`);

async function clickImage(page: Page, name: string): Promise<void> {
  await page.evaluate((n) => {
    const section = document.querySelector(`section[data-name="${n}"]`) as HTMLElement;
    section.scrollIntoView({ block: 'center' });
  }, name);
  await frames(page);
  const p = await page.evaluate((n) => window.erdMd.imagePoint(n), name);
  await page.mouse.click(p.x, p.y);
}

test.describe('AC-MDV-003 클릭 방식의 엔진 수, 이미지, 해제', () => {
  test('AC-MDV-003 블록 20개를 위에서 아래까지 스크롤하는 동안 엔진·살아 있는 컨텍스트가 2 이하, 이미지 전은 원문·뒤는 이미지(가려진 순간 없음), 누른 블록만 엔진, release 뒤 원문', async ({
    page,
    log,
  }) => {
    const names = await open(page, 'pool.html', CLICK);
    expect(names).toEqual(names20);
    const first = await page.evaluate((list) => list.map((n) => window.erdMd.stillKind(n)), names);
    expect(first.every((k) => k === 'source')).toBe(true);
    const maxScroll = await page.evaluate(
      () => document.documentElement.scrollHeight - innerHeight,
    );
    let maxEngines = 0;
    let maxLive = 0;
    const seen = new Set<string>();
    for (let y = 0; ; y = Math.min(y + 400, maxScroll)) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      for (let k = 0; k < 6; k++) {
        await frames(page, 1);
        const snap = await page.evaluate(
          (list) => ({
            engines: window.erdMd.engineCount(),
            live: window.erdMd.liveContexts(),
            kinds: list.map((n) => window.erdMd.stillKind(n)),
          }),
          names,
        );
        maxEngines = Math.max(maxEngines, snap.engines);
        maxLive = Math.max(maxLive, snap.live);
        for (const kind of snap.kinds) seen.add(kind);
        expect(snap.kinds.includes('hidden'), `hidden still at ${y}`).toBe(false);
      }
      if (y === maxScroll) break;
    }
    const states = await waitImages(page);
    expect(Object.values(states).every((s) => s === 'detached')).toBe(true);
    const kinds = await page.evaluate((list) => list.map((n) => window.erdMd.stillKind(n)), names);
    expect(kinds.every((k) => k === 'snapshot')).toBe(true);

    const before = await page.evaluate(() => window.erdMd.records().length);
    await clickImage(page, 'b10');
    await frames(page);
    const after = await page.evaluate(
      (list) => ({
        active: window.erdMd.activeBlock(),
        engines: window.erdMd.engineCount(),
        current: window.erdMd.currentRecord('b10'),
        kinds: list.map((n) => [n, window.erdMd.stillKind(n)] as const),
        records: window.erdMd.records().length,
      }),
      names,
    );
    expect(after.active).toBe('b10');
    expect(after.engines).toBe(1);
    expect(after.current).not.toBeNull();
    expect(after.records).toBe(before + 1);
    for (const [n, k] of after.kinds) expect(k, n).toBe(n === 'b10' ? 'hidden' : 'snapshot');

    await page.evaluate(() => window.erdMd.release());
    const released = await page.evaluate(
      (list) => ({
        engines: window.erdMd.engineCount(),
        sources: list.map((n) => window.erdMd.sourceState(n)),
      }),
      names,
    );
    console.log(
      `[AC-MDV-003] maxEngines=${maxEngines} maxLive=${maxLive} kindsSeen=${[...seen].join(',')} records=${after.records}`,
    );
    expect(maxEngines).toBeLessThanOrEqual(2);
    expect(maxLive).toBeLessThanOrEqual(2);
    expect(released.engines).toBe(0);
    for (const s of released.sources)
      expect(s).toEqual({ visible: true, hasFrame: false, hasNotice: false });
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-004 활성화', () => {
  test('AC-MDV-004 누름·Enter·Space로 활성화하고 엔진 컨테이너에 초점, 다시 붙일 때 화면 위치 복원, 앞 블록을 먼저 뗀다', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', CLICK);
    await waitImages(page);
    let maxEngines = 0;
    const track = async () => {
      maxEngines = Math.max(maxEngines, await page.evaluate(() => window.erdMd.engineCount()));
    };
    // (1)
    const before = await page.evaluate(() => window.erdMd.records().length);
    await clickImage(page, 'b03');
    await track();
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(before + 1);
    expect(await page.evaluate(() => window.erdMd.focused())).toBe('container:b03');
    // (2)
    await page.evaluate(() => window.erdMd.setViewport('b03', { x: 40, y: 30, zoom: 1.5 }));
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBeNull();
    await clickImage(page, 'b03');
    await track();
    expect(await page.evaluate(() => window.erdMd.getViewport('b03'))).toEqual({
      x: 40,
      y: 30,
      zoom: 1.5,
    });
    // (3) Tab으로 B5 이미지에 초점(B4 이미지에서 한 번 Tab)
    await page.evaluate(() => window.erdMd.focusImage('b04'));
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => window.erdMd.focused())).toBe('image:b05');
    await page.keyboard.press('Enter');
    await track();
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b05');
    expect(await page.evaluate(() => window.erdMd.stillKind('b03'))).toBe('snapshot');
    // (4)
    await page.evaluate(() => window.erdMd.focusImage('b06'));
    await page.keyboard.press(' ');
    await track();
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b06');
    const recs = await page.evaluate(() => window.erdMd.records());
    const b5 = recs.filter((r) => r.block === 'b05').at(-1);
    const b6 = recs.filter((r) => r.block === 'b06').at(-1);
    expect(b5?.releasedAt).not.toBeNull();
    expect(b5?.releasedAt ?? Infinity).toBeLessThanOrEqual(b6?.createdAt ?? -Infinity);
    console.log(`[AC-MDV-004] maxEngines=${maxEngines}`);
    expect(maxEngines).toBeLessThanOrEqual(2);
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-007 비활성화 단계', () => {
  test('AC-MDV-007 Esc는 선택 해제 → 비활성화(이미지에 초점, 떼기 직전 프레임), 다시 붙이면 화면 위치 V1, 자리 밖 누름·다른 블록 누름으로 비활성화', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', UI);
    await waitImages(page);
    const V1 = { x: 40, y: 30, zoom: 1.5 };
    await clickImage(page, 'b01');
    await page.evaluate((v) => window.erdMd.setViewport('b01', v), V1);
    await frames(page);
    const id = await page.evaluate(() => window.erdMd.currentRecord('b01'));
    // (1) 테이블 하나를 눌러 고르고 Esc(V1에서 화면 안에 있는 orders)
    const p = await page.evaluate(() => window.erdMd.namePoint('b01', 'orders'));
    expect(p).not.toBeNull();
    await page.mouse.click(p?.x ?? 0, p?.y ?? 0);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['orders']);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual([]);
    expect(await page.evaluate(() => window.erdMd.currentRecord('b01'))).toBe(id);
    // (2) Esc 한 번 더
    await page.keyboard.press('Escape');
    const off = await page.evaluate(() => ({
      active: window.erdMd.activeBlock(),
      focused: window.erdMd.focused(),
      kind: window.erdMd.stillKind('b01'),
      cmp: window.erdMd.compareSnapshot('b01'),
      released: window.erdMd.records().find((r) => r.block === 'b01' && !r.released) === undefined,
    }));
    expect(off.active).toBeNull();
    expect(off.released).toBe(true);
    expect(off.focused).toBe('image:b01');
    expect(off.kind).toBe('snapshot');
    expect(off.cmp?.ratio ?? 1).toBeLessThanOrEqual(0.001);
    // (3) 다시 활성화 → 화면 위치 V1, 자리 밖 본문 누름 → 비활성
    await clickImage(page, 'b01');
    expect(await page.evaluate(() => window.erdMd.getViewport('b01'))).toEqual(V1);
    const f = await page.evaluate(() => window.erdMd.frameRect('b01'));
    // 블록 사이 간격(margin-bottom 100)
    await page.mouse.click(f.x + 20, f.y + f.height + 50);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBeNull();
    // (4) 다시 활성화한 뒤 B2 이미지 누름
    await clickImage(page, 'b01');
    await clickImage(page, 'b02');
    const recs = await page.evaluate(() => window.erdMd.records());
    const b1 = recs.filter((r) => r.block === 'b01').at(-1);
    const b2 = recs.filter((r) => r.block === 'b02').at(-1);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b02');
    expect(b1?.releasedAt ?? Infinity).toBeLessThanOrEqual(b2?.createdAt ?? -Infinity);
    console.log(`[AC-MDV-007] cmp=${JSON.stringify(off.cmp)}`);
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-008 비활성 블록 위 휠·터치 스크롤', () => {
  test('AC-MDV-008 (1)(3) 이미지 위 휠은 페이지를 스크롤하고 엔진을 붙이지 않는다, 이미지 캔버스 touch-action은 auto', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', CLICK);
    await waitImages(page);
    const n = await page.evaluate(() => window.erdMd.records().length);
    const p = await page.evaluate(() => window.erdMd.imagePoint('b01'));
    await page.mouse.move(p.x, p.y);
    const maxScroll = await page.evaluate(
      () => document.documentElement.scrollHeight - innerHeight,
    );
    let moved = 0;
    for (let i = 0; i < 10; i++) {
      const y0 = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 400);
      if (y0 < maxScroll) {
        await page.waitForFunction((y) => scrollY !== y, y0, { timeout: 3000 });
      }
      await frames(page);
      const y1 = await page.evaluate(() => scrollY);
      if (y0 < maxScroll) {
        expect(y1, `wheel ${i}`).toBeGreaterThan(y0);
        moved++;
      }
    }
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(n);
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, -400);
      await frames(page);
    }
    expect(await page.evaluate(() => scrollY)).toBeLessThan(maxScroll);
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(n);
    const actions = await page.evaluate(() => window.erdMd.stillTouchActions());
    expect(actions).toHaveLength(20);
    expect(actions.every((a) => a === 'auto')).toBe(true);
    console.log(`[AC-MDV-008 (1)] wheelMoves=${moved} records=${n}`);
    expect(log.errors).toEqual([]);
  });

  test('AC-MDV-008 (2) 터치로 밀면(CDP Input.dispatchTouchEvent) 페이지가 스크롤되고 엔진을 붙이지 않는다', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      hasTouch: true,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    try {
      await open(page, 'pool.html', CLICK);
      await waitImages(page);
      const n = await page.evaluate(() => window.erdMd.records().length);
      const p = await page.evaluate(() => window.erdMd.imagePoint('b03'));
      const y0 = await page.evaluate(() => scrollY);
      const cdp = await context.newCDPSession(page);
      // synthesizeScrollGesture는 리눅스 헤드리스에서 페이지를 움직이지 않아 터치 이벤트를 하나씩 보낸다
      const x = Math.round(p.x);
      const y = Math.round(Math.min(p.y, 700));
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy = 0) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - dy }],
        });
      await touch('touchStart');
      for (let dy = 20; dy <= Math.min(600, y - 10); dy += 20) await touch('touchMove', dy);
      await touch('touchEnd');
      // 스크롤은 합성 스레드에서 일어나므로 scrollY에 비칠 때까지 기다린다
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0);
      const y1 = await page.evaluate(() => scrollY);
      console.log(`[AC-MDV-008 (2)] scrollY ${y0} → ${y1}`);
      expect(await page.evaluate(() => window.erdMd.records().length)).toBe(n);
    } finally {
      await context.close();
    }
  });
});

test.describe('AC-MDV-009 실패 경로', () => {
  test('AC-MDV-009 (가) WebGL2를 만들 수 없는 두 블록은 미지원(원문)이 되고 눌러도 엔진이 늘지 않으며, 나머지는 이미지', async ({
    page,
  }) => {
    await open(page, 'unsupported.html', { ...CLICK, failWebgl2: 2, height: 150 });
    const states = await waitImages(page);
    const unsupported = Object.entries(states)
      .filter(([, s]) => s === 'unsupported')
      .map(([n]) => n);
    expect(unsupported).toHaveLength(2);
    const created = await page.evaluate(() => window.erdMd.records().map((r) => r.block));
    // 미지원은 처음 만든 엔진 둘(캡처 순서 = 화면 가운데에 가까운 순)이다
    expect(created.slice(0, 2).sort()).toEqual([...unsupported].sort());
    for (const n of unsupported) {
      expect(await page.evaluate((x) => window.erdMd.sourceState(x), n)).toEqual({
        visible: true,
        hasFrame: false,
        hasNotice: false,
      });
    }
    for (const n of Object.keys(states).filter((x) => !unsupported.includes(x))) {
      expect(await page.evaluate((x) => window.erdMd.stillKind(x), n)).toBe('snapshot');
    }
    const n = created.length;
    for (const u of unsupported) {
      await page.locator(`section[data-name="${u}"] pre`).first().click();
    }
    await frames(page);
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(n);
    console.log(
      `[AC-MDV-009 (가)] unsupported=${unsupported.join(',')} created=${created.join(',')}`,
    );
  });

  test('AC-MDV-009 (다) 활성 블록의 컨텍스트 손실은 이미지 덮개, 복원이면 같은 엔진을 다시 보인다', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', CLICK);
    await waitImages(page);
    await clickImage(page, 'b01');
    const id = await page.evaluate(() => window.erdMd.currentRecord('b01'));
    await page.evaluate(() => window.erdMd.lose('b01'));
    await page.waitForFunction(() => window.erdMd.states().b01 === 'restoring');
    expect(await page.evaluate(() => window.erdMd.stillKind('b01'))).toBe('snapshot');
    await page.evaluate(() => window.erdMd.restore('b01'));
    await page.waitForFunction(() => window.erdMd.states().b01 === 'attached', undefined, {
      timeout: 10_000,
    });
    expect(await page.evaluate(() => window.erdMd.stillKind('b01'))).toBe('hidden');
    expect(await page.evaluate(() => window.erdMd.currentRecord('b01'))).toBe(id);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b01');
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-011 크게 보기', () => {
  test('AC-MDV-011 같은 엔진을 화면 90% 이상의 모달로 보이고(문서 높이 그대로), Esc·닫기 단추·배경 누름으로 닫아도 활성·화면 위치·선택이 남는다', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', UI);
    await waitImages(page);
    await clickImage(page, 'b01');
    const H0 = await page.evaluate(() => document.documentElement.scrollHeight);
    const id = await page.evaluate(() => window.erdMd.currentRecord('b01'));
    const total = await page.evaluate(() => window.erdMd.records().length);
    const expandBtn = page.locator('section[data-name="b01"] [data-erd-js-control="expand"]');
    const closeBtn = page.locator('section[data-name="b01"] [data-erd-js-control="close"]');
    // (1)
    await expandBtn.click();
    const dialog = page.locator('[role="dialog"][aria-modal="true"]');
    await expect(dialog).toHaveCount(1);
    const box = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(1152);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(720);
    await frames(page, 2);
    expect(await page.evaluate(() => window.erdMd.canvasWidth('b01'))).toBeGreaterThanOrEqual(1152);
    expect(await page.evaluate(() => window.erdMd.currentRecord('b01'))).toBe(id);
    expect(await page.evaluate(() => window.erdMd.records().length)).toBe(total);
    expect(
      Math.abs((await page.evaluate(() => document.documentElement.scrollHeight)) - H0),
    ).toBeLessThanOrEqual(1);
    // (2) 테이블을 고르고 화면 위치를 바꾼 뒤 Esc: 엔진이 먼저 선택을 지우고(REQ-MDV-007 단계), 다음 Esc가 크게 보기를 닫는다
    const p = await page.evaluate(() => window.erdMd.namePoint('b01', 'member'));
    await page.mouse.click(p?.x ?? 0, p?.y ?? 0);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['member']);
    const V2 = { x: -30, y: -20, zoom: 1.2 };
    await page.evaluate((v) => window.erdMd.setViewport('b01', v), V2);
    await page.keyboard.press('Escape');
    const afterFirstEsc = await page.evaluate(() => ({
      expanded: window.erdMd.isExpanded(),
      selection: window.erdMd.selection('b01'),
    }));
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await frames(page, 3);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b01');
    expect(await page.evaluate(() => window.erdMd.getViewport('b01'))).toEqual(V2);
    expect(await page.evaluate(() => window.erdMd.currentRecord('b01'))).toBe(id);
    // (3) 다시 열고 고른 뒤 닫기 단추: 선택·화면 위치 그대로
    await expandBtn.click();
    await frames(page, 3);
    const q = await page.evaluate(() => window.erdMd.namePoint('b01', 'orders'));
    await page.mouse.click(q?.x ?? 0, q?.y ?? 0);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['orders']);
    const v3 = await page.evaluate(() => window.erdMd.getViewport('b01'));
    await closeBtn.click();
    await expect(dialog).toHaveCount(0);
    await frames(page, 3);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['orders']);
    expect(await page.evaluate(() => window.erdMd.getViewport('b01'))).toEqual(v3);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b01');
    // (4) 다시 열고 배경 누름: 닫히기만 한다
    await expandBtn.click();
    await expect(dialog).toHaveCount(1);
    await frames(page, 3);
    await page.mouse.click(10, 10);
    await expect(dialog).toHaveCount(0);
    await frames(page, 3);
    expect(await page.evaluate(() => window.erdMd.activeBlock())).toBe('b01');
    expect(await page.evaluate(() => window.erdMd.getViewport('b01'))).toEqual(v3);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['orders']);
    expect(await page.evaluate(() => window.erdMd.currentRecord('b01'))).toBe(id);
    console.log(
      `[AC-MDV-011] box=${JSON.stringify(box)} firstEsc=${JSON.stringify(afterFirstEsc)} records=${total}`,
    );
    expect(afterFirstEsc).toEqual({ expanded: true, selection: [] });
    expect(log.errors).toEqual([]);
  });
});

test.describe('sync-audit F1 크게 보기 복원 순서와 화면 위치 (REQ-MDV-020)', () => {
  test('sync-audit F1 줄 안 활성화 → setViewport(V) → 크게 보기 열기를 한 작업에서 부르면 크기 알림이 끝난 뒤에도 화면 위치가 V다', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', UI);
    await waitImages(page);
    const V = { x: 40, y: 30, zoom: 1.5 };
    // 미리보기 제어기(preview-controller.ts refresh)의 복원 순서를 실제 엔진에서 그대로 부른다
    const r = await page.evaluate(async (v) => {
      const md = window.erdMd;
      const inline = md.activate('b01', false);
      md.setViewport('b01', v);
      const expand = md.activate('b01', true);
      // 크기 알림(ResizeObserver) 전달은 rAF 한 번 뒤보다 늦을 수 있어 여러 프레임과 시간을 기다린다
      for (let k = 0; k < 6; k++)
        await new Promise((res) => requestAnimationFrame(() => res(null)));
      await new Promise((res) => setTimeout(res, 300));
      return { inline, expand, expanded: md.isExpanded(), viewport: md.getViewport('b01') };
    }, V);
    console.log(`[F1] ${JSON.stringify(r)}`);
    expect(r).toEqual({ inline: true, expand: true, expanded: true, viewport: V });
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-012 키보드와 보조 기술', () => {
  test('AC-MDV-012 맨 위에서 Tab이면 B1 이미지 버튼(번호와 "열기"), 단추·대화 상자 이름, 영어 문구로 바꾼 두 번째 시작', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', CLICK);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => window.erdMd.focused())).toBe('image:b01');
    let a = await page.evaluate(() => window.erdMd.a11y('b01'));
    expect(a.image.role).toBe('button');
    expect(a.image.tabindex).toBe('0');
    expect(a.image.label).toContain('1');
    expect(a.image.label).toContain('열기');
    await page.keyboard.press('Enter');
    a = await page.evaluate(() => window.erdMd.a11y('b01'));
    expect(a.expand?.tag).toBe('button');
    expect(a.expand?.label).toBeTruthy();
    await page.evaluate(() => window.erdMd.activate('b01', true));
    a = await page.evaluate(() => window.erdMd.a11y('b01'));
    expect(a.close?.tag).toBe('button');
    expect(a.close?.label).toBeTruthy();
    expect(a.dialog.modal).toBe('true');
    expect(a.dialog.role).toBe('dialog');
    console.log(`[AC-MDV-012 ko] ${JSON.stringify(a)}`);

    const EN = {
      image: 'ERD block {n} — press to open',
      expand: 'Expand',
      close: 'Close',
      dialog: 'ERD expanded view',
    };
    await open(page, 'pool.html', { ...CLICK, labels: EN });
    a = await page.evaluate(() => window.erdMd.a11y('b01'));
    expect(a.image.label).toBe('ERD block 1 — press to open');
    await page.evaluate(() => window.erdMd.activate('b01', true));
    a = await page.evaluate(() => window.erdMd.a11y('b01'));
    expect(a.expand?.label).toBe('Expand');
    expect(a.close?.label).toBe('Close');
    expect(a.dialog.label).toBe('ERD expanded view');
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-MDV-013 (가) 줄 안·크게 보기 구성', () => {
  test('AC-MDV-013 (가) 높이 240 줄 안: 확대 단추 보임·속성 패널·미니맵 숨김, 툴팁·고르기·확대 단추 동작, 크게 보기에서 읽기 전용 속성 패널·미니맵, 닫으면 다시 숨김', async ({
    page,
    log,
  }) => {
    await open(page, 'pool.html', { ...UI, height: 240 });
    await waitImages(page);
    await clickImage(page, 'b01');
    await frames(page, 3);
    const zoomSlot = await page.evaluate(() => window.erdMd.slot('b01', 'zoomButtons'));
    expect(zoomSlot?.display).not.toBe('none');
    expect(zoomSlot?.insideFrame).toBe(true);
    expect((await page.evaluate(() => window.erdMd.slot('b01', 'inspector')))?.display).toBe(
      'none',
    );
    expect((await page.evaluate(() => window.erdMd.slot('b01', 'minimap')))?.display).toBe('none');
    // 툴팁: 컬럼 행에 마우스를 올린다
    const col = await page.evaluate(() => window.erdMd.namePoint('b01', 'member.name'));
    expect(col).not.toBeNull();
    await page.mouse.move(col?.x ?? 0, col?.y ?? 0);
    await page.waitForFunction(
      () => (window.erdMd.tooltipText('b01') ?? '').includes('VARCHAR'),
      undefined,
      {
        timeout: 5000,
      },
    );
    // 고르기
    const t = await page.evaluate(() => window.erdMd.namePoint('b01', 'member'));
    await page.mouse.click(t?.x ?? 0, t?.y ?? 0);
    expect(await page.evaluate(() => window.erdMd.selection('b01'))).toEqual(['member']);
    // 확대 단추(접근 이름 "확대"로 고름, SPEC-VIEW-001 design.md §3.10: 미니맵 숨김 줄의 첫 단추는 이제 축소)
    const z0 = (await page.evaluate(() => window.erdMd.getViewport('b01')))?.zoom ?? 0;
    await page
      .locator('section[data-name="b01"] [data-erd-slot="zoomButtons"] button[aria-label="확대"]')
      .click();
    const z1 = (await page.evaluate(() => window.erdMd.getViewport('b01')))?.zoom ?? 0;
    expect(z1 / z0).toBeCloseTo(1.25, 5);
    const inlineCalls = await page.evaluate(() => window.erdMd.overviewCalls('b01'));
    // 크게 보기
    await page.locator('section[data-name="b01"] [data-erd-js-control="expand"]').click();
    await frames(page, 4);
    const inspector = await page.evaluate(() => window.erdMd.slot('b01', 'inspector'));
    const minimap = await page.evaluate(() => window.erdMd.slot('b01', 'minimap'));
    expect(inspector?.display).not.toBe('none');
    expect(minimap?.display).not.toBe('none');
    const panel = await page.evaluate(() => window.erdMd.inspector('b01'));
    expect(panel?.text).toContain('member');
    expect(panel?.allReadOnly).toBe(true);
    const expandedCalls = await page.evaluate(() => window.erdMd.overviewCalls('b01'));
    // 닫기(테이블을 고른 상태라 Esc는 먼저 선택을 지우므로 닫기 단추를 쓴다)
    await page.locator('section[data-name="b01"] [data-erd-js-control="close"]').click();
    await frames(page, 4);
    expect((await page.evaluate(() => window.erdMd.slot('b01', 'inspector')))?.display).toBe(
      'none',
    );
    expect((await page.evaluate(() => window.erdMd.slot('b01', 'minimap')))?.display).toBe('none');
    const closedCalls = await page.evaluate(() => window.erdMd.overviewCalls('b01'));
    console.log(
      `[AC-MDV-013 (가)] zoom ${z0}→${z1} panelInputs=${panel?.inputs} overview inline=${JSON.stringify(inlineCalls)} expanded=${JSON.stringify(expandedCalls.slice(inlineCalls.length))} closed=${JSON.stringify(closedCalls.slice(expandedCalls.length))}`,
    );
    // 줄 안에서는 미니맵을 그리지 않고(넓이 0), 크게 보기에서 그리며, 닫으면 다시 그리지 않는다(S5)
    expect(inlineCalls.every((c) => c === null || c === 0)).toBe(true);
    expect(expandedCalls.slice(inlineCalls.length).some((c) => (c ?? 0) > 0)).toBe(true);
    expect(closedCalls.at(-1) ?? 0).toBe(0);
    expect(log.errors).toEqual([]);
  });
});
