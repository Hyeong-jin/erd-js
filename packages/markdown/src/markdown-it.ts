// markdown-it 어댑터 (SPEC-UI-001 REQ-UI-017, AC-UI-017, design.md §6.5).
// `md.use(markdownItErd)`. fence 렌더 규칙을 감싸 정보 문자열의 첫 낱말이 `erd`인 펜스만 자리표시 요소로 바꾼다:
//   <div class="erd-js-block" data-erd-js="1" data-erd-line="{펜스 시작 줄, 1부터}"><pre><code class="language-erd">{이스케이프 원문}</code></pre></div>
// 서버에서 다이어그램을 그리지 않는다. 브라우저에서 renderErdBlocks가 이 요소를 에디터로 바꾼다.
// 이 파일은 런타임 import가 없다(markdown-it도 import하지 않는다, REQ-UI-017). 타입도 구조 타입으로 따로 둔다.

/** 어댑터가 읽는 펜스 토큰 필드(markdown-it Token의 부분 집합) */
export interface MarkdownItFenceToken {
  readonly info: string;
  readonly content: string;
  /** [시작 줄, 끝 줄], 0부터 */
  readonly map: [number, number] | null;
}

export type MarkdownItRenderRule = (
  tokens: MarkdownItFenceToken[],
  idx: number,
  options: unknown,
  env: unknown,
  self: unknown,
) => string;

/** 어댑터가 쓰는 markdown-it 인스턴스 필드(MarkdownIt의 부분 집합) */
export interface MarkdownItLike {
  readonly renderer: { readonly rules: { fence?: MarkdownItRenderRule | undefined } };
}

// @MX:WARN: [AUTO] 서버 출력은 문자열이다 — 원문을 이 이스케이프 없이 넣으면 마크다운 원문이 HTML로 실행된다
// @MX:REASON: 블록 원문은 신뢰할 수 없는 입력이다(spec.md §4 입력 신뢰). & < > " ' 다섯 글자를 모두 바꿔 요소·속성 어디에 놓여도 안전하게 한다
const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);

/** 정보 문자열의 첫 낱말이 erd인가 */
const isErd = (info: string): boolean => info.trim().split(/\s+/, 1)[0] === 'erd';

// @MX:ANCHOR: [AUTO] @erd-js/markdown/markdown-it의 공개 진입점 — fence 규칙을 감싸 erd 블록만 자리표시 요소로 바꾸고 나머지는 원래 규칙에 넘긴다
// @MX:REASON: 출력 모양(div.erd-js-block[data-erd-js][data-erd-line] > pre > code.language-erd)은 findErdBlocks와 remark 어댑터 출력이 함께 지키는 계약이다(AC-UI-017). 단위 시험·E2E 사이트·check-dist가 이 함수를 부른다
export function markdownItErd(md: MarkdownItLike): void {
  const rules = md.renderer.rules;
  const fallback = rules.fence;
  rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (!token || !isErd(token.info)) {
      return fallback ? fallback(tokens, idx, options, env, self) : '';
    }
    const line = token.map ? ` data-erd-line="${token.map[0] + 1}"` : '';
    return `<div class="erd-js-block" data-erd-js="1"${line}><pre><code class="language-erd">${escapeHtml(token.content)}</code></pre></div>\n`;
  };
}

export default markdownItErd;
