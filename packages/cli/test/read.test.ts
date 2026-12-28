// AC-CLI-011 — 세 형식(REQ-CLI-008·009), AC-CLI-017 — 코드 없는 이슈(REQ-CLI-015), plan.md §B R7 — JSON 위치.
import { readFileSync } from 'node:fs';
import { loadSchema, parseErd, serializeJsonSchema } from '@erd-js/core/model';
import type { ErdSyntaxIssue } from '@erd-js/core/model';
import { serializeYamlSchema, yamlAdapter } from '@erd-js/core/yaml';
import { describe, expect, it } from 'vitest';
import { checkText, detectFormat, errorEntry, issueEntry, lineColumnAt } from '../src/read.js';
import { scanSource } from '../src/locate.js';
import { renderText } from '../src/render-text.js';
import { FIXTURES, lines, runJson } from './helpers.js';

/** AC-CLI-011 (6)·AC-CLI-015 (7)의 원본 `.erd` 7줄 */
export const T3_SOURCE = [
  'erd 1',
  'table a {',
  '  id INT [pk]',
  '}',
  'table a {',
  '  id INT [pk]',
  '}',
].join('\n');

const fixture = (name: string): string => readFileSync(`${FIXTURES}${name}`, 'utf8');
const countLines = (text: string): number => text.replace(/\n$/, '').split('\n').length;

describe('표본 생성(t3-duplicate): 손으로 줄이지 않고 core 직렬화기로 만든 그대로다', () => {
  // 표본이 어긋나면 이 시험의 기대값(직렬화 결과)으로 파일을 다시 쓴다.
  const schema = parseErd(T3_SOURCE).schema;

  it('t3-duplicate.erd.json = serializeJsonSchema(parseErd(원본 7줄)), 34줄', () => {
    expect(parseErd(T3_SOURCE).errors).toEqual([]);
    expect(fixture('t3-duplicate.erd.json')).toBe(serializeJsonSchema(schema));
    expect(countLines(fixture('t3-duplicate.erd.json'))).toBe(34);
  });

  it('t3-duplicate.erd.yaml = serializeYamlSchema(parseErd(원본 7줄)), 21줄', () => {
    expect(fixture('t3-duplicate.erd.yaml')).toBe(serializeYamlSchema(schema));
    expect(countLines(fixture('t3-duplicate.erd.yaml'))).toBe(21);
  });

  it('design.md §5 예의 줄 번호가 표본과 같다', () => {
    const json = fixture('t3-duplicate.erd.json').split('\n');
    const at = (rows: string[], text: string) =>
      rows.flatMap((row, i) => (row.trim().replace(/,$/, '') === text ? [i + 1] : []));
    expect(at(json, '"id": "a"')).toEqual([5, 18]);
    expect(at(json, '"id": "a.id"')).toEqual([9, 22]);
    expect(at(json, '"physicalName": "a"')).toEqual([6, 19]);
    const yaml = fixture('t3-duplicate.erd.yaml').split('\n');
    expect(at(yaml, '- id: a')).toEqual([3, 11]);
    expect(at(yaml, '- id: a.id')).toEqual([6, 14]);
    expect(at(yaml, 'physicalName: a')).toEqual([4, 12]);
  });

  it('clean.erd.json·clean.erd.yaml은 clean.erd와 같은 스키마다', () => {
    const erd = parseErd(fixture('clean.erd')).schema;
    expect(loadSchema(fixture('clean.erd.json')).schema).toEqual(erd);
    expect(loadSchema(fixture('clean.erd.yaml'), yamlAdapter).schema).toEqual(erd);
  });
});

