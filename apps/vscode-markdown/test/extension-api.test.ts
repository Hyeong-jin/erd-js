// activate 반환값 조립 시험 (SPEC-MDVIEW-001 AC-MDV-017 단위 부분, REQ-MDV-018, design.md §7.1).
// extendMarkdownIt가 erd 펜스를 자리표시 요소로 바꾸고 다른 펜스는 그대로 두며, 반환 객체에는 그 함수 하나만 있다
// (확장 모드와 상관없다. ERD 편집기의 시험 도우미는 erd-js-vscode 확장에 있다).
import { markdownItErd } from '@erd-js/markdown/markdown-it';
import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { markdownExtensionApi } from '../src/logic/extension-api.ts';
import { convertMermaidFence } from '../src/logic/mermaid-fence.ts';

const SOURCE = '```erd\nerd 1\ntable a {\n}\n```\n\n```js\nconst x = 1;\n```\n';

describe('markdownExtensionApi (AC-MDV-017)', () => {
  it('returns extendMarkdownIt that registers the erd plugin and returns the same instance', () => {
    const api = markdownExtensionApi();
    expect(Object.keys(api)).toEqual(['extendMarkdownIt']);
    const md = new MarkdownIt();
    expect(api.extendMarkdownIt(md)).toBe(md);
    const html = md.render(SOURCE);
    expect(html).toContain('<div class="erd-js-block" data-erd-js="1" data-erd-line="1">');
    expect(html).toContain('class="language-erd"');
    // 다른 펜스는 원래 규칙 그대로
    expect(html).toContain('<pre><code class="language-js">');
  });

  it('returns a fresh object on every call', () => {
    expect(markdownExtensionApi()).not.toBe(markdownExtensionApi());
  });
});

// ---- mermaid erDiagram 펜스 (SPEC-MERMAID-001 AC-MMD-015·016·020, design.md §11.1, DD16) ----

/** extendMarkdownIt를 단 인스턴스 */
const extended = (md: MarkdownItInstance = new MarkdownIt()): MarkdownItInstance =>
  markdownExtensionApi().extendMarkdownIt(md);

/** 내장 Mermaid 플러그인처럼 md.options.highlight를 감싸 mermaid 언어를 <pre class="mermaid">로 바꾸는 가짜 플러그인 H */
function fakeMermaidHighlight(md: MarkdownItInstance): MarkdownItInstance {
  const original = md.options.highlight;
  md.options.highlight = (str, lang, attrs) =>
    lang === 'mermaid'
      ? `<pre class="mermaid">${md.utils.escapeHtml(str)}</pre>`
      : original
        ? original(str, lang, attrs)
        : '';
  return md;
}

/** markdown-it-container처럼 `::: mermaid` … `:::`를 블록 하나로 읽어 <div class="mermaid">로 그리는 가짜 플러그인 */
function fakeMermaidContainer(md: MarkdownItInstance): MarkdownItInstance {
  md.block.ruler.before('fence', 'mermaid_container', (state, startLine, endLine, silent) => {
    const lineText = (line: number): string =>
      state.src.slice((state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0), state.eMarks[line]);
    if (lineText(startLine).trim() !== '::: mermaid') return false;
    if (silent) return true;
    let line = startLine + 1;
    const body: string[] = [];
    while (line < endLine && lineText(line).trim() !== ':::') {
      body.push(lineText(line));
      line++;
    }
    const token = state.push('mermaid_container', 'div', 0);
    token.content = `${body.join('\n')}\n`;
    token.map = [startLine, line + 1];
    state.line = line + 1;
    return true;
  });
  md.renderer.rules['mermaid_container'] = (tokens, idx) =>
    `<div class="mermaid">${md.utils.escapeHtml(tokens[idx]?.content ?? '')}</div>\n`;
  return md;
}

