// 테마 대응 시험 (SPEC-VSCODE-001 AC-VSC-018 대응 함수 부분, REQ-VSC-018, design.md §4.5).
// VS Code ColorThemeKind 숫자 → 엔진 테마. 고대비는 어두움, 고대비 밝음은 밝음, 모르는 값은 밝음이다.
import { describe, expect, it } from 'vitest';
import { themeForKind } from '../src/theme.ts';

describe('themeForKind (AC-VSC-018 mapping, design.md §4.5)', () => {
  it('maps Light 1, Dark 2, HighContrast 3, HighContrastLight 4 and the unknown value 9 in order', () => {
    expect([1, 2, 3, 4, 9].map(themeForKind)).toEqual(['light', 'dark', 'dark', 'light', 'light']);
  });

  it('treats any other number as light (0, negative, fraction, NaN, Infinity)', () => {
    expect([0, -2, 2.5, Number.NaN, Number.POSITIVE_INFINITY].map(themeForKind)).toEqual([
      'light',
      'light',
      'light',
      'light',
      'light',
    ]);
  });
});
