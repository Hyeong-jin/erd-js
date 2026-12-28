// remark 어댑터 시험 (SPEC-UI-001 M2, REQ-UI-017, AC-UI-017, design.md §6.5, research.md U3, plan.md B-4).
// 실제 remark-parse → 어댑터 → remark-rehype → rehype-stringify를 원시 HTML 허용 옵션 없이 돌려 자리표시 요소를 확인한다.
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import remarkErdDefault, { remarkErd, type MdastNodeLike } from '../src/remark.js';

async function render(markdown: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkErd)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(markdown);
  return String(file);
}

describe('remarkErd (remark-rehype 경로, 원시 HTML 허용 없음)', () => {
  it('erd 코드 블록을 markdown-it 어댑터와 같은 모양의 자리표시 요소로 바꾼다', async () => {
    const html = await render('text\n\n```erd\nerd 1\n```\n');
    expect(html).toBe(
      '<p>text</p>\n<div class="erd-js-block" data-erd-js="1" data-erd-line="3"><pre><code class="language-erd">erd 1\n</code></pre></div>',
    );
  });

  it('논리명의 <script>는 이스케이프되어 실행할 수 있는 요소가 없다. 다이어그램 그림도 없다 (AC-UI-017)', async () => {
    const html = await render(
      '# 문서\n\n```erd\nerd 1\ntable member "<script>alert(1)</script>" {\n  id INT [pk]\n}\n```\n',
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&#x3C;script>alert(1)&#x3C;/script>');
    expect(html).toContain('data-erd-line="3"');
    expect(html).not.toMatch(/<svg|<img|<canvas/i);
  });

  it('erd가 아닌 코드 블록과 언어 없는 코드 블록은 그대로다', async () => {
    const html = await render('```js\nlet a;\n```\n\n```\nraw\n```\n');
    expect(html).toBe(
      '<pre><code class="language-js">let a;\n</code></pre>\n<pre><code>raw\n</code></pre>',
    );
  });

  it('목록·인용 안의 erd 블록도 바꾼다', async () => {
    const html = await render('> ```erd\n> erd 1\n> ```\n\n- item\n\n  ```erd\n  erd 1\n  ```\n');
    expect(html.match(/data-erd-js="1"/g)).toHaveLength(2);
    expect(html).toContain('data-erd-line="1"');
    expect(html).toContain('data-erd-line="7"');
    expect(html).not.toMatch(/<pre><div/);
  });

  it('기본 내보내기도 같은 플러그인이다', () => {
    expect(remarkErdDefault).toBe(remarkErd);
  });

  it('위치 정보가 없는 노드는 data-erd-line을 넣지 않고, 값이 없으면 빈 원문이다', () => {
    const tree: MdastNodeLike = { type: 'root', children: [{ type: 'code', lang: 'erd' }] };
    remarkErd()(tree);
    const node = tree.children?.[0];
    expect(node?.type).toBe('erdBlock');
    const data = node?.data as { hProperties: Record<string, unknown>; hChildren: unknown[] };
    expect(data.hProperties).toEqual({ className: ['erd-js-block'], dataErdJs: '1' });
    expect(JSON.stringify(data.hChildren)).toContain('"value":""');
  });
});
