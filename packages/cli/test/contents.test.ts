// AC-AG2-006 (SPEC-AGENT-002 REQ-AG2-006, design.md §3.3) — 읽은 수.
// 글 출력: 진단 없는 파일의 요약 줄이 `ok (…)`. JSON: 파일 항목 끝 키 `contents`(수 일곱 또는 null).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXTURES, lines, runCli } from './helpers.js';

const ONE = 'erd 1\ntable solo {\n  id INT [pk]\n}\n';

/** 인덱스 1, 그룹 2, 영역 1, 캔버스 물건 3(메모·도형·글자)이 든 깨끗한 파일 */
const RICH = lines(
  'erd 1',
  'table member {',
  '  id INT [pk]',
  '  name VARCHAR(20) [nn]',
  '  index ix_member_name (name)',
  '}',
  'table orders {',
  '  id INT [pk]',
  '}',
  'group g1 "G1" { member }',
  'group g2 "G2" { orders }',
  'area a1 "A1" { member }',
  'note n1 "Hello"',
  'shape s1 rect "Box"',
  'text t1 "Title"',
  '---',
  '@box n1 0 300 100 60',
  '@box s1 200 300 100 60',
  '@box t1 400 300 120',
);

const extra = { 'one.erd': ONE, 'rich.erd': RICH };
const FILES = ['clean.erd', 'one.erd', 'rich.erd', 'missing.erd'];

interface ContentsFile {
  file: string;
  status: string;
  contents: Record<string, number> | null;
}

describe('AC-AG2-006 글 출력', () => {
  it('깨끗한 파일 셋의 ok 줄에 읽은 수, 없는 파일은 표준 오류만', () => {
    const result = runCli(['check', ...FILES], extra);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe(
      lines(
        'clean.erd: ok (2 tables, 4 columns, 1 relationship)',
        'one.erd: ok (1 table, 1 column, 0 relationships)',
        'rich.erd: ok (2 tables, 3 columns, 0 relationships, 1 index, 2 groups, 1 subject area, 3 canvas objects)',
      ),
    );
    expect(result.stderr).toContain('missing.erd');
  });

  it('명령에 준 경로를 그대로 쓴다', () => {
    const path = 'packages/cli/test/fixtures/clean.erd';
    const result = runCli(['check', path], {
      [path]: readFileSync(`${FIXTURES}clean.erd`, 'utf8'),
    });
    expect(result.stdout).toBe(`${path}: ok (2 tables, 4 columns, 1 relationship)\n`);
  });

  it('진단이 있는 파일의 요약 줄은 지금 꼴 그대로(수를 붙이지 않음)', () => {
    const result = runCli(['check', 'warn-only.erd']);
    expect(result.stdout).toMatch(/warn-only\.erd: 0 errors, \d+ warnings?\n$/);
  });
});

describe('AC-AG2-006 JSON', () => {
  const run = () => {
    const result = runCli(['check', '--json', ...FILES], extra);
    return JSON.parse(result.stdout) as { version: number; files: ContentsFile[] };
  };

  it('version 1, 모든 파일 항목의 키 차례가 file,format,status,counts,diagnostics,error,contents', () => {
    const doc = run();
    expect(doc.version).toBe(1);
    for (const file of doc.files) {
      expect(Object.keys(file)).toEqual([
        'file',
        'format',
        'status',
        'counts',
        'diagnostics',
        'error',
        'contents',
      ]);
    }
  });

  it('검사한 파일은 수 일곱(키 차례 고정), 없는 파일은 null', () => {
    const doc = run();
    const [clean, one, rich, missing] = doc.files;
    expect(clean?.contents).toEqual({
      tables: 2,
      columns: 4,
      relationships: 1,
      indexes: 0,
      groups: 0,
      subjectAreas: 0,
      canvasObjects: 0,
    });
    expect(one?.contents).toEqual({
      tables: 1,
      columns: 1,
      relationships: 0,
      indexes: 0,
      groups: 0,
      subjectAreas: 0,
      canvasObjects: 0,
    });
    expect(Object.keys(rich?.contents ?? {})).toEqual([
      'tables',
      'columns',
      'relationships',
      'indexes',
      'groups',
      'subjectAreas',
      'canvasObjects',
    ]);
    expect(rich?.contents).toEqual({
      tables: 2,
      columns: 3,
      relationships: 0,
      indexes: 1,
      groups: 2,
      subjectAreas: 1,
      canvasObjects: 3,
    });
    expect(missing?.status).toBe('failed');
    expect(missing?.contents).toBeNull();
  });

  it('loadSchema가 던진 파일(깨진 JSON)은 상태 errors, contents null', () => {
    const result = runCli(['check', '--json', 'broken.erd.json'], {
      'broken.erd.json': '{ "tables": [',
    });
    const doc = JSON.parse(result.stdout) as { files: ContentsFile[] };
    expect(doc.files[0]?.status).toBe('errors');
    expect(doc.files[0]?.contents).toBeNull();
  });

  it('오류가 있어도 스키마를 읽은 .erd 파일은 수를 싣는다', () => {
    const result = runCli(['check', '--json', 'a.erd'], {
      'a.erd': 'erd 1\ntable a {\n  id INT [pk, foo]\n}\n',
    });
    const doc = JSON.parse(result.stdout) as { files: ContentsFile[] };
    expect(doc.files[0]?.status).toBe('errors');
    expect(doc.files[0]?.contents).toEqual(expect.objectContaining({ tables: 1 }));
  });
});