/** erd 펜스의 출력 조각(자리표시 요소 또는 기본 렌더러의 코드 블록)을 뺀 나머지 */
const withoutErd = (html: string): string =>
  html
    .replace(/<div class="erd-js-block"[\s\S]*?<\/div>\n/g, '')
    .replace(/<pre><code class="language-erd">[\s\S]*?<\/code><\/pre>\n/g, '');

const ER_BODY =
  'erDiagram\n    CUSTOMER ||--o{ ORDER : places\n    CUSTOMER {\n        int id PK\n    }\n';
const PARAGRAPH = '단락 첫 줄\n단락 둘째 줄\n';

describe('extendMarkdownIt turns an erDiagram mermaid fence into the erd placeholder (AC-MMD-015)', () => {
  const fences: readonly (readonly [string, string, string])[] = [
    ['backtick fence', '```', ER_BODY],
    ['tilde fence', '~~~', ER_BODY],
    [
      'front matter and a comment before the header',
      '```',
      `---\ntitle: x\n---\n%% 주석\n${ER_BODY}`,
    ],
    [
      'an entity named with an HTML payload',
      '```',
      'erDiagram\n    "<img src=x onerror=alert(1)>" {\n        int id PK\n    }\n',
    ],
  ];

  it.each(fences)('%s renders byte-equal to the converted erd fence', (_name, marker, body) => {
    const erd = convertMermaidFence(body);
    expect(erd).toBeTypeOf('string');
    const original = `${PARAGRAPH}${marker}mermaid\n${body}${marker}\n`;
    const twin = `${PARAGRAPH}\`\`\`erd\n${erd ?? ''}\`\`\`\n`;
    const reference = new MarkdownIt();
    markdownItErd(reference);
    const html = extended().render(original);
    expect(html).toBe(reference.render(twin));
    expect(html).toContain('data-erd-line="3"');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('class="mermaid"');
  });

  it('renders the placeholder even when a highlight plugin like the built-in Mermaid is present', () => {
    for (const md of [
      extended(fakeMermaidHighlight(new MarkdownIt())),
      fakeMermaidHighlight(extended()),
    ]) {
      const html = md.render(`\`\`\`mermaid\n${ER_BODY}\`\`\`\n`);
      expect(html).toContain('<div class="erd-js-block" data-erd-js="1" data-erd-line="1">');
      expect(html).not.toContain('class="mermaid"');
    }
  });

  it('leaves the original token and token array untouched', () => {
    const md = extended();
    const tokens = md.parse(`\`\`\`mermaid\n${ER_BODY}\`\`\`\n`, {});
    const fence = tokens[0];
    const before = { info: fence?.info, content: fence?.content, map: fence?.map };
    const length = tokens.length;
    md.renderer.render(tokens, md.options, {});
    expect(tokens).toHaveLength(length);
    expect(tokens[0]).toBe(fence);
    expect({ info: fence?.info, content: fence?.content, map: fence?.map }).toEqual(before);
  });
});

