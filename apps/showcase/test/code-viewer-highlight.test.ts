// 공용 색과 밝음·어두움 (SPEC-SITE-003 REQ-DOC-006, AC-DOC-006 (1)~(3)). (4)는 실제 브라우저 확인이다.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { siteHighlight, siteTheme } from '../src/components/code-viewer/highlight';

// 시험은 apps/showcase에서 돈다(styles-contract.test.ts와 같음)
const css = readFileSync('src/styles.css', 'utf8');

/** `:root { … }` 블록 안의 --code- 변수 이름. dark = 어두운 @media 안의 :root */
const codeVars = (dark: boolean): string[] => {
  const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
  const source = dark ? css.slice(darkStart) : css.slice(0, darkStart);
  const block = /:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
  return [...block.matchAll(/(--code-[a-z-]+)\s*:/g)].map((m) => m[1] as string).sort();
};

describe('shared highlight style (AC-DOC-006)', () => {
  it('(1) every colour in the highlight style is a var(--code-…) defined in the light :root', () => {
    const light = new Set(codeVars(false));
    const colours = siteHighlight.specs.flatMap((spec) =>
      typeof spec.color === 'string' ? [spec.color] : [],
    );
    expect(colours.length).toBeGreaterThan(5);
    for (const colour of colours) {
      const name = /^var\((--code-[a-z-]+)\)$/.exec(colour)?.[1];
      expect(name, colour).toBeDefined();
      expect(light.has(name as string), `${name} in :root`).toBe(true);
    }
  });

  it('(1) the editor theme also takes its colours from site variables only', () => {
    expect(siteTheme).toBeDefined();
    const source = readFileSync('src/components/code-viewer/highlight.ts', 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\brgba?\(/);
  });

  it('(2) light and dark define the same --code- variables', () => {
    const light = codeVars(false);
    expect(light).toEqual(
      expect.arrayContaining([
        '--code-ink',
        '--code-comment',
        '--code-keyword',
        '--code-string',
        '--code-number',
        '--code-name',
        '--code-attr',
        '--code-op',
        '--code-gutter',
        '--code-selection',
      ]),
    );
    expect(codeVars(true)).toEqual(light);
  });

  it('(3) the viewer never reads the colour scheme itself (no matchMedia, no prefers-color-scheme)', () => {
    const dir = 'src/components/code-viewer';
    for (const file of readdirSync(dir)) {
      const source = readFileSync(`${dir}/${file}`, 'utf8');
      expect(source, file).not.toMatch(/matchMedia|prefers-color-scheme/);
    }
  });
});
