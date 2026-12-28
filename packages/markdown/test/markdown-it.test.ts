// markdown-it 어댑터 시험 (SPEC-UI-001 M2, REQ-UI-017, AC-UI-017, design.md §6.5). Node에서 실제 markdown-it로 HTML을 만든다.
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import markdownItErdDefault, {
  markdownItErd,
  type MarkdownItFenceToken,
  type MarkdownItLike,
} from '../src/markdown-it.js';

const md = () => {
  const m = new MarkdownIt();
  m.use(markdownItErd);
  return m;
};

const SCRIPT_DOC = [
  '# 문서',
  '',
  '```erd',
  'erd 1',
  'table member "<script>alert(1)</script>" {',
  '  id INT [pk]',
  '}',
  '```',
  '',
].join('\n');

describe('markdownItErd', () => {
  it('erd 펜스를 자리표시 요소로 바꾸고 data-erd-line에 펜스가 시작하는 줄(1부터)을 넣는다', () => {
    const html = md().render('text\n\n```erd\nerd 1\n```\n');
    expect(html).toBe(
      '<p>text</p>\n<div class="erd-js-block" data-erd-js="1" data-erd-line="3"><pre><code class="language-erd">erd 1\n</code></pre></div>\n',
    );
  });

  it('원문의 & < > " \' 를 HTML 이스케이프한다', () => {
    const html = md().render('```erd\na & b < c > d " e \' f\n```\n');
    expect(html).toContain(
      '<code class="language-erd">a &amp; b &lt; c &gt; d &quot; e &#39; f\n</code>',
    );
  });

  it('논리명의 <script>는 실행할 수 있는 요소가 되지 않는다. 다이어그램 그림(SVG·이미지)도 만들지 않는다 (AC-UI-017)', () => {
    const html = md().render(SCRIPT_DOC);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('data-erd-line="3"');
    expect(html).not.toMatch(/<svg|<img|<canvas/i);
  });

  it('erd가 아닌 펜스와 정보 문자열이 없는 펜스는 원래 규칙대로 그린다', () => {
    const plain = new MarkdownIt();
    const src = '```js\nlet a = 1 < 2;\n```\n\n```\nraw\n```\n\n```erdx\ny\n```\n';
    expect(md().render(src)).toBe(plain.render(src));
  });

  it('정보 문자열의 첫 낱말만 본다(뒤에 속성이 붙어도 erd 블록)', () => {
    expect(md().render('```erd title="x"\nerd 1\n```\n')).toContain('data-erd-js="1"');
  });

  it('기본 내보내기도 같은 플러그인이다', () => {
    expect(markdownItErdDefault).toBe(markdownItErd);
  });

  it('토큰에 줄 정보(map)가 없으면 data-erd-line을 넣지 않는다', () => {
    const fake: { renderer: { rules: MarkdownItLike['renderer']['rules'] } } = {
      renderer: { rules: { fence: () => 'fallback' } },
    };
    markdownItErd(fake);
    const token: MarkdownItFenceToken = { info: 'erd', content: 'x', map: null };
    expect(fake.renderer.rules.fence?.([token], 0, {}, {}, {})).toBe(
      '<div class="erd-js-block" data-erd-js="1"><pre><code class="language-erd">x</code></pre></div>\n',
    );
    const other: MarkdownItFenceToken = { info: 'sql', content: 'x', map: [0, 2] };
    expect(fake.renderer.rules.fence?.([other], 0, {}, {}, {})).toBe('fallback');
  });

  it('원래 fence 규칙이 없으면 erd가 아닌 펜스는 빈 문자열이다', () => {
    const fake: { renderer: { rules: MarkdownItLike['renderer']['rules'] } } = {
      renderer: { rules: {} },
    };
    markdownItErd(fake);
    const other: MarkdownItFenceToken = { info: 'sql', content: 'x', map: [0, 2] };
    expect(fake.renderer.rules.fence?.([other], 0, {}, {}, {})).toBe('');
  });
});
