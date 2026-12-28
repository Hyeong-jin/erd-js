// 픽스처 다섯의 모양 (SPEC-LAYOUT-001 AC-LAY-010, REQ-LAY-010).
// 자리 없이 추정 크기로 배치해 모든 테이블을 담는 상자의 가로세로 비를 잰다.
// 기준 값은 기준 코드(M2 전, c995c69 = 9582454와 같은 배치 코드)로 잰 값이다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd } from '../../src/formats/erd/parse.js';
import { buildLayoutInput, layoutSchema } from '../../src/layout/index.js';
import { countOverlaps } from '../support/layout-metrics.js';

const FIXTURES = ['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'] as const;
type FixtureName = (typeof FIXTURES)[number];

/**
 * 기준 코드로 잰 상자 가로·세로 (px). 비 거리는 아래 `distance`로 셈한다.
 * SPEC-LAYOUT-001 L11(D.2, acceptance.md §0): M6에서 크기가 공유 크기 모듈로 바뀌어, 기준 코드(c995c69)를 새 크기(지금의
 * buildLayoutInput 크기를 sizeOf로 넣음)로 다시 돌려 잰 값이다. 옛 크기 값: 421×752, 397×1058, 536×1362, 567×1080, 359×840
 * (재는 법과 출력: progress.md §E.2 M6, .local/verify/SPEC-LAYOUT-001/m6-regen.txt)
 * M10 전 중복 정리: 기본 글자 폭이 렌더러와 같은 0.6 em(전에는 7/12 em)이 되어 같은 하네스로 다시 잰 값이다
 * (.local/verify/SPEC-LAYOUT-001/dedup/regen-item5.txt, 전 값: 537×1132, 574×1126, 976×1740, 769×1340, 734×1276)
 */
const BASELINE: Record<FixtureName, { width: number; height: number }> = {
  'syntax-example': { width: 544, height: 1132 }, // 비 거리 3.3294
  't1-order': { width: 585, height: 1126 }, // 3.0797
  't2-academy': { width: 991, height: 1740 }, // 2.8093
  't5-shop': { width: 774, height: 1340 }, // 2.7700
  't7-blog': { width: 744, height: 1276 }, // 2.7441
};

/** 비 거리 max(r / 1.6, 1.6 / r). acceptance.md §0의 정의라 배치 코드의 상수를 가져오지 않고 1.6을 적는다 */
const distance = (ratio: number): number => Math.max(ratio / 1.6, 1.6 / ratio);

function measure(name: FixtureName): { width: number; height: number; overlaps: number } {
  const text = readFileSync(new URL(`./fixtures/aspect/${name}.erd`, import.meta.url), 'utf8');
  const { schema, errors } = parseErd(text);
  expect(errors).toEqual([]);
  const input = buildLayoutInput(schema);
  const { positions } = layoutSchema(schema);
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < input.ids.length; i++) {
    const x = positions[2 * i] as number;
    const y = positions[2 * i + 1] as number;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + (input.width[i] as number));
    bottom = Math.max(bottom, y + (input.height[i] as number));
  }
  return { width: right - left, height: bottom - top, overlaps: countOverlaps(positions, input) };
}

describe('픽스처 다섯의 모양 (AC-LAY-010)', () => {
  it.each(FIXTURES)('%s: 비 거리가 기준 코드보다 작고 테이블 겹침이 0이다', (name) => {
    const { width, height, overlaps } = measure(name);
    const base = BASELINE[name];
    expect(distance(width / height)).toBeLessThan(distance(base.width / base.height));
    expect(overlaps).toBe(0);
  });

  it('다섯 픽스처 비의 중앙값이 [1.0, 2.56] 안이다', () => {
    const ratios = FIXTURES.map((name) => {
      const { width, height } = measure(name);
      return width / height;
    }).sort((a, b) => a - b);
    const median = ratios[2] as number;
    expect(median).toBeGreaterThanOrEqual(1.0);
    expect(median).toBeLessThanOrEqual(2.56);
  });
});
