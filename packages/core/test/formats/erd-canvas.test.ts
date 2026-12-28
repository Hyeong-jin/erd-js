// 캔버스 물건의 .erd 문법 (SPEC-CANVAS-001 REQ-CAN-002·003, design.md §2.3·§2.5, AC-CAN-002·003).
// 물건 선언 줄은 마지막 area 줄 다음, 자리 줄(@box·@line)은 마지막 @pos·@apos 다음, 물건 @ext는 맨 끝.
// 잘못 쓴 물건 줄은 줄마다 진단 하나를 내고 나머지 문서는 그대로 읽는다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { canvasFixture, isCanonical } from '../support/canvas-fixture.js';
import { templateCodes } from './erd-diagnostics.cases.js';

const C0_ERD = serializeErd(canvasFixture());

/** C0 .erd 글의 한 줄을 바꾸거나(대신 줄) 지운다(null) */
function edit(text: string, find: string, replace: string | null): string {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(find));
  if (at < 0) throw new Error(`no line starts with ${find}`);
  if (replace === null) lines.splice(at, 1);
  else lines[at] = replace;
  return lines.join('\n');
}

/** 앞 줄 다음에 줄을 끼운다 */
function insertAfter(text: string, find: string, line: string): string {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(find));
  if (at < 0) throw new Error(`no line starts with ${find}`);
  lines.splice(at + 1, 0, line);
  return lines.join('\n');
}

const counts = (s: Schema) => ({
  tables: s.tables.length,
  relationships: s.relationships.length,
  groups: s.groups.length,
  areas: s.subjectAreas.length,
});

describe('AC-CAN-002 .erd 왕복', () => {
  it('AC-CAN-002 (1) C0를 .erd로 쓰고 다시 읽으면 깊은 같음, 진단 0개, 두 번째 출력이 같다', () => {
    const c0 = canvasFixture();
    const back = parseErd(C0_ERD);
    expect(back.errors).toEqual([]);
    expect(back.schema.canvasObjects).toEqual(c0.canvasObjects);
    expect(serializeErd(back.schema)).toBe(C0_ERD);
  });

  it('AC-CAN-002 (2) C0를 JSON으로 쓰고 다시 읽으면 깊은 같음, 두 번째 출력이 같다', () => {
    const c0 = canvasFixture();
    const first = serializeJsonSchema(c0);
    const back = parseJsonSchema(first);
    expect(back.canvasObjects).toEqual(c0.canvasObjects);
    expect(serializeJsonSchema(back)).toBe(first);
  });

  it('AC-CAN-002 (3) T1: 빈 글 메모·깃발 없는 도형·공백 둘·120.0·-0도 읽기→쓰기→읽기가 같은 바른 꼴이다', () => {
    let t1 = insertAfter(C0_ERD, 'line line_1', 'note note_2 "" [size: 14]');
    t1 = insertAfter(t1, 'shape shape_1', 'shape shape_2 rect ""  [back,  border: 1]');
    t1 = insertAfter(t1, '@line line_1', '@box note_2 120.0 -0 100 60');
    t1 = insertAfter(t1, '@box note_2', '@box shape_2 0 0 100 60');
    const a = parseErd(t1);
    expect(a.errors).toEqual([]);
    expect(isCanonical(a.schema)).toBe(true);
    const note2 = a.schema.canvasObjects?.find((o) => o.id === 'note_2');
    expect(note2).toEqual({
      id: 'note_2',
      kind: 'note',
      x: 120,
      y: 0,
      w: 100,
      h: 60,
      fontSize: 14,
    });
    const b = parseErd(serializeErd(a.schema));
    expect(b.errors).toEqual([]);
    expect(b.schema).toEqual(a.schema);
  });

  it('AC-CAN-002 (5) 선언 줄은 마지막 area 다음 --- 앞, 자리 줄은 마지막 @pos 다음 @id 앞, 첫 줄은 erd 1', () => {
    const lines = C0_ERD.split('\n');
    const index = (prefix: string): number => lines.findIndex((l) => l.startsWith(prefix));
    const lastIndex = (prefix: string): number =>
      lines.map((l) => l.startsWith(prefix)).lastIndexOf(true);
    expect(lines[0]).toBe('erd 1');
    expect(index('note note_1')).toBe(lastIndex('area ') + 1);
    expect(index('line line_1')).toBe(index('---') - 1);
    expect(index('@box note_1')).toBe(lastIndex('@pos ') + 1);
    expect(index('@line line_1')).toBe(index('@id ') - 1);
    expect(['note note_1', 'shape shape_1', 'text text_1', 'line line_1'].map(index)).toEqual(
      [0, 1, 2, 3].map((i) => index('note note_1') + i),
    );
  });

  it('AC-CAN-002 (4) 이름이 obj인 테이블·컬럼 @ext와 물건 @ext obj가 각자 제 대상에 붙고 바이트 그대로 왕복한다', () => {
    const t2 = readFileSync(new URL('./fixtures/canvas-obj-table.erd', import.meta.url), 'utf8');
    const read = parseErd(t2);
    expect(read.errors).toEqual([]);
    expect(serializeErd(read.schema)).toBe(t2);
    const obj = read.schema.tables.find((t) => t.id === 'obj');
    expect(obj?.extra).toEqual({ t: 1 });
    expect(obj?.columns.find((c) => c.id === 'obj.x')?.extra).toEqual({ c: 2 });
    expect(read.schema.canvasObjects?.find((o) => o.id === 'note_1')?.extra).toEqual({ o: 3 });
  });
});

