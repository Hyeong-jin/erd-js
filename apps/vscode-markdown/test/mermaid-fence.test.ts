// mermaid 펜스 변환·넘김 시험 (SPEC-MERMAID-001 AC-MMD-017 변환 부분, REQ-MMD-017, design.md §11.2, DD8·DD17).
// convertMermaidFence는 erDiagram 글이면 erd 글을, 아니면 undefined(넘김)를 돌려주고 어떤 입력에도 던지지 않는다.
// 판별은 어댑터 read의 던짐으로 한다(호스트에 erDiagram 판별 코드 없음). 아래쪽 묶음은 넘긴 펜스의 렌더 출력이 erd-js가 없을 때와
// 바이트로 같음을 본다. erDiagram 펜스와 다른 펜스의 렌더 비교(AC-MMD-015·016·020)는 extension-api 시험에 있다.
import { parseErd, serializeErd } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';
import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from 'markdown-it';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markdownExtensionApi } from '../src/logic/extension-api.ts';
import { MERMAID_TEXT_LIMIT, convertMermaidFence } from '../src/logic/mermaid-fence.ts';

// serializeErd가 던지는 경우를 흉내 내려고 core 진입점을 감싼다(나머지는 실제 구현 그대로)
vi.mock('@erd-js/core/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@erd-js/core/model')>();
  return { ...actual, serializeErd: vi.fn(actual.serializeErd) };
});

const WITH_ATTRIBUTES = [
  'erDiagram',
  '    CUSTOMER ||--o{ ORDER : places',
  '    CUSTOMER {',
  '        int id PK',
  '        string name',
  '    }',
  '    ORDER {',
  '        int id PK',
  '        int customer_id FK',
  '    }',
  '',
].join('\n');

/** 앞쪽 엔티티 하나 뒤에 %% 주석 줄을 붙여 길이(UTF-16 코드 단위, 끝 줄바꿈 포함)를 정확히 맞춘 erDiagram 글 */
function erDiagramOfLength(length: number): string {
  const head = 'erDiagram\n    CUSTOMER {\n        int id PK\n    }\n';
  const filler: string[] = [];
  let size = head.length;
  while (size < length) {
    // 한 줄 = "%% " + x… + "\n". 남은 길이가 짧으면 마지막 줄을 그 길이에 맞춘다
    const rest = length - size;
    const line = rest >= 84 ? `%% ${'x'.repeat(80)}\n` : `%%${'x'.repeat(Math.max(0, rest - 3))}\n`;
    filler.push(line);
    size += line.length;
  }
  const text = head + filler.join('');
  if (text.length !== length) throw new Error(`fixture length ${text.length} != ${length}`);
  return text;
}

