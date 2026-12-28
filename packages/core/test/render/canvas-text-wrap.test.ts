// 캔버스 물건 글 줄 나눔과 말줄임 (SPEC-CANVAS-001 REQ-CAN-009, design.md §5.1, AC-CAN-009).
// 메모는 글 칸 폭 안에서 나누고 칸 높이를 넘는 줄은 버리며 마지막 줄을 "…"로 끝낸다. 글자 물건은 말줄임 없이 글에 맞춰 늘어난다.
import { describe, expect, it } from 'vitest';
import type { CanvasBoxObject } from '../../src/model/types.js';
import {
  CANVAS_LINE_HEIGHT,
  NOTE_PADDING,
  textBox,
} from '../../src/render/render-data/canvas-objects.js';
import { ELLIPSIS, wrapText } from '../../src/render/render-data/canvas-text.js';

const SIZE = 14;
/** 그리기와 같은 꼴의 진행 폭 대역: 한글·"…"은 글 크기, 그 밖은 절반 */
const advance = (text: string): number =>
  [...text].reduce((sum, ch) => sum + (/[가-힣…]/.test(ch) ? SIZE : SIZE / 2), 0);
const TEXT = '가나다라마바사아자차카타파하 하나둘셋\n둘째 줄\n셋째 줄\n넷째 줄';
const lineHeight = SIZE * CANVAS_LINE_HEIGHT;

describe('AC-CAN-009 줄 나눔과 말줄임', () => {
  const memo: CanvasBoxObject = {
    id: 'm',
    kind: 'note',
    x: 0,
    y: 0,
    w: 120,
    h: 60,
    text: TEXT,
    fontSize: SIZE,
  };
  const box = textBox(memo, 60);
  const maxLines = Math.floor(box.h / lineHeight);
  const memoLines = wrapText(TEXT, box.w, maxLines, advance);

  it('AC-CAN-009 (1) 메모의 각 줄 진행 폭이 120 − 2 × 안쪽 여백 이하다', () => {
    expect(box.w).toBe(120 - 2 * NOTE_PADDING);
    for (const line of memoLines.lines)
      expect(advance(line)).toBeLessThanOrEqual(120 - 2 * NOTE_PADDING);
  });

  it('AC-CAN-009 (2) 줄 수 × 줄 높이 ≤ 60 − 2 × 안쪽 여백이고 마지막 줄이 "…"로 끝난다', () => {
    expect(memoLines.lines.length * lineHeight).toBeLessThanOrEqual(60 - 2 * NOTE_PADDING);
    expect(memoLines.truncated).toBe(true);
    expect(memoLines.lines[memoLines.lines.length - 1]?.endsWith(ELLIPSIS)).toBe(true);
  });

  it('AC-CAN-009 (3) 글자 물건은 말줄임이 없고 줄마다 폭 안이다', () => {
    const all = wrapText(TEXT, 120, Infinity, advance);
    expect(all.truncated).toBe(false);
    expect(all.lines.some((l) => l.includes(ELLIPSIS))).toBe(false);
    expect(all.lines.length).toBeGreaterThan(4);
    for (const line of all.lines) expect(advance(line)).toBeLessThanOrEqual(120);
  });

  it('공백이 있으면 마지막 공백에서, 없으면 글자 단위로 나누고 나눈 자리 공백은 버린다', () => {
    expect(wrapText('abc defgh', 40, 9, advance).lines).toEqual(['abc', 'defgh']);
    expect(wrapText('가나다라', SIZE * 2, 9, advance).lines).toEqual(['가나', '다라']);
    expect(wrapText('', 100, 9, advance).lines).toEqual(['']);
    expect(wrapText('a\n\nb', 100, 9, advance).lines).toEqual(['a', '', 'b']);
  });

  it('줄이 하나도 들어가지 않으면 빈 목록이고 잘렸다고 알린다', () => {
    expect(wrapText('abc', 100, 0, advance)).toEqual({ lines: [], truncated: true });
  });

  it('도형 모양마다 글 칸이 다르고 세로 가운데다', () => {
    const shape = (s: NonNullable<CanvasBoxObject['shape']>): CanvasBoxObject => ({
      id: 's',
      kind: 'shape',
      shape: s,
      x: 0,
      y: 0,
      w: 100,
      h: 100,
    });
    expect(textBox(shape('ellipse'), 100)).toMatchObject({ w: 71, middle: true });
    expect(textBox(shape('diamond'), 100)).toMatchObject({ x: 25, w: 50, middle: true });
    expect(textBox(shape('cylinder'), 100).y).toBeGreaterThan(textBox(shape('rect'), 100).y);
    expect(textBox(memo, 60).middle).toBe(false);
  });
});
