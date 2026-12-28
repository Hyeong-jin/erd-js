// 힌트 목록의 줄 모양 변형과 고친 예(design.md §6.1, 결정 DD14). 묶음에 없는 모양을 직접 만든 입력으로 본다.
// 예의 정확성(바꿔 넣으면 진단이 사라짐)은 examples.test.ts가 판정한다. 여기서는 고른 변형과 만든 글을 본다.
import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '../src/read.js';
import { pickHint } from '../src/hints.js';
import { lines, runJson } from './helpers.js';

const H = 'erd 1';
const AB = ['table a {', '  id INT [pk]', '}', 'table b {', '  id INT [pk]', '  a_id INT', '}'];

/** 입력의 진단 목록 */
function diagnostics(...rows: string[]) {
  return runJson(['schema.erd'], { 'schema.erd': lines(...rows) }).doc.files[0]?.diagnostics ?? [];
}
const first = (...rows: string[]) => diagnostics(...rows)[0];

describe('관계 줄 변형', () => {
  it('DBML Ref의 < 는 왼쪽이 부모, - 는 일대일', () => {
    expect(first(H, ...AB, 'Ref: a.id < b.a_id')?.example).toBe('rel a(id) ||..o{ b(a_id)');
    expect(first(H, ...AB, 'Ref: a.id - b.a_id')?.example).toBe('rel a(id) ||..|| b(a_id)');
  });

  it('다른 도구의 관계 줄은 기호가 관계 기호 16개 가운데 하나일 때만 rel 줄로 바꾼다', () => {
    expect(first(H, ...AB, 'a(id) ||..o{ b(a_id)')?.example).toBe('rel a(id) ||..o{ b(a_id)');
    expect(first(H, ...AB, 'a -->>-- b')?.example).toBeNull();
  });
});

describe('주석과 최상위 줄 변형', () => {
  it('닫히지 않은 /* 주석은 안내만, 한 줄 /* */ 는 // 예', () => {
    const open = first(H, '/* hello', ...AB);
    expect(open?.hint).toContain('Block comments');
    expect(open?.example).toBeNull();
  });

  it('SQL DDL 줄은 table 블록 모양을 안내한다', () => {
    expect(first(H, 'create table a (id INT);')?.hint).toContain('SQL DDL is not .erd.');
  });
});

describe('본문 줄 변형', () => {
  it('unique index 줄에 속성 목록이 있으면 그 앞에 unique를 더한다', () => {
    const d = first(H, 'table a {', '  id INT [pk]', '  unique index ux (id) [name: "x"]', '}');
    expect(d?.example).toBe('  index ux (id) [unique, name: "x"]');
  });

  it('한 줄 테이블의 컬럼이 쉼표로 여럿이면 줄마다 하나씩', () => {
    const d = first(H, 'table a { id INT [pk], b VARCHAR(10, 2) }');
    expect(d?.example).toBe(['table a {', '  id INT [pk]', '  b VARCHAR(10, 2)', '}'].join('\n'));
  });

  it('NOT NULL 뒤붙임은 속성 목록이 이미 있으면 예를 만들지 않는다', () => {
    const d = first(H, 'table a {', '  n INT [pk] NOT NULL', '}');
    expect(d?.hint).toContain('NOT NULL is the attribute nn');
    expect(d?.example).toBeNull();
  });

  it('따옴표 안의 // 는 주석이 아니다', () => {
    const d = first(H, 'table a {', '  id INT "a // b" x', '}');
    expect(d?.example ?? '').not.toContain('"a');
  });

  it('index 줄의 컬럼 목록에 괄호가 없으면 괄호로 감싼다', () => {
    expect(first(H, 'table a {', '  id INT [pk]', '  index ix id [unique]', '}')?.example).toBe(
      '  index ix (id) [unique]',
    );
    expect(first(H, 'table a {', '  id INT [pk]', '  index ix', '}')?.example).toBeNull();
  });

  it('테이블 노트 줄은 [note: …] 속성을 안내한다', () => {
    expect(first(H, 'table a {', '  Note: "x"', '}')?.hint).toContain('[note: "…"]');
  });
});

describe('속성 변형', () => {
  it('값 종류별 안내: bool, number', () => {
    expect(first(H, 'table a {', '  a INT [unique: "yes"]', '}')?.hint).toContain('is a flag');
    expect(first(H, 'table a {', '  a DECIMAL [precision: "x"]', '}')?.hint).toContain(
      'takes a number',
    );
  });

  it('속성을 지워 목록이 비면 목록과 그 앞 공백을 지운다', () => {
    expect(first(H, 'table a [bogus]{', '  id INT [pk]', '}')?.example).toBe('table a {');
  });

  it('작은따옴표 값은 큰따옴표 문자열로', () => {
    expect(first(H, 'table a {', "  a INT [pk, note: 'hi']", '}')?.example).toBe(
      '  a INT [pk, note: "hi"]',
    );
  });
});

