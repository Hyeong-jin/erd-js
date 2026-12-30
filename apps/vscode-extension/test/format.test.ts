// 형식 판정과 줄바꿈 맞춤 비교 시험 (SPEC-VSCODE-001 AC-VSC-003, REQ-VSC-003, design.md §2.11).
import { describe, expect, it } from 'vitest';
import { documentFormat, lineChange, normalizeEol, sameText } from '../src/logic/format.ts';

describe('documentFormat (AC-VSC-003: last extension, case-insensitive)', () => {
  it('maps the eleven acceptance names in order', () => {
    const names = [
      'a.erd',
      'A.ERD',
      'a.erd.json',
      'a.json',
      'a.erd.yaml',
      'a.erd.yml',
      'a.YAML',
      'a.yml',
      'a.txt',
      'a.sql',
      'erd',
    ];
    expect(names.map(documentFormat)).toEqual([
      'erd',
      'erd',
      'json',
      'json',
      'yaml',
      'yaml',
      'yaml',
      'yaml',
      null,
      null,
      null,
    ]);
  });

  it('reads .mmd and .mermaid as Mermaid', () => {
    expect(documentFormat('/w/a.mmd')).toBe('mermaid');
    expect(documentFormat('a.MERMAID')).toBe('mermaid');
  });

  it('looks only at the base name of a path (POSIX and Windows separators)', () => {
    expect(documentFormat('/work/model.erd/notes.txt')).toBe(null);
    expect(documentFormat('/work/dir.json/model.erd')).toBe('erd');
    expect(documentFormat('C:\\work\\Model.Erd.Yml')).toBe('yaml');
  });

  it('treats a dot file without another extension and a trailing dot as having no format', () => {
    expect(documentFormat('.erd')).toBe(null);
    expect(documentFormat('model.')).toBe(null);
    expect(documentFormat('')).toBe(null);
  });
});

describe('line-ending normalized comparison (design.md §2.11)', () => {
  it('turns CRLF into LF and leaves lone CR and LF alone', () => {
    expect(normalizeEol('a\r\nb\r\n')).toBe('a\nb\n');
    expect(normalizeEol('a\rb\n')).toBe('a\rb\n');
  });

  it('compares texts with line endings normalized', () => {
    expect(sameText('a\r\nb', 'a\nb')).toBe(true);
    expect(sameText('a\nb', 'a\nb\n')).toBe(false);
    expect(sameText('a  b', 'a b')).toBe(false);
  });
});

describe('lineChange: 문서에 달라진 줄만 쓴다', () => {
  const apply = (before: string, after: string): string => {
    const { start, end, text } = lineChange(before, after);
    return before.slice(0, start) + text + before.slice(end);
  };

  it('바뀐 줄만 담는다', () => {
    const before = 'a\nb\nc\nd\n';
    expect(lineChange(before, 'a\nb\nx\nc\nd\n')).toEqual({ start: 4, end: 4, text: 'x\n' });
    expect(lineChange(before, 'a\nB\nc\nd\n')).toEqual({ start: 2, end: 4, text: 'B\n' });
    expect(lineChange(before, 'a\nd\n')).toEqual({ start: 2, end: 6, text: '' });
    expect(lineChange(before, before)).toEqual({ start: 8, end: 8, text: '' });
  });

  it('CRLF 한 쌍과 이모지의 가운데를 자르지 않는다', () => {
    expect(lineChange('a\r\n\r\nb', 'a\r\nb')).toEqual({ start: 3, end: 5, text: '' });
    expect(lineChange('x😀\ny', 'x😁\ny')).toEqual({ start: 0, end: 4, text: 'x😁\n' });
  });

  it('줄이 짧은 모든 글 쌍에서 적용하면 새 글이 된다', () => {
    const texts = [''];
    for (let n = 0; n < 5; n++) {
      for (const t of texts.filter((x) => x.length === n)) texts.push(`${t}a`, `${t}b`, `${t}\n`);
    }
    for (const before of texts) {
      for (const after of texts)
        if (apply(before, after) !== after) throw new Error(JSON.stringify([before, after]));
    }
    expect(texts).toHaveLength(364);
  });
});
