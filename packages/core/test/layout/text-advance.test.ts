// Pretendard 폭 표 (SPEC-LAYOUT-001 AC-LAY-026 (1), REQ-LAY-026, design.md §10.2).
// 표 꼴(ASCII 95자 정수, 넓은 글자 계수 하나, 주석의 글꼴 파일·판)과 표 밖 글자를 크게 잡는지 본다.
// 실제 글꼴과의 비교(견본 글 20개)는 브라우저 e2e(e2e/table-size-headless.spec.ts)에 있다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRETENDARD_ADVANCES, headlessTextMeasure } from '../../src/layout/text-advance.js';

const { unitsPerEm, ascii, wide, other } = PRETENDARD_ADVANCES;

describe('Pretendard 폭 표 (AC-LAY-026 (1))', () => {
  it('ASCII 0x20~0x7E 95개가 모두 양의 정수이고 넓은 글자 계수가 하나 있다', () => {
    expect(ascii).toHaveLength(95);
    for (const a of ascii) expect(Number.isInteger(a) && a > 0).toBe(true);
    expect(Number.isInteger(wide) && wide > 0).toBe(true);
    expect(Number.isInteger(unitsPerEm) && unitsPerEm > 0).toBe(true);
  });

  it('주석에 글꼴 파일과 판이 있다', () => {
    const text = readFileSync(new URL('../../src/layout/text-advance.ts', import.meta.url), 'utf8');
    expect(text).toContain('Pretendard-Regular.subset.woff2');
    expect(text).toContain('Pretendard 1.3.9');
  });

  it('폭 = 진행 폭 합 × 크기 / 단위, 글자 크기에 비례한다', () => {
    const at = (c: string): number => ascii[(c.codePointAt(0) as number) - 0x20] as number;
    expect(headlessTextMeasure('Ab', 12)).toBeCloseTo(((at('A') + at('b')) * 12) / unitsPerEm, 9);
    expect(headlessTextMeasure('Ab', 24)).toBeCloseTo(2 * headlessTextMeasure('Ab', 12), 9);
    expect(headlessTextMeasure('', 12)).toBe(0);
  });

  it('한글 음절은 넓은 글자 계수로 잰다', () => {
    expect(headlessTextMeasure('회원', 13)).toBeCloseTo((2 * wide * 13) / unitsPerEm, 9);
  });

  it('표에 없는 글자(é ß → € Ω, 이모지, 결합 문자)는 표의 가장 큰 진행 폭 이상이다', () => {
    const largest = Math.max(...ascii, wide);
    expect(other).toBeGreaterThanOrEqual(largest);
    for (const c of ['é', 'ß', '→', '€', 'Ω', '😀', '́']) {
      expect(headlessTextMeasure(c, 12), c).toBeGreaterThanOrEqual((largest * 12) / unitsPerEm);
    }
  });
});
