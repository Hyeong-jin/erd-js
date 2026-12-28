// 스타일 계약: 브라우저에서만 드러나는 겹침·잘림을 CSS 글로 막는다(happy-dom은 배치를 계산하지 않는다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createErdFrame } from '../src/components/erd-frame';

// vitest는 CSS import(?raw 포함)를 빈 글로 바꾸므로 파일을 직접 읽는다(시험은 apps/showcase에서 돈다)
const css = readFileSync('src/styles.css', 'utf8');

/** 선택자 하나의 선언 블록(첫 번째 규칙). 없으면 빈 문자열 */
const rule = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
};

describe('editor frame (built-in UI parts must paint above the canvas)', () => {
  it('the frame root is the positioned editor root; the canvas host is its only child', () => {
    const { root, host } = createErdFrame({ label: 'x', size: 'panel' });
    expect([...root.children]).toEqual([host]);
    expect(rule('.erd-frame')).toMatch(/position:\s*relative/);
  });

  it('the canvas host is not positioned, so the absolutely positioned part slots stack above it', () => {
    // 내장 UI 자리(@erd-js/core/ui mount.ts)는 position:absolute이고 z-index가 없다. 툴바 자리는 DOM에서 캔버스 호스트보다 앞이므로,
    // 호스트가 위치 지정 요소면 그리기 순서상 툴바를 덮는다. 호스트는 React 래퍼처럼 width·height 100%인 일반 블록이어야 한다
    const host = rule('.erd-canvas');
    expect(host).not.toBe('');
    expect(host).not.toMatch(/position\s*:/);
    expect(host).not.toMatch(/z-index\s*:/);
    expect(host).toMatch(/width:\s*100%/);
    expect(host).toMatch(/height:\s*100%/);
  });
});

