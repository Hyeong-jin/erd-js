// @vitest-environment happy-dom
// 내장 UI 층 차례(2026-12-08 사용자 결정, style.ts @MX:NOTE). 아래 → 위: 캔버스 → 캔버스를 따르는 겹침 → 보기 카드 → 고정 패널
// (속성 패널·툴바 줄·탭 띠) → 잠깐 뜨는 것(툴바 펼침·메뉴·툴팁·[data-erd-pop]). 자리·카드·겹침 층은 기본 z-index auto라(AC-UIH-006)
// 쌓임 맥락이 없고, 스타일 시트의 z-index가 한 맥락에서 비교된다. 스타일 시트 규칙에서 z-index를 읽어 차례를 고정한다
import { afterEach, describe, expect, it } from 'vitest';
import { UI_STYLE_TEXT, UI_TOKENS } from '../../src/ui/style.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const rules = UI_STYLE_TEXT.split('\n');
/** 선택자로 시작하는 규칙의 z-index(바탕 calc(var(--erd-ui-z,0) + n)이면 n) */
const z = (selector: string): number => {
  const rule = rules.find((r) => r.startsWith(`${selector}{`));
  expect(rule, selector).toBeDefined();
  const m = /[{;]z-index:(?:calc\(var\(--erd-ui-z,0\) \+ (\d+)\)|(\d+))/.exec(rule ?? '');
  expect(m, `${selector} z-index`).not.toBeNull();
  return Number(m?.[1] ?? m?.[2]);
};
const positioned = (selector: string): boolean => {
  const rule = rules.find((r) => r.startsWith(`${selector}{`)) ?? '';
  return /[{;]position:(relative|absolute)/.test(rule);
};

describe('내장 UI 층 차례', () => {
  const OVERLAY = ['[data-erd-type-list]', '[data-erd-part="inlineEditor"] [role="alert"]'];
  const CARD = ['[data-erd-view-card]>*'];
  const PANEL = ['[data-erd-part="inspector"]', '[data-erd-area-strip]'];
  const POPUP = [
    '[data-erd-part="toolbar"]',
    '[data-erd-part="importExportMenu"]',
    '[data-erd-part="tooltip"]',
    '[data-erd-pop]',
  ];

  it('겹침 1 < 보기 카드 2 < 고정 패널 3 < 잠깐 뜨는 것 4 이고, 모두 위치 지정 요소다(z-index가 듣는다)', () => {
    const levels = [OVERLAY, CARD, PANEL, POPUP].map((group) => group.map(z));
    expect(levels).toEqual([[1, 1], [2], [3, 3], [4, 4, 4, 4]]);
    for (const selector of [...OVERLAY, ...CARD, ...PANEL, ...POPUP]) {
      expect(positioned(selector), selector).toBe(true);
    }
  });

  it('캔버스를 따르는 겹침(추가 줄·컬럼 도구·손잡이·입력칸)은 z-index가 없다(auto, 카드·패널 아래)', () => {
    for (const selector of [
      '[data-erd-add-row],[data-erd-virtual-cell]',
      '[data-erd-column-tools]',
      '[data-erd-part] button[data-erd-column-handle]',
    ]) {
      const rule = rules.find((r) => r.startsWith(`${selector}{`)) ?? '';
      expect(rule, selector).not.toBe('');
      expect(rule, selector).not.toContain('z-index');
    }
  });

  it('자리·보기 카드·겹침 층·인라인 편집기 자리는 쌓임 맥락을 만들지 않는다(기본 auto)', () => {
    const k = mountKit();
    kits.push(k);
    const inline = (el: Element | null | undefined) =>
      (el as HTMLElement | null)?.style.getPropertyValue('z-index').replace(/\s+/g, '') ?? '';
    for (const part of ['toolbar', 'inspector'] as const) {
      expect(inline(k.root.querySelector(`[data-erd-slot="${part}"]`)), part).toBe(
        'var(--erd-ui-z,auto)',
      );
    }
    expect(inline(k.root.querySelector('[data-erd-view-card]'))).toBe('var(--erd-ui-z,auto)');
    expect(inline(k.root.querySelector('[data-erd-layer="overlay"]'))).toBe('var(--erd-ui-z,auto)');
    expect(inline(k.root.querySelector('[data-erd-slot="inlineEditor"]'))).toBe('');
    // 아래 탭 띠는 인라인 쌓임 없이 스타일 시트 차례(고정 패널 3)를 따른다
    const strip = k.root.querySelector<HTMLElement>('[data-erd-area-strip]');
    expect(strip).not.toBeNull();
    expect(inline(strip)).toBe('');
  });
});

describe('아래 탭 띠 글자 (2026-12-08)', () => {
  it('탭·이름 바꾸기 입력칸은 높이 32·줄 높이 32로 글자가 세로 가운데이고, 말줄임은 그대로다', () => {
    const rule =
      rules.find((r) =>
        r.startsWith(
          '[data-erd-area-strip] [role="tab"],[data-erd-area-strip] [role="tablist"] input{',
        ),
      ) ?? '';
    for (const decl of [
      'height:32px',
      'line-height:32px',
      'overflow:hidden',
      'text-overflow:ellipsis',
      'white-space:nowrap',
    ]) {
      expect(rule, decl).toContain(decl);
    }
  });

  it('띠는 왼쪽 8 안쪽 여백으로 첫 탭이 루트의 둥근 왼쪽 아래 모서리에 잘리지 않는다. 높이 32는 그대로', () => {
    const rule = rules.find((r) => r.startsWith('[data-erd-area-strip]{')) ?? '';
    expect(rule).toContain('padding-left:8px');
    expect(rule).toContain('height:32px');
  });
});

describe('미니맵 색 (2026-12-08)', () => {
  it('손잡이 무늬는 옅은 회색 토큰, 렌즈는 파란 토큰, 지도 틀은 바탕색 35% 베일이다', () => {
    expect(UI_STYLE_TEXT).toContain('background:var(--erd-ui-minimap-grip)}');
    expect(UI_STYLE_TEXT).toContain('box-shadow:inset 0 0 0 2px var(--erd-ui-minimap-lens)');
    const frame = rules.find((r) => r.startsWith('[data-erd-part="minimap"]{')) ?? '';
    expect(frame).toContain('background:var(--erd-ui-minimap-veil)');
    expect(UI_TOKENS.light['ui-minimap-veil']).toBe('rgba(255,255,255,.35)');
    // 어두운 베일은 어두운 바탕 #1A2027의 35%
    expect(UI_TOKENS.dark.bg).toBe('#1A2027');
    expect(UI_TOKENS.dark['ui-minimap-veil']).toBe('rgba(26,32,39,.35)');
  });
});