describe('AC-CLI-011 세 형식', () => {
  it('(1) clean.erd·clean.erd.json·clean.erd.yaml: 종료 0, diagnostics 빈 배열', () => {
    for (const name of ['clean.erd', 'clean.erd.json', 'clean.erd.yaml']) {
      const { code, doc } = runJson([name]);
      expect(code).toBe(0);
      expect(doc.files[0]?.diagnostics).toEqual([]);
      expect(doc.files[0]?.status).toBe('clean');
    }
  });

  it('(2) json-syntax.erd.json: ERD91, source format, 1행 3열', () => {
    const { code, doc } = runJson(['json-syntax.erd.json']);
    expect(code).toBe(2);
    const d = doc.files[0]?.diagnostics ?? [];
    expect(d.map((x) => [x.code, x.source, x.line, x.column])).toEqual([['ERD91', 'format', 1, 3]]);
    expect(d[0]?.message).toMatch(/^Invalid JSON: /);
  });

  it('(3) json-struct.erd.json: ERD92, path $.tables[0].physicalName, line null', () => {
    const { code, doc } = runJson(['json-struct.erd.json']);
    expect(code).toBe(2);
    const d = doc.files[0]?.diagnostics ?? [];
    expect(d.map((x) => [x.code, x.source, x.path, x.line, x.column])).toEqual([
      ['ERD92', 'format', '$.tables[0].physicalName', null, null],
    ]);
  });

  it('(4) yaml-syntax.erd.yaml: ERD90, 4행 4열, bad indentation of a sequence entry', () => {
    const { code, doc } = runJson(['yaml-syntax.erd.yaml']);
    expect(code).toBe(2);
    const d = doc.files[0]?.diagnostics ?? [];
    expect(d.map((x) => [x.code, x.source, x.line, x.column, x.message])).toEqual([
      ['ERD90', 'format', 4, 4, 'bad indentation of a sequence entry'],
    ]);
    expect(d[0]?.sourceLine).toBe('   - id: b');
  });

  it('(5) yaml-struct.erd.yml: ERD92, path $.tables', () => {
    const { code, doc } = runJson(['yaml-struct.erd.yml']);
    expect(code).toBe(2);
    expect(doc.files[0]?.format).toBe('yaml');
    expect(doc.files[0]?.diagnostics.map((x) => [x.code, x.path])).toEqual([['ERD92', '$.tables']]);
  });

  it('(6) t3-duplicate.erd.json: DUPLICATE_TABLE_ID·DUPLICATE_NAME 모두 18행', () => {
    const { code, doc } = runJson(['t3-duplicate.erd.json']);
    expect(code).toBe(2);
    expect(doc.files[0]?.diagnostics.map((x) => [x.code, x.source, x.line])).toEqual([
      ['DUPLICATE_TABLE_ID', 'finding', 18],
      ['DUPLICATE_NAME', 'finding', 18],
    ]);
  });

  it('(2)~(5)에는 finding 진단이 없고, 모든 진단이 키 17개를 가진다', () => {
    const names = [
      'json-syntax.erd.json',
      'json-struct.erd.json',
      'yaml-syntax.erd.yaml',
      'yaml-struct.erd.yml',
    ];
    for (const name of names) {
      const d = runJson([name]).doc.files[0]?.diagnostics ?? [];
      expect(d.length).toBe(1);
      expect(d.some((x) => x.source === 'finding')).toBe(false);
      expect(Object.keys(d[0] ?? {}).length).toBe(17);
    }
    for (const d of runJson(['t3-duplicate.erd.json']).doc.files[0]?.diagnostics ?? []) {
      expect(Object.keys(d).length).toBe(17);
    }
  });

  it('형식은 이름 끝으로 정한다(대소문자 무시), 모르면 null', () => {
    expect(detectFormat('a.erd')).toBe('erd');
    expect(detectFormat('A.ERD')).toBe('erd');
    expect(detectFormat('a.erd.json')).toBe('json');
    expect(detectFormat('a.ERD.YAML')).toBe('yaml');
    expect(detectFormat('a.erd.yml')).toBe('yaml');
    expect(detectFormat('notes.txt')).toBeNull();
    expect(detectFormat('a.json')).toBeNull();
  });

  it('--format이 이름 끝보다 앞선다', () => {
    const { code, doc } = runJson(['--format', 'json', 'clean.erd'], {});
    expect(code).toBe(2);
    expect(doc.files[0]?.format).toBe('json');
    expect(doc.files[0]?.diagnostics[0]?.code).toBe('ERD91');
  });
});

