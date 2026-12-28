// 캔버스 물건 글 줄 나눔 (SPEC-CANVAS-001 design.md §5.1, REQ-CAN-009). 순수 모듈: 폭 재기 함수를 받아 줄 목록을 낸다.
// 규칙: `\n`에서 나눈다. 한 줄이 폭을 넘으면 마지막 공백에서 나누고, 공백이 없으면 글자 단위로 나눈다(한글 포함).
// 줄 수가 maxLines를 넘으면 마지막 들어간 줄 끝에 "…"를 붙이고, "…"까지 폭 안에 들도록 앞 글자를 뺀다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).

/** 넘친 글 끝 표시 */
export const ELLIPSIS = '…';

export interface WrappedText {
  readonly lines: readonly string[];
  /** 줄 수가 모자라 글을 잘랐는가(마지막 줄 끝이 "…") */
  readonly truncated: boolean;
}

/** 한 문단(줄바꿈 없는 글)을 폭 안 줄들로 나눈다 */
function wrapParagraph(
  paragraph: string,
  maxWidth: number,
  advance: (text: string) => number,
  out: string[],
): void {
  const chars = [...paragraph];
  let start = 0;
  while (start < chars.length) {
    let end = start;
    let width = 0;
    let lastSpace = -1;
    while (end < chars.length) {
      const w = advance(chars[end] as string);
      if (width + w > maxWidth && end > start) break;
      if (chars[end] === ' ') lastSpace = end;
      width += w;
      end++;
    }
    if (end < chars.length && lastSpace > start) {
      // 마지막 공백에서 나눈다(공백은 줄 끝에서 버린다)
      out.push(chars.slice(start, lastSpace).join(''));
      start = lastSpace + 1;
      continue;
    }
    out.push(chars.slice(start, end).join(''));
    start = end;
    // 다음 줄 첫머리 공백 하나는 버린다(나눈 자리의 공백)
    if (end < chars.length && chars[start] === ' ') start++;
  }
  if (chars.length === 0) out.push('');
}

/**
 * 글을 폭 maxWidth(월드 px) 안 줄들로 나눈다. maxLines를 넘으면 마지막 줄을 "…"로 끝낸다.
 * advance는 글자열의 진행 폭(그리기와 같은 값, glyph-atlas/instances.ts advanceOf)
 */
export function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  advance: (text: string) => number,
): WrappedText {
  const all: string[] = [];
  for (const paragraph of text.split('\n')) wrapParagraph(paragraph, maxWidth, advance, all);
  if (all.length <= maxLines) return { lines: all, truncated: false };
  const lines = all.slice(0, Math.max(0, maxLines));
  if (lines.length === 0) return { lines, truncated: true };
  const room = maxWidth - advance(ELLIPSIS);
  const last = [...(lines[lines.length - 1] as string)];
  while (last.length > 0 && advance(last.join('')) > room) last.pop();
  lines[lines.length - 1] = `${last.join('').trimEnd()}${ELLIPSIS}`;
  return { lines, truncated: true };
}
