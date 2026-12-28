// SPEC-LAYOUT-001 M4 AC-LAY-014·015 — 자리 줄 고치기 patchErdPositions (REQ-LAY-014·015, design.md §5.2).
// 경우마다 기대 글을 바이트까지 적고, 공통 단언으로 (1) 자리 줄 밖 줄의 차례·내용, (4) 다시 읽은 자리,
// (5) 정수 글자, 그리고 serializeErd 결과가 같은지 본다.
import { describe, expect, it } from 'vitest';
import { patchErdPositions } from '../../../src/layout/index.js';
import { parseErd, serializeErd } from '../../../src/model/index.js';
import { getOwn, setOwn } from '../../../src/model/own-property.js';
import type { Schema } from '../../../src/model/types.js';

const BOM = '﻿';
const stripBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

/** 파서가 읽는 그대로의 스키마(BOM은 떼고 읽는다) */
function read(text: string): Schema {
  return parseErd(stripBom(text)).schema;
}

/** 테이블 차례 번호로 바탕 자리를 준다 */
function pos(schema: Schema, index: number, x: number, y: number): void {
  const table = schema.tables[index];
  if (table === undefined) throw new Error(`no table ${index}`);
  table.position = { x, y };
}

/** 영역 탭 자리를 준다 */
function apos(schema: Schema, areaId: string, tableId: string, x: number, y: number): void {
  const area = schema.subjectAreas.find((a) => a.id === areaId);
  if (area === undefined) throw new Error(`no area ${areaId}`);
  const next = { ...area.positions };
  setOwn(next, tableId, { x, y });
  area.positions = next;
}

const isPositionLine = (line: string): boolean => /^[ \t]*@a?pos[ \t]/.test(line);
const contentLines = (text: string): string[] => text.split('\n').map((l) => l.replace(/\r$/, ''));

interface Case {
  name: string;
  input: string;
  edit: (schema: Schema) => void;
  expected: string;
}

const L = (...lines: string[]): string => lines.join('\n');
const CRLF = (...lines: string[]): string => lines.join('\r\n');

const TWO = ['erd 1', 'table a {', '  id BIGINT [pk]', '}', 'table b {', '  id BIGINT [pk]', '}'];

