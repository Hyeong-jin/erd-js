import { expect, test } from './support/fixtures.js';

// T-002 브라우저 시험 기반 확인 (plan.md §C 2번, §B-6). 버전 고정 Chromium + --enable-unsafe-swiftshader에서
// WebGL2 컨텍스트가 만들어지는지 확인하고, 실행마다 WEBGL_debug_renderer_info 값을 기록한다(design.md §9.2).

test('WebGL2 컨텍스트를 만들고 렌더러 정보를 기록한다', async ({
  harness,
  browserName,
}, testInfo) => {
  const info = await harness.evaluate(() => window.erdHarness.rendererInfo());
  await testInfo.attach('webgl-renderer.json', {
    body: JSON.stringify({ ...info, browserName }, null, 2),
    contentType: 'application/json',
  });
  console.log(`[webgl] ${JSON.stringify(info)}`);
  expect(info.webgl2).toBe(true);
  expect(info.renderer).not.toBe('');
});

test('createErd로 붙인 엔진이 첫 프레임을 GL 오류 없이 그린다', async ({ harness }) => {
  const result = await harness.evaluate(async () => {
    await window.erdHarness.mount({ tables: 1_000 });
    await window.erdHarness.nextFrame();
    return { frames: window.erdHarness.frames().length, glError: window.erdHarness.glError() };
  });
  // 첫 프레임이 그려졌다. 멀리 단계 테이블 이름이 웹 글꼴을 기다리는 동안(2026-11-20부터) 프레임이 더 그려질 수 있다
  expect(result.frames).toBeGreaterThanOrEqual(1);
  expect(result.glError).toBe(0);
});
