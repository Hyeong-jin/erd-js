// AC-CLI-013 — 글 출력 틀(REQ-CLI-011, design.md §4.1). M2에서 틀을 고정했고, M3에서 안내 줄(hint·did you mean·
// example·caused by)이 더해졌다. 최악 사례의 전체 출력은 golden.test.ts가 바이트 단위로 본다.
import { describe, expect, it } from 'vitest';
import type { DropFacts } from '../src/read.js';
import { droppedText, escapeControl, summaryLine, SYNTAX_REFERENCE } from '../src/render-text.js';
import { lines, runCli } from './helpers.js';

const HEADER = /^[^:]+(:\d+:\d+)?: (error|warning) [A-Z0-9_]+: .+$/;

const SAMPLES: Record<string, string> = {
  't9.erd': lines('erd 1', 'table 회원 {', '  id INT [pk]', '  name VARCHAR(10)', '}'),
  'mixed.erd': lines(
    'erd 1',
    'table a {',
    '  id INT [pk, foo]',
    '  b INT [default: 0]',
    '  index ix (nope)',
    '}',
    'table a {',
    '  id INT [pk]',
    '}',
    'rel a ||--< b',
    'group g "G" { zz, yy, a }',
    'Ref: b.a_id > a.id',
    '@pos zz 0 0',
    '@ext route {"laneOffset": "x"}',
  ),
  // X10과 같은 모양: @ext 승격 필드 하나만 잃음(key)
  'key.erd': lines(
    'erd 1',
    'table a {',
    '  id INT [pk]',
    '}',
    'table b {',
    '  id INT [pk]',
    '  a_id INT',
    '}',
    'rel a(id) ||..o{ b(a_id)',
    '---',
    '@ext rel a(id)-b(a_id) {"route": {"laneOffset": "x"}}',
  ),
  'd1.erd': lines('Table users {', '  id integer [primary key]', '}'),
  'control.erd': lines(
    'erd 1',
    'table `a\\u0007` {',
    '  id INT [pk]',
    '}',
    'table `a\\u0007` {',
    '  id INT [pk]',
    '}',
  ),
  'raw-control.erd': lines('erd 1', 'table a {', '  id INT [pk]\u0007', '}'),
  'long.erd': lines('erd 1', 'table a {', `  id INT [pk] ${'x'.repeat(200)}`, '}'),
  's2.erd': lines('erd 1', 'table 회원 {', '  id INT [pk]'),
  'header.erd': lines('erd 2', 'table a {', '  id INT [pk]', '}'),
};