const cases: Case[] = [
  {
    name: '바뀐 자리 줄은 그 자리에서 고치고, 새 @pos는 마지막 @pos 다음',
    input: L(
      ...TWO,
      'table c {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos a 0 0',
      '@pos b 10 10',
      '@meta {"k": 1}',
      '',
    ),
    edit: (s) => {
      pos(s, 1, 300, 0);
      pos(s, 2, 0, 200);
    },
    expected: L(
      ...TWO,
      'table c {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos a 0 0',
      '@pos b 300 0',
      '@pos c 0 200',
      '@meta {"k": 1}',
      '',
    ),
  },
  {
    name: '주석·빈 줄은 그대로, 앞 공백 있는 자리 줄은 앞 공백을 지킨다',
    input: L(
      ...TWO,
      '// 머리 주석',
      '',
      '---',
      '  @pos a 0 0',
      '// 자리 주석',
      '',
      '@pos b 1 1',
      '',
    ),
    edit: (s) => {
      pos(s, 0, 5, 6);
    },
    expected: L(
      ...TWO,
      '// 머리 주석',
      '',
      '---',
      '  @pos a 5 6',
      '// 자리 주석',
      '',
      '@pos b 1 1',
      '',
    ),
  },
  {
    name: 'CRLF 파일은 새 줄도 CRLF, 고친 줄의 CRLF도 그대로',
    input: CRLF(...TWO, '---', '@pos a 0 0', ''),
    edit: (s) => {
      pos(s, 0, 7, 8);
      pos(s, 1, 9, 10);
    },
    expected: CRLF(...TWO, '---', '@pos a 7 8', '@pos b 9 10', ''),
  },
  {
    name: 'BOM은 그대로 둔다',
    input: BOM + L(...TWO, '---', '@pos a 0 0', ''),
    edit: (s) => {
      pos(s, 1, 0, 100);
    },
    expected: BOM + L(...TWO, '---', '@pos a 0 0', '@pos b 0 100', ''),
  },
  {
    name: '따옴표가 필요한 테이블 이름은 직렬화기처럼 백틱으로 쓴다',
    input: L(
      'erd 1',
      'table `order items` {',
      '  id BIGINT [pk]',
      '}',
      'table `pos` {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos `order items` 1 2',
      '',
    ),
    edit: (s) => {
      pos(s, 0, 3, 4);
      pos(s, 1, -5, 6);
    },
    expected: L(
      'erd 1',
      'table `order items` {',
      '  id BIGINT [pk]',
      '}',
      'table `pos` {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos `order items` 3 4',
      '@pos `pos` -5 6',
      '',
    ),
  },
  {
    name: '같은 물리명 테이블 둘은 이름#2 참조로 쓴다',
    input: L(
      'erd 1',
      'table orders {',
      '  id BIGINT [pk]',
      '}',
      'table `orders#2` [name: "orders"] {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos orders 0 0',
      '',
    ),
    edit: (s) => {
      pos(s, 1, 0, 300);
    },
    expected: L(
      'erd 1',
      'table orders {',
      '  id BIGINT [pk]',
      '}',
      'table `orders#2` [name: "orders"] {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@pos orders 0 0',
      '@pos `orders#2` 0 300',
      '',
    ),
  },
  {
    name: '--- 없는 파일은 끝에 ---와 자리 줄',
    input: L(...TWO, ''),
    edit: (s) => {
      pos(s, 0, 0, 0);
      pos(s, 1, 400, 0);
    },
    expected: L(...TWO, '---', '@pos a 0 0', '@pos b 400 0', ''),
  },
  {
    name: '--- 없고 끝 줄바꿈도 없는 파일은 줄바꿈을 하나 더한 뒤 ---와 자리 줄',
    input: L(...TWO),
    edit: (s) => {
      pos(s, 0, 1, 1);
    },
    expected: L(...TWO, '---', '@pos a 1 1'),
  },
  {
    name: '---만 있고 끝 줄바꿈이 없는 파일은 줄바꿈을 더한 뒤 자리 줄',
    input: L(...TWO, '---'),
    edit: (s) => {
      pos(s, 0, 0, 0);
      pos(s, 1, 0, 120);
    },
    expected: L(...TWO, '---', '@pos a 0 0', '@pos b 0 120'),
  },
  {
    name: '본문 사이에 흩어진 @pos: 고친 줄은 제자리, 새 줄은 마지막 @pos 다음',
    input: L(
      'erd 1',
      'table a {',
      '  id BIGINT [pk]',
      '}',
      '@pos a 0 0',
      'table b {',
      '  id BIGINT [pk]',
      '}',
      '@pos b 5 5',
      'table c {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@meta {"k": 1}',
      '',
    ),
    edit: (s) => {
      pos(s, 0, 10, 0);
      pos(s, 2, 20, 0);
    },
    expected: L(
      'erd 1',
      'table a {',
      '  id BIGINT [pk]',
      '}',
      '@pos a 10 0',
      'table b {',
      '  id BIGINT [pk]',
      '}',
      '@pos b 5 5',
      '@pos c 20 0',
      'table c {',
      '  id BIGINT [pk]',
      '}',
      '---',
      '@meta {"k": 1}',
      '',
    ),
  },
  {
    name: '끝 줄바꿈 없는 파일: 마지막 @pos 다음에 줄바꿈을 더하고 새 줄',
    input: L(...TWO, '---', '@pos a 0 0'),
    edit: (s) => {
      pos(s, 1, 0, 50);
    },
    expected: L(...TWO, '---', '@pos a 0 0', '@pos b 0 50'),
  },
  {
    name: '@pos가 없으면 --- 뒤 첫 끝 구역 줄 앞',
    input: L(...TWO, '// 끝 구역', '---', '// 자리 앞 주석', '@meta {"k": 1}', ''),
    edit: (s) => {
      pos(s, 0, 0, 0);
      pos(s, 1, 0, 90);
    },
    expected: L(
      ...TWO,
      '// 끝 구역',
      '---',
      '// 자리 앞 주석',
      '@pos a 0 0',
      '@pos b 0 90',
      '@meta {"k": 1}',
      '',
    ),
  },
  {
    name: '@apos: 같은 영역 마지막 @apos 다음, 다른 영역은 마지막 @apos 다음, 바뀐 줄은 제자리',
    input: L(
      ...TWO,
      'table c {',
      '  id BIGINT [pk]',
      '}',
      'area x "X" { a, b }',
      'area y "Y" { c }',
      '---',
      '@pos a 0 0',
      '@apos x a 1 1',
      '@meta {"k": 1}',
      '',
    ),
    edit: (s) => {
      apos(s, 'x', 'a', 2, 2);
      apos(s, 'x', 'b', 3, 3);
      apos(s, 'y', 'c', 4, 4);
    },
    expected: L(
      ...TWO,
      'table c {',
      '  id BIGINT [pk]',
      '}',
      'area x "X" { a, b }',
      'area y "Y" { c }',
      '---',
      '@pos a 0 0',
      '@apos x a 2 2',
      '@apos x b 3 3',
      '@apos y c 4 4',
      '@meta {"k": 1}',
      '',
    ),
  },
  {
    name: '@apos가 없으면 마지막 @pos 다음(이번에 더한 @pos 포함)',
    input: L(...TWO, 'area x "X" { a }', '---', '@meta {"k": 1}', ''),
    edit: (s) => {
      pos(s, 0, 0, 0);
      apos(s, 'x', 'a', 8, 8);
    },
    expected: L(
      ...TWO,
      'area x "X" { a }',
      '---',
      '@pos a 0 0',
      '@apos x a 8 8',
      '@meta {"k": 1}',
      '',
    ),
  },
  {
    name: '같은 테이블 @pos가 둘이면 첫 줄만 고친다(파서가 첫 줄을 씀, 오류 51)',
    input: L(...TWO, '---', '@pos a 0 0', '@pos b 1 1', '@pos a 9 9', ''),
    edit: (s) => {
      pos(s, 0, 50, 60);
    },
    expected: L(...TWO, '---', '@pos a 50 60', '@pos b 1 1', '@pos a 9 9', ''),
  },
  {
    name: '주석 속 @pos는 자리 줄이 아니다',
    input: L('erd 1', 'table a {', '  id BIGINT [pk]', '}', '// @pos a 1 1', '---', ''),
    edit: (s) => {
      pos(s, 0, 2, 3);
    },
    expected: L(
      'erd 1',
      'table a {',
      '  id BIGINT [pk]',
      '}',
      '// @pos a 1 1',
      '---',
      '@pos a 2 3',
      '',
    ),
  },
];