describe('AC-CAN-003 잘못된 물건 줄의 진단', () => {
  const variants: Array<[string, number, () => string]> = [
    [
      'V1',
      33,
      () => edit(edit(C0_ERD, 'note note_1', 'note note_1 "할 일" [zzz]'), '@box note_1', null),
    ],
    ['V2', 78, () => insertAfter(C0_ERD, 'line line_1', 'note customer "dup"')],
    [
      'V3',
      63,
      () =>
        edit(
          edit(
            C0_ERD,
            'text text_1',
            'text text_1 "1단계 — 주문 받기" [area: "nope", size: 24, align: "center"]',
          ),
          '@box text_1',
          null,
        ),
    ],
    ['V4', 66, () => insertAfter(C0_ERD, '@line line_1', '@box zz 0 0 100 60')],
    ['V5', 66, () => insertAfter(C0_ERD, '@line line_1', '@box line_1 0 0 100 60')],
    ['V6', 67, () => insertAfter(C0_ERD, '@line line_1', '@box note_1 0 0 100 60')],
    ['V7', 68, () => edit(C0_ERD, '@line line_1', '@line line_1 nope (400 300)')],
    ['V8', 69, () => edit(C0_ERD, '@box note_1', null)],
    [
      'V9',
      79,
      () =>
        edit(
          edit(
            C0_ERD,
            'note note_1',
            'note note_1 "할 일\\n색인 보기" [fill: "yellow", size: 15, bold]',
          ),
          '@box note_1',
          null,
        ),
    ],
  ];

  for (const [name, code, make] of variants) {
    it(`AC-CAN-003 ${name}: 진단이 정확히 하나이고 코드 ${code}, 메시지는 그 코드 틀에만 맞는다`, () => {
      const result = parseErd(make());
      expect(result.errors.map((e) => e.code)).toEqual([code]);
      expect(templateCodes(result.errors[0]?.message ?? '')).toEqual([code]);
      // 그 물건 밖의 요소 수는 C0와 같다
      expect(counts(result.schema)).toEqual(counts(canvasFixture()));
      expect(result.errors.some((e) => e.code === 61 || e.code === 71)).toBe(false);
    });
  }

  it('AC-CAN-003 값 오류의 갈림: [size: "big"]은 34, [size: 14, size: 16]은 31', () => {
    const big = edit(
      edit(C0_ERD, 'note note_1', 'note note_1 "x" [size: "big"]'),
      '@box note_1',
      null,
    );
    expect(parseErd(big).errors.map((e) => e.code)).toEqual([34]);
    const twice = edit(
      edit(C0_ERD, 'note note_1', 'note note_1 "x" [size: 14, size: 16]'),
      '@box note_1',
      null,
    );
    expect(parseErd(twice).errors.map((e) => e.code)).toEqual([31]);
  });

  it('AC-CAN-003 V1에서 @box 줄을 남기면 진단이 둘(33, 66)이다', () => {
    const v1 = edit(C0_ERD, 'note note_1', 'note note_1 "할 일" [zzz]');
    expect(parseErd(v1).errors.map((e) => e.code)).toEqual([33, 66]);
  });

  it('AC-CAN-003 물건 @ext 줄이 둘이면 둘째 줄에 55 하나이고 첫 줄의 extra가 남는다', () => {
    let text = `${C0_ERD}@ext obj note_1 {"a":1}\n`;
    text = `${text}@ext obj note_1 {"b":2}\n`;
    const result = parseErd(text);
    expect(result.errors.map((e) => e.code)).toEqual([55]);
    expect(result.schema.canvasObjects?.find((o) => o.id === 'note_1')?.extra).toEqual({ a: 1 });
  });
});