describe('AC-CLI-013 글 출력(틀)', () => {
  const names = ['clean.erd', 'warn-only.erd', 'i2-unique-index.erd', ...Object.keys(SAMPLES)];

  it('(1) 같은 입력을 두 번 돌리면 출력 바이트가 같다', () => {
    for (const name of names) {
      expect(runCli(['check', name], SAMPLES).stdout).toBe(runCli(['check', name], SAMPLES).stdout);
    }
  });

  it('(2) 모든 블록 첫 줄이 정규식에 맞고, 줄·열 순서이며 줄 없는 진단은 끝, 마지막 줄은 요약', () => {
    for (const name of names) {
      const result = runCli(['check', name], SAMPLES);
      const rows = result.stdout.replace(/\n$/, '').split('\n');
      // SPEC-AGENT-001 REQ-AGT-006: 오류가 있으면 요약 줄 뒤에 안내 줄이 한 줄 더 붙는다. 그 줄을 확인하고 떼어 낸 뒤 틀을 본다.
      if (result.code === 2) expect(rows.pop()).toBe(SYNTAX_REFERENCE);
      const heads = rows.filter((row) => !row.startsWith('  ')).slice(0, -1);
      for (const head of heads) expect(head).toMatch(HEADER);
      const positions = heads.map((head) => /^[^:]+:(\d+):(\d+): /.exec(head));
      const firstUnlocated = positions.findIndex((p) => p === null);
      if (firstUnlocated >= 0)
        expect(positions.slice(firstUnlocated).every((p) => p === null)).toBe(true);
      const located = positions.filter((p) => p !== null).map((p) => [Number(p[1]), Number(p[2])]);
      const sorted = [...located].sort(
        (a, b) => (a[0] as number) - (b[0] as number) || (a[1] as number) - (b[1] as number),
      );
      expect(located).toEqual(sorted);
      expect(rows[rows.length - 1]).toMatch(
        // SPEC-AGENT-002: 진단 없는 ok 줄에는 읽은 수 `(…)`가 붙는다
        new RegExp(`^${name.replace('.', '\\.')}: (ok \\([^)]+\\)|\\d+ errors?, \\d+ warnings?)$`),
      );
    }
  });

  it('(3) 출력에 색(ESC)이 없다', () => {
    for (const name of names) expect(runCli(['check', name], SAMPLES).stdout).not.toContain('\x1b');
  });

  it('(5) 제어 문자가 든 이름과 원문 줄은 \\u0007로 쓴다', () => {
    const named = runCli(['check', 'control.erd'], SAMPLES).stdout;
    expect(named).toContain('2 tables share the ID "a\\u0007"');
    expect(named).not.toContain('\u0007');
    const raw = runCli(['check', 'raw-control.erd'], SAMPLES).stdout;
    expect(raw).toContain('\\u0007');
    expect(raw).not.toContain('\u0007');
  });

  it('머리줄·원문 줄·dropped 줄(I2)', () => {
    expect(runCli(['check', 'i2-unique-index.erd']).stdout).toBe(
      lines(
        'i2-unique-index.erd:6:16: error ERD20: unexpected "ux_member_"',
        '  >   unique index ux_member_ab (a, b)',
        '  dropped: this column (line 6)',
        '  hint: This line was read as a column named "unique". An index line starts with the word "index"; uniqueness is the attribute [unique] after the column list.',
        '  example:   index ux_member_ab (a, b) [unique]',
        'i2-unique-index.erd: 1 error, 0 warnings',
        SYNTAX_REFERENCE,
      ),
    );
  });

  it('T9: 블록 전체와 건너뛴 본문 줄 범위', () => {
    expect(runCli(['check', 't9.erd'], SAMPLES).stdout).toContain(
      '  dropped: table "회원" and its 2 body lines (lines 3-4)\n',
    );
    expect(runCli(['check', 's2.erd'], SAMPLES).stdout).toContain(
      '  dropped: table "회원" and its 1 body line (line 3)\n',
    );
  });

  it('T3: 같은 이름 테이블의 검사 결과는 둘째 table 줄(5:1), 오류가 경고보다 앞', () => {
    expect(
      runCli(['check', 'dup.erd'], {
        'dup.erd': lines(
          'erd 1',
          'table a {',
          '  id INT [pk]',
          '}',
          'table a {',
          '  id INT [pk]',
          '}',
        ),
      }).stdout,
    ).toBe(
      lines(
        'dup.erd:5:1: error DUPLICATE_TABLE_ID: 2 tables share the ID "a"',
        '  > table a {',
        '  hint: More than one "table a" block. rel, @pos, and group lines bind to the first one, so this table is unreachable. Rename one table or merge the blocks.',
        'dup.erd:5:1: warning DUPLICATE_NAME: Tables "a", "a" share a physical name',
        '  > table a {',
        '  hint: Physical table names must be unique.',
        'dup.erd: 1 error, 1 warning',
        SYNTAX_REFERENCE,
      ),
    );
  });

  it('여러 잃은 범위의 dropped 문장(mixed)', () => {
    const out = runCli(['check', 'mixed.erd'], SAMPLES).stdout;
    expect(out).toContain(
      'mixed.erd:3:15: error ERD33: unknown attribute "foo"\n  >   id INT [pk, foo]\n  dropped: this column (line 3)\n',
    );
    expect(out).toContain('  dropped: this index (line 5)\n');
    expect(out).toContain('  dropped: this relationship (line 10)\n');
    expect(out).toContain(
      '  dropped: member "zz" of this group; 1 more problem on this line not shown, fix this one and run again\n',
    );
    expect(out).toContain('  dropped: this line\n');
    expect(out).toContain('  dropped: this @pos line\n');
    expect(out).toContain(
      'mixed.erd:14:1: error ERD46: unknown @ext target\n  > @ext route {"laneOffset": "x"}\n  dropped: this @ext line\n',
    );
    expect(runCli(['check', 'key.erd'], SAMPLES).stdout).toContain(
      '  dropped: the value of "route" only\n',
    );
  });

  it('머리줄 문제: dropped nothing과 가려진 문제 수(D1)', () => {
    expect(runCli(['check', 'd1.erd'], SAMPLES).stdout).toContain(
      'd1.erd:1:1: error ERD10: expected the header line "erd 1"\n  > Table users {\n  dropped: nothing; 1 more problem on this line not shown, fix this one and run again\n',
    );
  });

  it('원문 줄 보조 줄은 120글자에서 자른다', () => {
    const out = runCli(['check', 'long.erd'], SAMPLES).stdout;
    const source = out.split('\n').find((row) => row.startsWith('  > ')) ?? '';
    expect(Array.from(source.slice(4)).length).toBe(120);
  });

  it('줄 없는 진단: at: <path>', () => {
    expect(runCli(['check', 'json-struct.erd.json']).stdout).toBe(
      lines(
        'json-struct.erd.json: error ERD92: Invalid schema at $.tables[0].physicalName: expected string',
        '  at: $.tables[0].physicalName',
        '  hint: The value at this path has the wrong type for an erd schema. Fix it as the message says.',
        'json-struct.erd.json: 1 error, 0 warnings',
        SYNTAX_REFERENCE,
      ),
    );
  });

  it('깨끗한 파일은 ok 한 줄', () => {
    expect(runCli(['check', 'clean.erd']).stdout).toBe(
      'clean.erd: ok (2 tables, 4 columns, 1 relationship)\n',
    );
  });
});