describe('AC-LAY-014 patchErdPositions', () => {
  it('경우가 12개 이상이다', () => {
    expect(cases.length).toBeGreaterThanOrEqual(12);
  });

  for (const c of cases) {
    it(c.name, () => {
      const schema = read(c.input);
      c.edit(schema);
      const out = patchErdPositions(c.input, schema);
      expect(out).toBe(c.expected);

      // (1) 자리 줄 밖의 줄은 차례와 내용이 같다(`---` 없는 파일에 더한 `---`는 뺀다)
      const added = !contentLines(c.input).includes('---');
      expect(
        contentLines(out).filter((l) => !isPositionLine(l) && !(added && l === '---')),
      ).toEqual(contentLines(c.input).filter((l) => !isPositionLine(l)));
      // (4) 다시 읽은 자리가 준 자리와 같다
      const again = read(out);
      expect(again.tables.map((t) => t.position)).toEqual(schema.tables.map((t) => t.position));
      for (const area of schema.subjectAreas) {
        const back = again.subjectAreas.find((a) => a.id === area.id);
        for (const id of area.tableIds) {
          expect(getOwn(back?.positions, id), `${area.id}/${id}`).toEqual(
            getOwn(area.positions, id),
          );
        }
      }
      // (5) 자리 줄의 숫자는 정수 글자
      for (const line of contentLines(out).filter(isPositionLine)) {
        expect(line, line).toMatch(/ -?\d+ -?\d+$/);
      }
      // 고친 파일을 직렬화한 결과는 같은 스키마를 직렬화한 결과와 같다
      expect(serializeErd(again)).toBe(serializeErd(schema));
    });
  }

  it('입력 스키마를 바꾸지 않는다', () => {
    const input = L(...TWO, '---', '@pos a 0 0', '');
    const schema = read(input);
    pos(schema, 1, 4, 4);
    const before = JSON.stringify(schema);
    patchErdPositions(input, schema);
    expect(JSON.stringify(schema)).toBe(before);
  });
});

describe('AC-LAY-015 바뀐 자리가 없으면 그대로', () => {
  const inputs: [string, string][] = [
    [
      '모든 자리가 있는 파일',
      L(
        ...TWO,
        'area x "X" { a }',
        '---',
        '@pos a 0 0',
        '@pos b 300 0',
        '@apos x a 5 5',
        '@meta {"k": 1}',
        '',
      ),
    ],
    ['CRLF·BOM 파일', BOM + CRLF(...TWO, '---', '  @pos a 0 0', '@pos b 1.0 2', '')],
    ['끝 줄바꿈 없는 파일', L(...TWO, '---', '@pos a 0 0', '@pos b 300 0')],
    ['테이블 0개 파일', L('erd 1', '')],
  ];
  for (const [name, input] of inputs) {
    it(name, () => {
      expect(patchErdPositions(input, read(input))).toBe(input);
    });
  }
});
