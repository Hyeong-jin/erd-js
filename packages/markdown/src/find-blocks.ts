// 블록 찾기 (SPEC-UI-001 design.md §6.1, REQ-UI-014).
// root 아래의 자리표시 요소(`[data-erd-js]`, 어댑터 출력)와 일반 코드 블록(`pre > code.language-erd`)을 문서 순서로 찾는다.
// 자리표시 요소 안의 `pre > code`는 따로 세지 않는다. 이미 처리한 블록(RENDERED_ATTR)은 건너뛴다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(Node import 안전).

/** 이미 처리한 블록 요소에 남기는 표시 속성(renderErdBlocks를 두 번 불러도 다시 바꾸지 않는다) */
export const RENDERED_ATTR = 'data-erd-js-rendered';

/** 찾은 블록 하나 */
export interface FoundBlock {
  /** 블록 요소: 자리표시 요소(`[data-erd-js]`) 또는 일반 코드 블록의 `pre` */
  readonly element: HTMLElement;
  /** 원문 코드 블록(`pre`). 에디터 자리를 만들 때 숨기고, 되돌릴 때 다시 보인다 */
  readonly source: HTMLElement;
  /** 블록 원문 */
  readonly text: string;
  /** 자리표시 요소의 `data-erd-line`(원본 마크다운에서 펜스가 시작하는 줄, 1부터). 일반 코드 블록은 undefined */
  readonly line: number | undefined;
}

/** `data-erd-line` 값을 양의 정수로 읽는다. 아니면 undefined */
function parseLine(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  const line = Number(value.trim());
  return line > 0 ? line : undefined;
}

// @MX:ANCHOR: [AUTO] 블록 찾기 계약(design.md §6.1) — 자리표시 요소와 일반 코드 블록을 문서 순서로, 처리한 블록(RENDERED_ATTR)은 빼고 돌려준다
// @MX:REASON: renderErdBlocks가 이 결과로 엔진 풀 순서를 정하고, 패키지 진입점이 다시 내보낸다. 두 어댑터의 출력 모양(data-erd-js, data-erd-line)을 바꾸면 여기와 함께 바꿔야 한다
export function findErdBlocks(root: ParentNode): FoundBlock[] {
  const found: FoundBlock[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-erd-js], pre > code.language-erd')) {
    if (el.hasAttribute('data-erd-js')) {
      if (el.hasAttribute(RENDERED_ATTR)) continue;
      const source = el.querySelector<HTMLElement>('pre') ?? el;
      found.push({
        element: el,
        source,
        text: source.textContent ?? '',
        line: parseLine(el.getAttribute('data-erd-line')),
      });
      continue;
    }
    // 일반 코드 블록: 자리표시 요소 안이면 그 요소가 맡는다
    const pre = el.parentElement as HTMLElement;
    if (pre.closest('[data-erd-js]') !== null || pre.hasAttribute(RENDERED_ATTR)) continue;
    found.push({ element: pre, source: pre, text: el.textContent ?? '', line: undefined });
  }
  return found;
}
