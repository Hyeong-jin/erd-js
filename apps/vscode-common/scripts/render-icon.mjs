// 확장 아이콘 만들기: assets/icon.svg를 128×128 PNG로 찍어 세 패키지(편집기, 마크다운, 팩)의 images/icon.png에 쓴다.
// vsce는 SVG 아이콘을 받지 않는다(PNG만). 찍은 PNG는 커밋한다. 이 스크립트는 아이콘을 바꿀 때만 손으로 돌린다:
//   pnpm --filter @erd-js/vscode-common render:icon
// 저장소에 이미 있는 Playwright Chromium(@erd-js/markdown의 @playwright/test)을 쓴다. 이 패키지에 의존성을 더하지 않으려고
// @erd-js/markdown 패키지 기준으로 모듈을 찾는다. 브라우저가 없으면 먼저
//   pnpm --filter @erd-js/markdown exec playwright install --only-shell chromium
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const require = createRequire(join(repoRoot, 'packages/markdown/package.json'));
const { chromium } = require('@playwright/test');

const TARGETS = ['apps/vscode-extension', 'apps/vscode-markdown', 'apps/vscode-extension-pack'];
const svg = await readFile(join(root, 'assets/icon.svg'), 'utf8');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 128, height: 128 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`,
  );
  const png = await page.locator('svg').screenshot({ omitBackground: true });
  for (const target of TARGETS) {
    await mkdir(join(repoRoot, target, 'images'), { recursive: true });
    await writeFile(join(repoRoot, target, 'images/icon.png'), png);
  }
  console.log(
    `icon: wrote ${png.length} B PNG to ${TARGETS.map((t) => `${t}/images/icon.png`).join(', ')}`,
  );
} finally {
  await browser.close();
}
