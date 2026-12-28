// 스크린숏 비교 도구 (SPEC-ENGINE-001 T-022, acceptance.md §0.1, REQ-ENG-005·008). 브라우저 시험 전용(Node).
// 촬영 조건: 버전 고정 Chromium, 뷰포트 1280×800, 장치 픽셀 비율 1, prefers-reduced-motion: reduce(playwright.config.ts).
// 같음 판정: RGBA 채널 중 하나라도 차이가 8/255를 넘는 픽셀을 "다른 픽셀"로 세고, 다른 픽셀 비율이 0.1% 이하이면 같다.
// 기준 이미지 위치: 저장소 루트의 tests/visual-baselines/engine/<AC-ID>/<시나리오>.png.
// 기준 이미지 갱신은 명시적으로만 한다: `pnpm test:e2e:baselines`(Playwright --update-snapshots). 기준 이미지가 없을 때
// 저절로 만들지 않는다(acceptance.md §0.1 "처음 만들 때 사람이 화면을 확인하고 그 사실을 커밋 메시지에 적는다").
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, TestInfo } from '@playwright/test';
import { decodePng, encodePng, type RgbaImage } from './png.js';

// @MX:NOTE: [AUTO] acceptance.md §0.1 판정 상수 — 채널 차이 8/255 초과면 다른 픽셀, 다른 픽셀 비율 0.1% 이하면 같음
export const CHANNEL_TOLERANCE = 8;
export const MAX_DIFF_RATIO = 0.001;

/** 저장소 루트(packages/core/e2e/support에서 네 단계 위) */
export const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\/$/, '');

/** 기준 이미지 다시 만들기 명령(실패 메시지·progress.md에 그대로 적는다) */
export const REGENERATE_COMMAND = 'pnpm test:e2e:baselines';

export interface CompareResult {
  readonly width: number;
  readonly height: number;
  readonly differentPixels: number;
  readonly ratio: number;
  readonly same: boolean;
  readonly sizeMismatch: boolean;
  /** 다른 픽셀을 빨갛게 칠한 이미지(크기가 같을 때만) */
  readonly diff?: RgbaImage;
}

export function baselinePath(acId: string, scenario: string): string {
  if (!/^AC-[A-Z]+-\d{3}$/.test(acId)) throw new Error(`bad AC id: ${acId}`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(scenario)) throw new Error(`bad scenario name: ${scenario}`);
  return join(repoRoot, 'tests', 'visual-baselines', 'engine', acId, `${scenario}.png`);
}

/** §0.1 같음 판정 */
export function compareImages(actual: RgbaImage, expected: RgbaImage): CompareResult {
  if (actual.width !== expected.width || actual.height !== expected.height) {
    return {
      width: actual.width,
      height: actual.height,
      differentPixels: actual.width * actual.height,
      ratio: 1,
      same: false,
      sizeMismatch: true,
    };
  }
  const n = actual.width * actual.height;
  const diff = new Uint8Array(n * 4);
  let different = 0;
  for (let p = 0; p < n; p++) {
    let over = false;
    for (let c = 0; c < 4; c++) {
      const d = Math.abs((actual.data[p * 4 + c] as number) - (expected.data[p * 4 + c] as number));
      if (d > CHANNEL_TOLERANCE) over = true;
    }
    if (over) {
      different++;
      diff.set([255, 0, 0, 255], p * 4);
    } else {
      const g = (expected.data[p * 4] as number) >> 2;
      diff.set([g, g, g, 255], p * 4);
    }
  }
  const ratio = n === 0 ? 0 : different / n;
  return {
    width: actual.width,
    height: actual.height,
    differentPixels: different,
    ratio,
    same: ratio <= MAX_DIFF_RATIO,
    sizeMismatch: false,
    diff: { width: actual.width, height: actual.height, data: diff },
  };
}

/** 엔진 캔버스를 §0.1 촬영 조건으로 찍는다(1280×800 전체, 애니메이션 없음) */
export async function captureEngine(page: Page): Promise<Buffer> {
  return page.screenshot({
    clip: { x: 0, y: 0, width: 1280, height: 800 },
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
  });
}

/** 이 실행이 기준 이미지를 다시 만드는 실행인가(Playwright --update-snapshots) */
export function updatingBaselines(testInfo: TestInfo): boolean {
  const mode = testInfo.config.updateSnapshots;
  return mode === 'all' || mode === 'changed';
}

/**
 * 스크린숏을 기준 이미지와 비교한다. 갱신 실행이면 기준 이미지를 쓰고 같다고 본다.
 * 다르면 실제·차이 이미지를 시험 결과 폴더에 남기고 결과를 돌려준다(판정은 호출하는 쪽 expect).
 */
export async function compareWithBaseline(
  png: Buffer,
  acId: string,
  scenario: string,
  testInfo: TestInfo,
): Promise<CompareResult & { readonly baseline: string; readonly written: boolean }> {
  const path = baselinePath(acId, scenario);
  const actual = decodePng(png);
  if (updatingBaselines(testInfo)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, png);
    return {
      width: actual.width,
      height: actual.height,
      differentPixels: 0,
      ratio: 0,
      same: true,
      sizeMismatch: false,
      baseline: path,
      written: true,
    };
  }
  if (!existsSync(path)) {
    throw new Error(
      `baseline missing: ${path} — create it deliberately with \`${REGENERATE_COMMAND}\``,
    );
  }
  const result = compareImages(actual, decodePng(readFileSync(path)));
  if (!result.same) {
    const actualPath = testInfo.outputPath(`${acId}-${scenario}-actual.png`);
    writeFileSync(actualPath, png);
    await testInfo.attach(`${acId}-${scenario}-actual.png`, {
      path: actualPath,
      contentType: 'image/png',
    });
    if (result.diff) {
      const diffPath = testInfo.outputPath(`${acId}-${scenario}-diff.png`);
      writeFileSync(diffPath, encodePng(result.diff));
      await testInfo.attach(`${acId}-${scenario}-diff.png`, {
        path: diffPath,
        contentType: 'image/png',
      });
    }
  }
  return { ...result, baseline: path, written: false };
}