describe('extendMarkdownIt leaves every other fence byte-identical (AC-MMD-016)', () => {
  const OTHERS = [
    '```mermaid\nflowchart LR\n  A-->B\n```\n',
    '```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n',
    '```mermaid\nclassDiagram\n  class A\n```\n',
    '```mermaid\nerDiagramX\n  A\n```\n',
    '```erd\nerd 1\ntable a {\n}\n```\n',
    '```ts\nconst x: number = 1;\n```\n',
    '```\nplain <b>text</b>\n```\n',
    '    indented code\n',
  ].join('\n');
  const WITH_ER = `${OTHERS}\n\`\`\`mermaid\n${ER_BODY}\`\`\`\n`;

  it('matches the plain instance without highlight plugins ((1) vs (2))', () => {
    const plain = withoutErd(new MarkdownIt().render(OTHERS));
    expect(withoutErd(extended().render(OTHERS))).toBe(plain);
    expect(withoutErd(extended().render(WITH_ER))).toBe(plain);
  });

  it('matches the highlight-plugin instance in either plugin order ((3) vs (4) vs (5))', () => {
    const highlightOnly = withoutErd(fakeMermaidHighlight(new MarkdownIt()).render(OTHERS));
    const highlightThenErd = extended(fakeMermaidHighlight(new MarkdownIt()));
    const erdThenHighlight = fakeMermaidHighlight(extended());
    for (const md of [highlightThenErd, erdThenHighlight]) {
      expect(withoutErd(md.render(OTHERS))).toBe(highlightOnly);
      expect(withoutErd(md.render(WITH_ER))).toBe(highlightOnly);
      expect(md.render('```mermaid\nflowchart LR\n  A-->B\n```\n')).toMatch(
        /^<pre class="mermaid">/,
      );
    }
  });

  it('judges mermaid by the exact first word of the info string', () => {
    // 첫 낱말이 mermaidx인 펜스는 erDiagram 글이어도 바꾸지 않는다. 자리표시 요소를 빼지 않고 출력 전체를 비교한다
    const lookalike = `\`\`\`mermaidx\n${ER_BODY}\`\`\`\n`;
    const highlightOnly = fakeMermaidHighlight(new MarkdownIt()).render(lookalike);
    expect(extended(fakeMermaidHighlight(new MarkdownIt())).render(lookalike)).toBe(highlightOnly);
    expect(fakeMermaidHighlight(extended()).render(lookalike)).toBe(highlightOnly);
    // 첫 낱말이 정확히 mermaid이면 뒤에 속성이 붙어도 바꾼다
    const html = extended().render(`\`\`\`mermaid {.x title="a"}\n${ER_BODY}\`\`\`\n`);
    expect(html).toContain('<div class="erd-js-block" data-erd-js="1" data-erd-line="1">');
  });

  it('hands the original arguments to the inner rule on the pass-through path', () => {
    // extendMarkdownIt보다 먼저 단 기록 규칙이 넘김 경로의 호출을 받는다(markdownItErd는 erd가 아닌 펜스를 그대로 넘긴다)
    const md = new MarkdownIt();
    const seen: unknown[][] = [];
    const previous = md.renderer.rules.fence;
    md.renderer.rules.fence = (tokens, idx, options, env, self) => {
      seen.push([tokens, idx, options, env, self]);
      return previous ? previous(tokens, idx, options, env, self) : '';
    };
    extended(md);
    const env = { marker: 1 };
    const tokens = md.parse(
      '```mermaid\nflowchart LR\n  A-->B\n```\n\n```ts\nconst x = 1;\n```\n',
      env,
    );
    md.renderer.render(tokens, md.options, env);
    expect(seen.map((call) => call[1])).toEqual([0, 1]);
    for (const [seenTokens, , options, seenEnv, self] of seen) {
      expect(seenTokens).toBe(tokens);
      expect(options).toBe(md.options);
      expect(seenEnv).toBe(env);
      expect(self).toBe(md.renderer);
    }
  });
});

describe('extendMarkdownIt fence scope: backtick and tilde fences, not containers (AC-MMD-020)', () => {
  it('turns ```mermaid and ~~~mermaid erDiagram fences into placeholders', () => {
    for (const marker of ['```', '~~~']) {
      const html = extended().render(`${marker}mermaid\n${ER_BODY}${marker}\n`);
      expect(html).toContain('data-erd-js="1"');
    }
  });

  it('leaves a ::: mermaid container byte-identical', () => {
    const source = `::: mermaid\n${ER_BODY}:::\n`;
    const without = fakeMermaidContainer(new MarkdownIt()).render(source);
    expect(without).toContain('<div class="mermaid">');
    expect(extended(fakeMermaidContainer(new MarkdownIt())).render(source)).toBe(without);
    expect(fakeMermaidContainer(extended()).render(source)).toBe(without);
  });
});