describe('code snippets (long lines stay readable inside the card)', () => {
  it('wraps long lines instead of relying on a horizontal scrollbar', () => {
    const pre = rule('.snippet pre');
    expect(pre).toMatch(/white-space:\s*pre-wrap/);
    expect(pre).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('wraps long lines in the CodeMirror view too (SPEC-SITE-003 REQ-DOC-001: snippets use lineWrapping)', () => {
    // 조각 뷰어는 EditorView.lineWrapping(.cm-lineWrapping, code-viewer.test.ts AC-DOC-001 (2))이고, 사이트 CSS도 끝까지 접게 한다
    expect(rule('.snippet .cm-content')).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe('hover styles (SPEC-SITE-003 M4 F-14)', () => {
  it('apply only on devices that can hover, so a tap leaves no hover look behind', () => {
    // @media (hover: hover) { … } 블록(안쪽 규칙 한 겹)을 빼고 남은 CSS에 :hover가 없어야 한다
    const outside = css.replace(/@media \(hover: hover\)\s*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '');
    expect(outside).not.toMatch(/:hover/);
    const inside = [...css.matchAll(/@media \(hover: hover\)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)]
      .map((m) => m[1])
      .join('\n');
    for (const selector of ['.nav-link:hover', '.snippet-copy:hover', '.demo-button:hover']) {
      expect(inside, selector).toContain(selector);
    }
  });
});

describe('Korean line breaks (SPEC-SITE-003 M4 F-05)', () => {
  it('breaks Korean text between words, never inside one, only on the Korean site', () => {
    // layout.ts가 <html lang>을 사이트 언어로 둔다. 영어 쪽은 그대로, 긴 낱말은 overflow-wrap으로 넘침 없이 끊는다
    const korean = rule(':root:lang(ko) body');
    expect(korean).toMatch(/word-break:\s*keep-all/);
    expect(korean).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rule('body')).not.toMatch(/word-break/);
  });
});

describe('empty code pane hint (SPEC-SITE-003 M4 F-04)', () => {
  it('wraps inside the pane instead of widening the unwrapped pane', () => {
    // 입력칸은 긴 줄을 접지 않는다(white-space: pre). 빈 칸 안내 글만 칸 폭에서 접는다:
    // width 0은 칸 폭 계산에 들어가지 않고, min-width 100%가 그려질 때 줄 폭을 채운다
    const hint = rule('.code-viewer--pane .cm-placeholder');
    expect(hint).toMatch(/display:\s*inline-block/);
    expect(hint).toMatch(/width:\s*0;/);
    expect(hint).toMatch(/min-width:\s*100%/);
    expect(hint).toMatch(/white-space:\s*normal/);
    expect(hint).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe('related SPEC line (SPEC-SITE-003 M4 F-12)', () => {
  it('reads in the body font; only the SPEC ids use the code font', () => {
    expect(rule('.doc-related')).not.toMatch(/font-family/);
    expect(rule('.doc-related code')).toMatch(/font-family:\s*var\(--font-code\)/);
  });
});

describe('the sticky site header never hides keyboard focus (SPEC-SITE-003 M4 F-02, WCAG 2.4.11)', () => {
  it('scroll padding and the sticky editor both sit below one shared header height', () => {
    // 머리는 화면 폭과 상관없이 한 줄(3.25rem)이다
    expect(rule(':root')).toMatch(/--header-height:\s*3\.25rem/);
    expect(css.match(/--header-height:/g)).toHaveLength(1);
    // 초점이 스크롤로 들어올 때 머리 아래 8px에 멈추고, 따라 내려오는 편집기도 같은 자리에 선다(값이 갈라지지 않게 한 변수)
    expect(rule('html')).toMatch(/scroll-padding-top:\s*calc\(var\(--header-height\) \+ 0\.5rem\)/);
    expect(rule('.demo-stage')).toMatch(/top:\s*calc\(var\(--header-height\) \+ 0\.5rem\)/);
  });
});

describe('text inputs on phones (SPEC-SITE-003 M4 F-08)', () => {
  it('site-made inputs and code panes are 16px below 48rem, so iOS Safari does not zoom on focus', () => {
    // 좁은 화면 규칙 블록마다 선택자와 선언을 모은다(블록 안 규칙 한 겹)
    const narrow = [
      ...css.matchAll(/@media \(max-width: 47\.99rem\)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g),
    ]
      .map((m) => m[1] ?? '')
      .join('\n');
    const block = /([^{}]*\.code-viewer--pane \.cm-editor[^{}]*)\{([^}]*)\}/.exec(narrow);
    expect(block, 'narrow-screen input rule').not.toBe(null);
    const [, selectors = '', body = ''] = block ?? [];
    for (const selector of [
      '.code-area',
      '.code-viewer--pane .cm-editor',
      ".demo-field input[type='search']",
      ".demo-field input[type='text']",
      ".demo-field + input[type='text']",
    ]) {
      expect(selectors, selector).toContain(selector);
    }
    expect(body).toMatch(/font-size:\s*1rem/);
    // 엔진 내장 UI(packages/core/ui)의 칸은 건드리지 않는다(F-18 범위)
    expect(selectors).not.toMatch(/erd-js|\.erd-frame/);
  });
});

describe('demo buttons near the diagram on narrow screens (SPEC-SITE-003 M4 F-09)', () => {
  const pinned =
    /@media \(max-width: 63\.99rem\) and \(min-height: 36rem\)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/.exec(
      css,
    )?.[1];
  const inner = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 규칙 앞의 주석(/* … */)은 건너뛴다
    return (
      new RegExp(`(?:^|\\})\\s*(?:\\/\\*[\\s\\S]*?\\*\\/\\s*)*${escaped}\\s*\\{([^}]*)\\}`).exec(
        pinned ?? '',
      )?.[1] ?? ''
    );
  };

  it('pins the editor stage below the header and keeps it above the scrolling sections', () => {
    expect(pinned, 'narrow, tall-enough media block').toBeDefined();
    const stage = inner('.demo-layout--pin .demo-stage');
    expect(stage).toMatch(/position:\s*sticky/);
    expect(stage).toMatch(/top:\s*var\(--header-height\)/);
    expect(stage).toMatch(/z-index:\s*1/);
    expect(stage).toMatch(/background:\s*var\(--canvas\)/);
    // CM6 줄 번호 칸(z-index 200)이 붙은 칸 위로 오지 않게 목록을 한 층에 가둔다
    expect(inner('.demo-layout--pin .demo-list')).toMatch(/z-index:\s*0/);
    expect(inner('.demo-layout--pin .erd-frame--panel')).toMatch(/height:\s*clamp\(/);
  });

  it('moves keyboard focus scrolling below the pinned stage too (WCAG 2.4.11)', () => {
    expect(inner('html:has(.demo-layout--pin)')).toMatch(
      /scroll-padding-top:\s*calc\(var\(--header-height\) \+ var\(--pinned-stage-height, 0px\) \+ 0\.5rem\)/,
    );
  });
});

describe('stacked snippets (SPEC-SITE-003 sync audit F11)', () => {
  it('keep a gap between two snippets in one section, like the other blocks in a section', () => {
    // 절 안 조각은 아래 여백이 0이다(.demo-block .snippet). 조각 둘이 이어지면 그 사이만 절 안 간격(0.75rem)으로 띄운다
    expect(rule('.demo-block .snippet')).toMatch(/margin-bottom:\s*0/);
    expect(rule('.demo-block .snippet + .snippet')).toMatch(/margin-top:\s*0\.75rem/);
    expect(rule('.demo-controls')).toMatch(/margin-bottom:\s*0\.75rem/);
  });
});