describe('글 출력 조각', () => {
  const facts = (over: Partial<DropFacts>): DropFacts => ({
    scope: 'element',
    kind: 'column',
    name: null,
    line: 3,
    count: 0,
    first: null,
    last: null,
    suppressed: 0,
    ...over,
  });

  it('dropped 문장: 이름이 없을 때', () => {
    expect(droppedText(facts({ scope: 'block' }))).toBe('this table and its 0 body lines');
    expect(droppedText(facts({ scope: 'key' }))).toBe('the value of "" only');
    expect(droppedText(facts({ scope: 'member', kind: 'area', name: 'z' }))).toBe(
      'member "z" of this area',
    );
    expect(droppedText(facts({ scope: 'tail' }))).toBe('this @ line');
    expect(droppedText(facts({ scope: 'none', suppressed: 2 }))).toBe(
      'nothing; 2 more problems on this line not shown, fix this one and run again',
    );
  });

  it('제어 문자 이스케이프: U+0000~U+001F, U+007F, U+2028, U+2029', () => {
    expect(escapeControl('a\u0000b\tc\u007fd e f')).toBe(
      'a\\u0000b\\u0009c\\u007fd\\u2028e\\u2029f',
    );
    expect(escapeControl('회원 ok')).toBe('회원 ok');
  });

  it('요약 줄의 단수·복수', () => {
    expect(summaryLine('f', 0, 0)).toBe('f: ok');
    expect(summaryLine('f', 1, 1)).toBe('f: 1 error, 1 warning');
    expect(summaryLine('f', 2, 0)).toBe('f: 2 errors, 0 warnings');
  });

  // SPEC-AGENT-002 design.md §3.3, Q6: 읽은 수는 진단 없는 ok 줄에만, 뒤 넷은 0이 아닐 때만, 1이면 단수
  it('요약 줄의 읽은 수', () => {
    const zero = {
      tables: 0,
      columns: 0,
      relationships: 0,
      indexes: 0,
      groups: 0,
      subjectAreas: 0,
      canvasObjects: 0,
    };
    expect(summaryLine('f', 0, 0, zero)).toBe('f: ok (0 tables, 0 columns, 0 relationships)');
    const one = { ...zero, tables: 1, columns: 1, relationships: 1, indexes: 1 };
    expect(summaryLine('f', 0, 0, { ...one, groups: 1, subjectAreas: 1, canvasObjects: 1 })).toBe(
      'f: ok (1 table, 1 column, 1 relationship, 1 index, 1 group, 1 subject area, 1 canvas object)',
    );
    expect(summaryLine('f', 0, 0, { ...zero, tables: 2, indexes: 3, canvasObjects: 2 })).toBe(
      'f: ok (2 tables, 0 columns, 0 relationships, 3 indexes, 2 canvas objects)',
    );
    expect(summaryLine('f', 0, 1, one)).toBe('f: 0 errors, 1 warning');
  });
});
