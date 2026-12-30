// AC-MMD-003 erDiagram 판별과 던지지 않음 (REQ-MMD-003, design.md §2), AC-MMD-002 등록부 등록(REQ-MMD-002).
import { describe, expect, it } from 'vitest';
import { createFormatRegistry, ErdError } from '@erd-js/core/model';
import * as entry from '../src/index.js';
import { mermaidAdapter } from '../src/index.js';
import { read } from './support.js';

const BOM = String.fromCharCode(0xfeff);

/** INVALID_SCHEMA 던짐인가 */
function throwsInvalidSchema(run: () => unknown): boolean {
  try {
    run();
  } catch (e) {
    return e instanceof ErdError && e.code === 'INVALID_SCHEMA';
  }
  return false;
}

describe('AC-MMD-003 판별: erDiagram이 아닌 글', () => {
  const notErDiagram: [string, string][] = [
    ['빈 글', ''],
    ['flowchart', 'flowchart LR\n A-->B'],
    ['낱말 경계 없음', 'erDiagramX\n A'],
    ['대문자', 'ERDIAGRAM\n A'],
    ['닫지 않은 front matter', '---\ntitle: x\nerDiagram'],
    ['닫지 않은 지시문', '%%{init: {}\nerDiagram'],
    ['front matter 뒤 graph', '---\ntitle: x\n---\ngraph TD'],
    ['공백뿐', '   \n\t\n'],
  ];
  it.each(notErDiagram)('%s: read·parse 모두 INVALID_SCHEMA', (_, text) => {
    expect(throwsInvalidSchema(() => read(text))).toBe(true);
    expect(throwsInvalidSchema(() => mermaidAdapter.parse(text))).toBe(true);
  });
});

describe('AC-MMD-003 판별: erDiagram인 글', () => {
  const isErDiagram: [string, string][] = [
    ['머리줄만', 'erDiagram'],
    ['BOM', BOM + 'erDiagram\n'],
    [
      '빈 줄·주석·지시문·닫힌 front matter 뒤',
      '---\ntitle: x\n---\n\n%% 주석\n%%{init: {"theme":"dark"}}%%\nerDiagram\n',
    ],
    ['여러 줄 지시문 뒤', '%%{\n  init: {}\n}%%\nerDiagram\n  A'],
    ['앞 공백과 뒤 탭', '   erDiagram\tA'],
    ['CRLF', 'erDiagram\r\n    A ||--o{ B : x\r\n'],
    ['CR', 'erDiagram\r    A ||--o{ B : x\r'],
  ];
  it.each(isErDiagram)('%s: read가 스키마와 이슈 목록을 돌려준다', (_, text) => {
    const result = read(text);
    expect(result.schema.version).toBe(1);
    expect(Array.isArray(result.errors)).toBe(true);
  });

  it('CRLF·CR 줄 끝도 같은 스키마', () => {
    const lf = read('erDiagram\n    A ||--o{ B : x\n').schema;
    expect(read('erDiagram\r\n    A ||--o{ B : x\r\n').schema).toEqual(lf);
    expect(read('erDiagram\r    A ||--o{ B : x\r').schema).toEqual(lf);
  });

  it('머리줄 뒤 같은 줄의 글은 문장으로 읽고 열은 그 줄 기준이다', () => {
    const { schema, errors } = read('erDiagram A ||--o{ B : x\n');
    expect(schema.relationships).toHaveLength(1);
    expect(errors).toEqual([]);
    expect(read('erDiagram @\n').errors[0]).toMatchObject({ line: 1, column: 11 });
  });
});

/** 씨앗을 고정한 의사 난수(mulberry32) */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE = [
  'erDiagram',
  '    CUSTOMER["고객"] {',
  '        int *id',
  '        string? memo "a; b"',
  '        varchar(255) email UK',
  '    }',
  '    ORDER {',
  '        int CUSTOMER_id FK',
  '    }',
  '    CUSTOMER ||--o{ ORDER : places',
  '    ORDER }|..|{ PRODUCT : "has"',
  '    subgraph S [x]',
  '        LINE one or more to only one ORDER : in',
  '    end',
  '    direction LR',
  '    accDescr {',
  '        y',
  '    }',
  '    %% erd-js:meta 1',
  '',
].join('\n');
const ALPHABET = [
  '{',
  '}',
  '[',
  ']',
  '"',
  '|',
  'o',
  '-',
  '.',
  ':',
  ';',
  '%',
  '*',
  '?',
  ',',
  ' ',
  '\n',
  'u',
  'x',
  '1',
  '+',
  '가',
  '~',
  '(',
  ')',
];

describe('AC-MMD-003 씨앗 고정 변형 1,000개', () => {
  it('머리줄이 남으면 read가 던지지 않고, 깨지면 INVALID_SCHEMA만 던진다', () => {
    const next = random(20261122);
    let kept = 0;
    let broken = 0;
    for (let n = 0; n < 1000; n++) {
      let text = BASE;
      const ops = 1 + Math.floor(next() * 3);
      for (let k = 0; k < ops; k++) {
        const at = Math.floor(next() * (text.length + 1));
        const op = Math.floor(next() * 4);
        if (op === 0)
          text =
            text.slice(0, at) + ALPHABET[Math.floor(next() * ALPHABET.length)] + text.slice(at);
        else if (op === 1) text = text.slice(0, at) + text.slice(at + 1);
        else if (op === 2) text = text.slice(0, at) + '\n' + text.slice(at);
        else {
          const lines = text.split('\n');
          const i = Math.floor(next() * lines.length);
          lines.splice(i, 1);
          text = lines.join('\n');
        }
      }
      const headerKept = /^erDiagram(?:\s|$)/.test(text.split(/\r\n|\n|\r/)[0] as string);
      let error: unknown = null;
      try {
        read(text);
      } catch (e) {
        error = e;
      }
      if (headerKept) {
        kept++;
        expect(error, JSON.stringify(text)).toBeNull();
      } else {
        broken++;
        if (error !== null)
          expect(error instanceof ErdError && error.code === 'INVALID_SCHEMA').toBe(true);
      }
    }
    expect(kept + broken).toBe(1000);
    expect(kept).toBeGreaterThan(500);
  });
});

describe('AC-MMD-002 진입점과 등록부', () => {
  it('진입점의 값은 mermaidAdapter 하나다', () => {
    expect(Object.keys(entry)).toEqual(['mermaidAdapter']);
    expect(mermaidAdapter.name).toBe('mermaid');
    expect(typeof mermaidAdapter.parse).toBe('function');
    expect(typeof mermaidAdapter.serialize).toBe('function');
    expect(typeof mermaidAdapter.read).toBe('function');
  });

  it('createFormatRegistry()에 등록된다', () => {
    const registry = createFormatRegistry();
    registry.register(mermaidAdapter);
    expect(registry.list()).toEqual(['json', 'erd', 'mermaid']);
  });

  it('serialize는 표준 모양을 쓴다(M2, design.md §9.1)', () => {
    expect(mermaidAdapter.serialize(read('erDiagram\n    A\n').schema)).toBe('erDiagram\n    A\n');
  });
});
