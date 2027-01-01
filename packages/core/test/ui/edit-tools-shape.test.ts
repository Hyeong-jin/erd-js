// @vitest-environment happy-dom
// SPEC-CANVAS-001 아래 편집 도구 막대 도형 고르기(2026-12-09 사용자 요청): 모양 고르기는 아이콘 단추 다섯의 한 줄이고,
// 도형 단추는 지금 고른 모양의 아이콘과 이름("도형: 둥근 사각형")을 보인다.
import { afterEach, describe, expect, it } from 'vitest';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const setup = () => {
  const k = mountKit();
  kits.push(k);
  const bar = k.part('editTools');
  const shape = bar.querySelector<HTMLButtonElement>(
    '[data-erd-tool="shape"]',
  ) as HTMLButtonElement;
  const menu = bar.querySelector<HTMLElement>('[data-erd-shape-menu]') as HTMLElement;
  const items = [...menu.querySelectorAll<HTMLButtonElement>('button')];
  return { k, shape, menu, items };
};
const iconOf = (node: Element): string | null =>
  node.querySelector('svg[data-erd-icon]')?.getAttribute('data-erd-icon') ?? null;
const key = (target: Element, k: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

describe('도형 고르기 — 아이콘 단추 한 줄', () => {
  it('모양 다섯이 아이콘 단추이고 이름은 aria-label·title, 글자는 없다', () => {
    const { items, menu } = setup();
    expect(menu.getAttribute('aria-orientation')).toBe('horizontal');
    expect(items.map((b) => b.dataset.shape)).toEqual([
      'rect',
      'rounded',
      'ellipse',
      'diamond',
      'cylinder',
    ]);
    expect(items.map(iconOf)).toEqual([
      'shape-rect',
      'shape-rounded',
      'shape-ellipse',
      'shape-diamond',
      'shape-cylinder',
    ]);
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual([
      '사각형',
      '둥근 사각형',
      '타원',
      '마름모',
      '원통',
    ]);
    for (const b of items) {
      expect(b.title).toBe(b.getAttribute('aria-label'));
      expect(b.textContent).toBe('');
    }
  });

  it('한 줄 배치 규칙이 공통 팝업 규칙([data-erd-pop] 세로 줄·최소 폭 180)보다 구체적이다(개발 앱에서 세로로 쌓이던 것 고침)', () => {
    const { menu } = setup();
    expect(menu.hasAttribute('data-erd-pop')).toBe(true);
    const rule =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-shape-menu\]\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('flex-direction:row');
    expect(rule).toContain('min-width:0');
    expect(rule).toContain('width:max-content');
    const button =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-shape-menu\] button\{([^}]*)\}/)?.[1] ?? '';
    expect(button).toContain('width:28px');
    expect(button).toContain('height:28px');
    // 숨김 규칙이 한 줄 규칙보다 뒤에 있어 같은 구체성에서 이긴다
    expect(UI_STYLE_TEXT.indexOf('[data-erd-pop][hidden]')).toBeGreaterThan(
      UI_STYLE_TEXT.indexOf('[data-erd-pop][data-erd-shape-menu]{'),
    );
  });

  it('도형 단추는 처음 사각형 아이콘과 "도형: 사각형", 고르면 곧바로 그 모양 아이콘·이름·눌림 표시로 바뀌고 초점이 돌아온다', () => {
    const { shape, menu, items } = setup();
    expect(iconOf(shape)).toBe('shape-rect');
    expect(shape.getAttribute('aria-label')).toBe('도형: 사각형');
    expect(shape.title.startsWith('도형: 사각형')).toBe(true);
    expect(shape.querySelector('[data-erd-shape-arrow]')).not.toBeNull();
    shape
      .querySelector<SVGElement>('[data-erd-shape-arrow]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menu.hidden).toBe(false);
    items[1]?.click();
    expect(menu.hidden).toBe(true);
    expect(iconOf(shape)).toBe('shape-rounded');
    expect(shape.getAttribute('aria-label')).toBe('도형: 둥근 사각형');
    expect(shape.title.startsWith('도형: 둥근 사각형')).toBe(true);
    expect(shape.querySelector('[data-erd-shape-arrow]')).not.toBeNull();
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(shape);
  });

  it('방향키(좌우)로 돌고 Escape는 닫고 도형 단추로 초점', () => {
    const { shape, menu, items } = setup();
    shape.focus();
    key(shape, 'ArrowDown');
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(items[0]);
    key(items[0] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(items[1]);
    key(items[1] as HTMLElement, 'ArrowLeft');
    key(items[0] as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(items[4]);
    key(items[4] as HTMLElement, 'Escape');
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(shape);
  });
});