/** 어댑터 read(형식 어댑터 계약에서는 선택 필드라 시험에서 있는지 확인하고 부른다) */
function readMermaid(text: string): ReturnType<NonNullable<typeof mermaidAdapter.read>> {
  const read = mermaidAdapter.read;
  if (read === undefined) throw new Error('mermaidAdapter.read is missing');
  return read(text);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('convertMermaidFence converts an erDiagram fence to erd text (AC-MMD-015, AC-MMD-017)', () => {
  it('returns the erd text of the schema the adapter reads', () => {
    const erd = convertMermaidFence(WITH_ATTRIBUTES);
    const { schema } = readMermaid(WITH_ATTRIBUTES);
    expect(erd).toBe(serializeErd(schema));
    // erd 글은 .erd 파서가 오류 없이 읽는다
    const parsed = parseErd(erd ?? '');
    expect(parsed.errors).toEqual([]);
    expect(parsed.schema.tables.map((t) => t.physicalName)).toEqual(['CUSTOMER', 'ORDER']);
  });

  it('converts text that only has warning-class issues', () => {
    const text = 'erDiagram\n    direction LR\n    CUSTOMER {\n        int id PK\n    }\n';
    expect(readMermaid(text).errors.length).toBeGreaterThan(0);
    expect(convertMermaidFence(text)).toMatch(/^erd 1\n/);
  });

  it(`converts text of exactly ${50_000} UTF-16 units (the limit is inclusive)`, () => {
    expect(MERMAID_TEXT_LIMIT).toBe(50_000);
    const text = erDiagramOfLength(50_000);
    expect(convertMermaidFence(text)).toMatch(/^erd 1\n/);
  });
});

describe('convertMermaidFence passes everything else to the original renderer (AC-MMD-017)', () => {
  it('passes an erDiagram with an error-class issue (relationship without a label)', () => {
    const text = 'erDiagram\n    CUSTOMER ||--o{ ORDER\n    CUSTOMER {\n        int id PK\n    }\n';
    expect(readMermaid(text).errors.length).toBeGreaterThan(0);
    expect(convertMermaidFence(text)).toBeUndefined();
  });

  it('passes a header-only erDiagram (no tables)', () => {
    expect(convertMermaidFence('erDiagram\n')).toBeUndefined();
  });

  it('passes text longer than 50,000 UTF-16 units without calling the adapter', () => {
    const read = vi.spyOn(mermaidAdapter, 'read');
    expect(convertMermaidFence(erDiagramOfLength(50_001))).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('passes a flowchart (the adapter throws INVALID_SCHEMA, which doubles as detection)', () => {
    expect(() => readMermaid('flowchart LR\n A-->B\n')).toThrow();
    expect(convertMermaidFence('flowchart LR\n A-->B\n')).toBeUndefined();
  });

  it('passes when the adapter read throws any other exception', () => {
    vi.spyOn(mermaidAdapter, 'read').mockImplementation(() => {
      throw new TypeError('boom');
    });
    expect(convertMermaidFence(WITH_ATTRIBUTES)).toBeUndefined();
  });

  it('passes when serializeErd throws', () => {
    vi.mocked(serializeErd).mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(convertMermaidFence(WITH_ATTRIBUTES)).toBeUndefined();
  });
});

// ---- 렌더 결과로 본 넘김 (AC-MMD-017): H + extendMarkdownIt 와 H만 의 출력이 바이트로 같다 ----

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

const fence = (body: string): string => `\`\`\`mermaid\n${body}\`\`\`\n`;
const renderBoth = (source: string): readonly [string, string] => [
  markdownExtensionApi().extendMarkdownIt(fakeMermaidHighlight(new MarkdownIt())).render(source),
  fakeMermaidHighlight(new MarkdownIt()).render(source),
];

describe('extendMarkdownIt forwards passed fences to the original renderer untouched (AC-MMD-017)', () => {
  const LABELLESS =
    'erDiagram\n    CUSTOMER ||--o{ ORDER\n    CUSTOMER {\n        int id PK\n    }\n';

  it.each([
    ['an erDiagram with an error-class issue', LABELLESS],
    ['a header-only erDiagram', 'erDiagram\n'],
    ['an erDiagram of 50,001 units', erDiagramOfLength(50_001)],
    ['a flowchart', 'flowchart LR\n  A-->B\n'],
  ])('%s renders byte-equal with and without erd-js', (_name, body) => {
    const [withErd, withoutErd] = renderBoth(fence(body));
    expect(withErd).toBe(withoutErd);
    expect(withErd).toMatch(/^<pre class="mermaid">/);
  });

  it('forwards when the adapter read throws another exception', () => {
    vi.spyOn(mermaidAdapter, 'read').mockImplementation(() => {
      throw new TypeError('boom');
    });
    const [withErd, withoutErd] = renderBoth(fence(WITH_ATTRIBUTES));
    expect(withErd).toBe(withoutErd);
  });

  it('forwards when serializeErd throws', () => {
    vi.mocked(serializeErd).mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const [withErd, withoutErd] = renderBoth(fence(WITH_ATTRIBUTES));
    expect(withErd).toBe(withoutErd);
  });

  it('turns a normal erDiagram of exactly 50,000 units into the placeholder', () => {
    const [withErd] = renderBoth(fence(erDiagramOfLength(50_000)));
    expect(withErd).toContain('<div class="erd-js-block" data-erd-js="1" data-erd-line="1">');
    expect(withErd).not.toContain('class="mermaid"');
  });
});
