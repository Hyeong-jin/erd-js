// activate 반환값 조립 (SPEC-MDVIEW-001 REQ-MDV-018, design.md §7.1, 결정 D9).
// 내장 마크다운 확장은 우리 확장의 activate()를 직접 불러 돌려받은 extendMarkdownIt로 markdown-it 플러그인을 단다. 그래서 모든 확장
// 모드(운영 1, 개발 2, 시험 3)에서 같은 객체를 돌려준다. 이 확장에는 시험 도우미가 없다(ERD 편집기의 시험 도우미는 erd-js-vscode에 있다).
// vscode를 import하지 않는다. src/host/extension.ts는 이 함수를 부르기만 한다.
// markdown-it 어댑터는 런타임 import가 없어 확장 호스트(Node)에서 안전하다.
// mermaid 펜스의 erDiagram 글은 erd 글로 바꿔 같은 자리표시 요소로 그린다(SPEC-MERMAID-001 REQ-MMD-015~020, design.md §11.1).
import {
  markdownItErd,
  type MarkdownItFenceToken,
  type MarkdownItLike,
} from '@erd-js/markdown/markdown-it';
import { convertMermaidFence } from './mermaid-fence';

/** activate가 돌려주는 객체 */
export interface MarkdownExtensionApi {
  /** 내장 마크다운 확장이 부른다: erd 펜스를 자리표시 요소로 바꾸는 플러그인을 달고 같은 인스턴스를 돌려준다 */
  extendMarkdownIt<M extends MarkdownItLike>(md: M): M;
}

/** 정보 문자열의 첫 낱말이 정확히 mermaid인가(`::: mermaid` 컨테이너는 fence 토큰이 아니라 여기 오지 않는다) */
const isMermaid = (info: string): boolean => info.trim().split(/\s+/, 1)[0] === 'mermaid';

// @MX:WARN: [AUTO] fence 규칙 감싸기 — 넘김 경로는 원래 인자(tokens, idx, options, env, self)를 그대로 inner에 넘겨야 한다
// @MX:REASON: erDiagram이 아닌 펜스의 출력이 erd-js가 없을 때와 바이트로 같아야 한다(REQ-MMD-016·017). 내장 Mermaid는
// md.options.highlight를 감싸므로 그 경로를 건드리지 않는다. 원래 토큰·배열을 고치면 같은 토큰을 다시 보는 다른 플러그인이 바뀐 값을 본다(DD16)
/** markdownItErd가 단 fence 규칙(inner)을 감싸 mermaid 펜스의 erDiagram 글만 erd 펜스로 바꿔 넘긴다 */
function wrapMermaidFence(md: MarkdownItLike): void {
  const rules = md.renderer.rules;
  const inner = rules.fence;
  if (!inner) return;
  rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (!token || !isMermaid(token.info)) return inner(tokens, idx, options, env, self);
    const erd = convertMermaidFence(token.content);
    if (erd === undefined) return inner(tokens, idx, options, env, self);
    // 얕은 사본의 그 자리에만 새 토큰을 둔다. 원래 토큰과 원래 배열은 그대로다
    const replaced: MarkdownItFenceToken = { info: 'erd', content: erd, map: token.map };
    const copy = tokens.slice();
    copy[idx] = replaced;
    return inner(copy, idx, options, env, self);
  };
}

/** activate가 돌려줄 객체(확장 모드와 상관없이 같다) */
export function markdownExtensionApi(): MarkdownExtensionApi {
  return {
    extendMarkdownIt(md) {
      markdownItErd(md);
      wrapMermaidFence(md);
      return md;
    },
  };
}
