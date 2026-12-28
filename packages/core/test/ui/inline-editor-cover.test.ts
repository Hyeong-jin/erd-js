// @vitest-environment happy-dom
// SPEC-UI-001 인라인 편집기 가림 결함 재현 (사용자 보고: 입력칸 위·아래로 캔버스의 원래 이름 글자가 비쳐 겹쳐 보인다).
// 사용자 결정 "넓혀서 가리기": 입력칸은 이름 사각형보다 사방으로 넓고, 불투명 바탕(var(--erd-bg))과 focus 색 1px 테두리를 가진다.
// 글자 크기는 이름 사각형 높이 그대로이고, 입력한 글자는 캔버스 글자가 있던 자리(사각형 왼쪽·세로 가운데)에서 시작한다.
import { afterEach, describe, expect, it } from 'vitest';
import type { ScreenRect } from '../../src/editor/types.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

/** 인라인 편집기 입력칸 규칙의 선언(속성 → 값) */
function inlineInputRule(): Map<string, string> {
  const line = UI_STYLE_TEXT.split('\n').find((l) =>
    l.startsWith('[data-erd-part="inlineEditor"] input{'),
  );
  if (!line) throw new Error('inline editor input rule not found');
  const body = line.slice(line.indexOf('{') + 1, line.lastIndexOf('}'));
  const out = new Map<string, string>();
  for (const decl of body.split(';')) {
    const at = decl.indexOf(':');
    if (at > 0) out.set(decl.slice(0, at).trim(), decl.slice(at + 1).trim());
  }
  return out;
}

const px = (value: string | undefined): number => Number.parseFloat(value ?? '');

/** 이름 사각형 위에 입력칸을 연다 */
function openOver(rect: ScreenRect, theme?: 'dark'): { k: Kit; input: HTMLInputElement } {
  const k = mountKit();
  kits.push(k);
  if (theme) k.editor.setTheme(theme);
  k.nameRects.set('member', rect);
  k.select(['member']);
  k.host.dispatchEvent(
    new MouseEvent('dblclick', {
      bubbles: true,
      clientX: rect.x + rect.width / 2,
      clientY: rect.y + rect.height / 2,
    }),
  );
  const input = k.part('inlineEditor').querySelector('input');
  if (!input) throw new Error('inline editor did not open');
  return { k, input };
}

describe('인라인 편집기는 원래 캔버스 이름 글자를 가린다', () => {
  it('입력칸 테두리는 focus 색 1px, 바탕은 불투명한 부품 바탕(var(--erd-bg))이다', () => {
    const rule = inlineInputRule();
    expect(rule.get('border')).toBe('1px solid var(--erd-focus)');
    expect(rule.get('background')).toBe('var(--erd-bg)');
    expect(rule.get('box-sizing')).toBe('border-box');
    // M4 접근성: 초점 표시 규칙은 그대로 남는다
    expect(UI_STYLE_TEXT).toContain(
      '[data-erd-part] :focus-visible{outline:2px solid var(--erd-focus);outline-offset:2px}',
    );
  });

  for (const rect of [
    { x: 30, y: 40, width: 50, height: 13 },
    { x: 120.5, y: 64.25, width: 37.75, height: 6 },
    { x: 200, y: 300, width: 160, height: 26 },
  ]) {
    it(`이름 사각형 ${JSON.stringify(rect)}을 사방 2px 이상 여유로 감싼다`, () => {
      const { input } = openOver(rect);
      const left = px(input.style.left);
      const top = px(input.style.top);
      const width = px(input.style.width);
      const height = px(input.style.height);
      expect(rect.x - left).toBeGreaterThanOrEqual(2);
      expect(rect.y - top).toBeGreaterThanOrEqual(2);
      expect(left + width - (rect.x + rect.width)).toBeGreaterThanOrEqual(2);
      expect(top + height - (rect.y + rect.height)).toBeGreaterThanOrEqual(2);
    });

    it(`사각형 ${JSON.stringify(rect)}: 글자 크기는 사각형 높이, 입력 글자는 캔버스 글자 자리에서 시작한다`, () => {
      const { input } = openOver(rect);
      const border = px(inlineInputRule().get('border'));
      expect(input.style.fontSize).toBe(`${rect.height}px`);
      expect(input.style.lineHeight).toBe(`${rect.height}px`);
      // 내용 상자(테두리·안쪽 여백 안)의 왼쪽 위가 이름 사각형의 왼쪽 위와 같다
      expect(px(input.style.left) + border + px(input.style.paddingLeft)).toBeCloseTo(rect.x, 5);
      expect(px(input.style.top) + border + px(input.style.paddingTop)).toBeCloseTo(rect.y, 5);
      // 위·아래 여백이 같아 글자가 세로 가운데에 온다
      expect(input.style.paddingBottom).toBe(input.style.paddingTop);
    });
  }

  it('어두운 테마면 입력칸도 어두운 토큰(data-erd-theme="dark")을 쓴다', () => {
    const { k } = openOver({ x: 30, y: 40, width: 50, height: 13 }, 'dark');
    expect(k.part('inlineEditor').dataset.erdTheme).toBe('dark');
  });
});