describe('이름 변형', () => {
  it('닫히지 않은 백틱 이름', () => {
    expect(first(H, 'table `abc {', '}')?.hint).toContain('backtick');
  });

  it('비슷한 이름이 줄에 두 번 나오면 어느 것인지 몰라 예를 만들지 않는다', () => {
    const d = first(H, 'table member {', '  id INT [pk]', '}', 'rel membr ||..o{ membr');
    expect(d?.suggestion).toBe('member');
    expect(d?.example).toBeNull();
  });

  it('제안한 이름이 식별자가 아니면 백틱으로 쓴다', () => {
    const d = first(H, 'table `회원s` {', '  id INT [pk]', '}', '---', '@pos `회원` 0 0');
    expect(d?.code).toBe('ERD40');
    expect(d?.suggestion).toBe('회원s');
    expect(d?.example).toBe('@pos `회원s` 0 0');
  });

  it('파일마다 앞 100개 진단만 제안을 찾는다', () => {
    const rows = [H, 'table member {', '  id INT [pk]', '}', '---'];
    for (let i = 0; i < 101; i++) rows.push(`@dbtype membr.id mysql INT${i}`);
    const found = diagnostics(...rows).filter((d) => d.code === 'ERD40');
    expect(found).toHaveLength(101);
    expect(found[99]?.suggestion).toBe('member');
    expect(found[100]?.suggestion).toBeNull();
  });
});

describe('AC-CAN-003 캔버스 물건 줄 진단의 안내', () => {
  // SPEC-CANVAS-001 acceptance.md AC-CAN-003 변형 V1~V9를 작은 문서로 줄인 것. 진단 하나와 그 코드의 고유 안내가 나온다
  const HEAD = [H, 'table customer {', '  id INT [pk]', '}', 'area sales "sales" { customer }'];
  const NOTE = 'note note_1 "memo" [size: 16]';
  const SHAPE = 'shape shape_1 rect "box"';
  const LINE = 'line line_1 [arrow: "both"]';
  const BOXES = [
    '@box note_1 0 0 200 120',
    '@box shape_1 400 0 160 100',
    '@line line_1 shape_1 (400 300)',
  ];
  const doc = (decls: string[], tail: string[]) => [...HEAD, ...decls, '---', ...tail];
  const variants: Array<[string, string, string[]]> = [
    ['V1', 'ERD33', doc(['note note_1 "memo" [zzz]', SHAPE, LINE], BOXES.slice(1))],
    ['V2', 'ERD78', doc([NOTE, SHAPE, LINE, 'note customer "dup"'], BOXES)],
    ['V3', 'ERD63', doc([NOTE, SHAPE, LINE, 'text text_1 "t" [area: "nope"]'], BOXES)],
    ['V4', 'ERD66', doc([NOTE, SHAPE, LINE], [...BOXES, '@box zz 0 0 100 60'])],
    ['V5', 'ERD66', doc([NOTE, SHAPE, LINE], [...BOXES, '@box line_1 0 0 100 60'])],
    ['V6', 'ERD67', doc([NOTE, SHAPE, LINE], [...BOXES, '@box note_1 0 0 100 60'])],
    [
      'V7',
      'ERD68',
      doc([NOTE, SHAPE, LINE], [...BOXES.slice(0, 2), '@line line_1 nope (400 300)']),
    ],
    ['V8', 'ERD69', doc([NOTE, SHAPE, LINE], BOXES.slice(1))],
    ['V9', 'ERD79', doc(['note note_1 "memo" [size: 15]', SHAPE, LINE], BOXES.slice(1))],
  ];
  const generic = pickHint({
    d: { code: 'SOME_NEW_CODE', details: {} } as unknown as Diagnostic,
    line: 'x',
    inBody: false,
    format: 'erd',
    suggestion: null,
  }).hint;

  for (const [name, code, rows] of variants) {
    it(`AC-CAN-003 ${name}: 진단 하나 ${code}, 일반 안내가 아닌 그 코드의 안내가 붙는다`, () => {
      const all = diagnostics(...rows);
      expect(all.map((d) => d.code)).toEqual([code]);
      expect(all[0]?.hint).toBeTruthy();
      expect(all[0]?.hint).not.toBe(generic);
    });
  }
});

describe('형식과 목록 밖 코드', () => {
  it('JSON·YAML의 DUPLICATE_TABLE_ID는 .erd 줄 대신 id를 안내한다', () => {
    const doc = runJson(['t3-duplicate.erd.json', 't3-duplicate.erd.yaml']).doc;
    for (const file of doc.files) {
      const d = file.diagnostics.find((x) => x.code === 'DUPLICATE_TABLE_ID');
      expect(d?.hint).toBe('Table IDs must be unique. Change one "id".');
    }
  });

  it('힌트 목록에 없는 코드는 일반 안내', () => {
    const d = { code: 'SOME_NEW_CODE', details: {} } as unknown as Diagnostic;
    const picked = pickHint({ d, line: 'x', inBody: false, format: 'erd', suggestion: null });
    expect(picked.hint).toContain('run erd check again');
    expect(picked.example).toBeNull();
  });
});