describe('plan.md §B R7 — JSON 문법 오류 위치', () => {
  it('꾸민 문장: position N이 있으면 원문에서 줄·열을 셈한다', () => {
    const text = '{\n  "a": 1,\n  bad\n}';
    // 위치 14 = 셋째 줄(시작 위치 12)의 셋째 글자 `b`
    const error = Object.assign(new Error('Invalid JSON: Unexpected token at position 14'), {
      code: 'INVALID_JSON',
    });
    const d = errorEntry(error, scanSource(text), text).diagnostic;
    expect([d.code, d.line, d.column, d.sourceLine]).toEqual(['ERD91', 3, 3, '  bad']);
  });

  it('꾸민 문장: position이 없으면 1행 1열', () => {
    const error = Object.assign(new Error('Invalid JSON: Unexpected end of JSON input'), {
      code: 'INVALID_JSON',
    });
    const d = errorEntry(error, scanSource(''), '').diagnostic;
    expect([d.code, d.line, d.column]).toEqual(['ERD91', 1, 1]);
  });

  it('실제 JSON.parse: 이 Node 판의 문장에서 줄·열을 셈한다', () => {
    const text = '{\n  "version": 1,\n  "tables": [,]\n}\n';
    let message = '';
    try {
      JSON.parse(text);
    } catch (error) {
      message = (error as Error).message;
    }
    const entries = checkText(text, 'json');
    const d = entries[0]?.diagnostic;
    expect(d?.code).toBe('ERD91');
    expect(d?.message).toBe(`Invalid JSON: ${message}`);
    if (/position \d+/.test(message)) expect([d?.line, d?.column]).toEqual([3, 14]);
    else expect([d?.line, d?.column]).toEqual([1, 1]);
  });

  it('위치 셈: 범위 밖 위치는 글 끝으로 자른다', () => {
    expect(lineColumnAt('ab\ncd', 99)).toEqual({ line: 2, column: 3 });
    expect(lineColumnAt('ab', -1)).toEqual({ line: 1, column: 1 });
  });

  it('INVALID_SCHEMA가 아닌 다른 예외는 ERD00, 문장 그대로', () => {
    const d = errorEntry(new Error('boom'), scanSource(''), '').diagnostic;
    expect([d.code, d.source, d.message, d.line, d.path]).toEqual([
      'ERD00',
      'format',
      'boom',
      null,
      null,
    ]);
    expect(errorEntry('text', scanSource(''), '').diagnostic.message).toBe('text');
  });

  it('INVALID_SCHEMA 문장이 틀과 다르면 path는 null', () => {
    const error = Object.assign(new Error('Invalid schema somewhere'), { code: 'INVALID_SCHEMA' });
    expect(errorEntry(error, scanSource(''), '').diagnostic.path).toBeNull();
  });
});

describe('AC-CLI-017 코드 없는 이슈', () => {
  const scan = scanSource(lines('erd 1', 'table a {', '  id INT [pk]', '}'));
  const render = (issue: ErdSyntaxIssue, format: 'erd' | 'yaml') => {
    const entry = issueEntry(issue, format, scan);
    const text = renderText([
      {
        file: 'schema.erd',
        format,
        status: 'errors',
        counts: { error: 1, warning: 0 },
        entries: [entry],
        error: null,
      },
    ]);
    return { d: entry.diagnostic, text };
  };

  it('(1) line·column·message만: ERD00, drop·skipped·suppressed null', () => {
    const { d, text } = render({ line: 3, column: 3, message: 'odd' }, 'erd');
    expect([d.code, d.drop, d.skipped, d.suppressed, d.source]).toEqual([
      'ERD00',
      null,
      null,
      null,
      'syntax',
    ]);
    expect(d.details).toEqual({});
    expect(text).toBe(
      'schema.erd:3:3: error ERD00: odd\n  >   id INT [pk]\nschema.erd: 1 error, 0 warnings\n',
    );
  });

  it('(2) 비LineError 예외 모양(code 없음, drop element): ERD00, drop element, dropped 줄', () => {
    const { d, text } = render({ line: 3, column: 1, message: 'boom', drop: 'element' }, 'erd');
    expect([d.code, d.drop, d.skipped, d.suppressed]).toEqual(['ERD00', 'element', null, null]);
    expect(text).toContain('  dropped: this column (line 3)\n');
  });

  it('(3) YAML 문법 오류 이슈: ERD90, drop·skipped·suppressed null', () => {
    const { d } = render(
      { line: 4, column: 4, message: 'bad indentation of a sequence entry' },
      'yaml',
    );
    expect([d.code, d.source, d.drop, d.skipped, d.suppressed]).toEqual([
      'ERD90',
      'format',
      null,
      null,
      null,
    ]);
  });

  it('줄이 원문 밖이어도 실패하지 않는다', () => {
    const { d, text } = render({ line: 99, column: 1, message: 'far', drop: 'element' }, 'erd');
    expect(d.sourceLine).toBeNull();
    expect(text).toContain('  dropped: this element (line 99)');
  });
});
