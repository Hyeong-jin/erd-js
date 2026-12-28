// remark 어댑터 (SPEC-UI-001 REQ-UI-017, AC-UI-017, design.md §6.5·D-6, research.md U3, plan.md B-4).
// `unified().use(remarkParse).use(remarkErd).use(remarkRehype)…`. mdast 트리를 직접 순회해 `lang === 'erd'`인 code 노드를
// 노드 종류 `erdBlock`으로 바꾸고 data.hName·hProperties·hChildren을 설정한다. remark-rehype가 이 값으로 자리표시 요소를 만든다
// (원시 HTML 허용 없이):
//   <div class="erd-js-block" data-erd-js="1" data-erd-line="{펜스 시작 줄}"><pre><code class="language-erd">{원문}</code></pre></div>
// 원문은 hast 텍스트 노드로 넣으므로 이스케이프는 rehype-stringify가 한다(문자열을 직접 만들지 않는다).
//
// 노드 종류를 바꾸는 이유(plan.md B-4, M2 확인): design.md §6.5대로 `code` 노드에 hName을 두면 mdast-util-to-hast의 code 처리기가
// data를 안쪽 code 요소에 적용한 뒤 pre로 한 번 더 감싸 `<pre><div …><pre><code>…</code></pre></div></pre>`가 나온다(remark-rehype 11.1.2).
// 처리기가 없는 노드 종류는 기본 처리기가 hName·hProperties·hChildren 그대로 요소를 만든다(원시 HTML 허용 불필요, D-6 유지).
// 대신 이 플러그인 뒤에 remark-stringify로 마크다운을 다시 쓰는 흐름은 erdBlock 노드를 모른다(HTML로 바꾸는 흐름 전용).
// 이 파일은 런타임 import가 없다(unified·remark 관련 패키지를 import하지 않는다, REQ-UI-017). 타입도 구조 타입으로 따로 둔다.

/** 어댑터가 읽고 쓰는 mdast 노드 필드(mdast Node의 부분 집합) */
export interface MdastNodeLike {
  type: string;
  lang?: string | null | undefined;
  value?: string | undefined;
  position?: { readonly start: { readonly line: number } } | undefined;
  // mdast Data는 색인 서명이 없는 인터페이스라 object로 받는다
  data?: object | undefined;
  children?: MdastNodeLike[] | undefined;
}

/** 자리표시 요소의 hast 속성과 자식 */
function placeholderData(node: MdastNodeLike): Record<string, unknown> {
  const hProperties: Record<string, unknown> = { className: ['erd-js-block'], dataErdJs: '1' };
  const line = node.position?.start.line;
  if (line !== undefined) hProperties.dataErdLine = String(line);
  return {
    hName: 'div',
    hProperties,
    hChildren: [
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'code',
            properties: { className: ['language-erd'] },
            // mdast code 값에는 끝 줄바꿈이 없다. code 처리기와 markdown-it 출력처럼 줄바꿈 하나를 붙인다
            children: [{ type: 'text', value: node.value ? `${node.value}\n` : '' }],
          },
        ],
      },
    ],
  };
}

// @MX:WARN: [AUTO] 노드 종류를 code에서 erdBlock으로 바꾼다 — 이 플러그인 뒤의 remark-stringify는 erdBlock을 모른다(HTML로 바꾸는 흐름 전용)
// @MX:REASON: code 노드에 hName을 두면 mdast-util-to-hast가 pre로 한 번 더 감싸 자리표시가 깨진다(plan.md B-4). code로 되돌리면 그 결함이 돌아온다
function visit(node: MdastNodeLike): void {
  if (node.type === 'code' && node.lang === 'erd') {
    node.type = 'erdBlock';
    node.data = { ...node.data, ...placeholderData(node) };
    return;
  }
  for (const child of node.children ?? []) visit(child);
}

// @MX:NOTE: [AUTO] @erd-js/markdown/remark의 공개 진입점(unified 플러그인). 런타임 import 0, optional peer unified ^11(REQ-UI-017)
export function remarkErd(): (tree: MdastNodeLike) => void {
  return visit;
}

export default remarkErd;
