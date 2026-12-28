// 오래된 빌드와의 호환 (SPEC-CANVAS-001 REQ-CAN-025, design.md §2.6, AC-CAN-025 (4)).
// 이 SPEC 전 파서 사본(fixtures/parse-e9c0fbf)으로 C0 .erd를 읽으면 물건 줄만 진단과 함께 버리고 나머지는 모두 남는다.
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '../../src/model/index.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { parseErd as parseOld } from './fixtures/parse-e9c0fbf/parse.js';

/** C0 .erd에 note_1의 `@ext obj` 줄 하나를 더한 글 */
function c0Text(): string {
  return `${serializeErd(canvasFixture()).trimEnd()}\n@ext obj note_1 {"x-mark":1}\n`;
}

describe('AC-CAN-025 (4) 이 SPEC 전 파서로 C0 읽기', () => {
  it('AC-CAN-025 (4) 물건 선언 줄 = 코드 13, @box·@line = 코드 14, @ext obj = 코드 76. 줄마다 진단 하나', () => {
    const text = c0Text();
    const lines = text.split('\n');
    const lineOf = (n: number): string => lines[n - 1] as string;
    const { errors } = parseOld(text);
    const declared = lines.flatMap((l, i) => (/^(?:note|shape|text|line) /.test(l) ? [i + 1] : []));
    const places = lines.flatMap((l, i) => (/^@(?:box|line) /.test(l) ? [i + 1] : []));
    const ext = lines.flatMap((l, i) => (l.startsWith('@ext obj ') ? [i + 1] : []));
    // C0: 물건 넷, 자리 줄 넷(메모·도형·글자 @box, 선 @line), @ext obj 하나
    expect(declared).toHaveLength(4);
    expect(places).toHaveLength(4);
    expect(ext).toHaveLength(1);
    const codeAt = new Map(errors.map((e) => [e.line, e.code]));
    expect(errors).toHaveLength(declared.length + places.length + ext.length);
    for (const n of declared) expect([lineOf(n), codeAt.get(n)]).toEqual([lineOf(n), 13]);
    for (const n of places) expect([lineOf(n), codeAt.get(n)]).toEqual([lineOf(n), 14]);
    for (const n of ext) expect([lineOf(n), codeAt.get(n)]).toEqual([lineOf(n), 76]);
  });

  it('AC-CAN-025 (4) 테이블·관계·그룹·영역은 모두 남고 지금 파서의 결과와 같다(물건만 빠짐)', () => {
    const old = parseOld(c0Text()).schema;
    const now = parseErd(serializeErd(canvasFixture()));
    expect(now.errors).toEqual([]);
    expect(old.tables).toEqual(now.schema.tables);
    expect(old.relationships).toEqual(now.schema.relationships);
    expect(old.groups).toEqual(now.schema.groups);
    expect(old.subjectAreas).toEqual(now.schema.subjectAreas);
    expect(old.canvasObjects ?? []).toEqual([]);
  });
});
