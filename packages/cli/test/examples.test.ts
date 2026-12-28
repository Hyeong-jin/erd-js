// AC-CLI-018 (2) — 고친 예 바꿔 넣기(REQ-CLI-016, design.md §6.1). 줄 하나만 바꾸면 되는 최악 사례 14개에서
// 첫 진단의 example을 원문의 그 줄 자리에 넣고(여러 줄 예는 그 줄을 여러 줄로) 다시 검사하면 바꾼 줄에 진단이 없어야 한다.
import { describe, expect, it } from 'vitest';
import { corpus } from '../../core/test/formats/erd-diagnostics.cases.js';
import { runJson } from './helpers.js';

/** 줄 하나 사례 14개 */
const LINE_LOCAL = [
  'I2',
  'T9',
  'X8',
  'T7',
  'C13',
  'C22',
  'C21',
  'R13',
  'C20',
  'R8',
  'R9',
  'R10',
  'C8b',
  'D3',
];
/** 표본에 진단이 하나뿐인 사례: 바꾼 뒤 종료 코드가 0 또는 1 */
const SINGLE = new Set([
  'I2',
  'T9',
  'T7',
  'C13',
  'C22',
  'C21',
  'R13',
  'C20',
  'R8',
  'R9',
  'R10',
  'C8b',
]);

const input = (id: string): string => {
  const found = corpus.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no corpus case ${id}`);
  return found.input;
};

/** 첫 진단의 example을 그 줄 자리에 넣고 다시 검사해, 바꾼 줄(들)의 진단과 종료 코드를 돌려준다 */
function replaceAndCheck(text: string) {
  const first = runJson(['schema.erd'], { 'schema.erd': text }).doc.files[0]?.diagnostics[0];
  if (first?.example == null || first.line === null) return null;
  const at = first.line;
  const rows = text.split('\n');
  const replacement = first.example.split('\n');
  rows.splice(at - 1, 1, ...replacement);
  const after = runJson(['schema.erd'], { 'schema.erd': rows.join('\n') });
  const last = at + replacement.length - 1;
  const onReplaced = (after.doc.files[0]?.diagnostics ?? []).filter(
    (d) => d.line !== null && d.line >= at && d.line <= last,
  );
  return { code: after.code, onReplaced };
}

// 관계 바탕 AB의 FK `b.a_id INT`는 nullable이라, 관계 줄을 고치면(R9·R10·R13) 관계가 생기면서 그 줄에
// 검사 결과 경고 FK_NULL_RULE(`||` 부모 + nullable FK)이 난다. 문법 오류가 아니라 고친 줄이 만든 관계의 경고다.
// 그래서 묶음 표본으로는 "바꾼 줄에 오류 진단·문법 진단이 없고 종료 코드 0 또는 1"을 보고,
// R9·R10은 FK에 [nn]을 더한 판으로 "바꾼 줄에 진단이 하나도 없음"을 따로 본다(아래 시험).
const RELATION_FIXES = new Set(['R9', 'R10', 'R13']);
const withNotNullFk = (text: string): string => text.replace('  a_id INT\n', '  a_id INT [nn]\n');

describe('AC-CLI-018 (2) 고친 예 바꿔 넣기', () => {
  for (const id of LINE_LOCAL) {
    it(`${id}: 첫 진단의 example을 넣으면 그 줄(들)에 진단이 없다`, () => {
      const first = runJson(['schema.erd'], { 'schema.erd': input(id) }).doc.files[0]
        ?.diagnostics[0];
      expect(first?.example, id).toEqual(expect.any(String));
      const result = replaceAndCheck(input(id));
      expect(result, id).not.toBeNull();
      const blocking = (result?.onReplaced ?? []).filter(
        (d) => d.severity === 'error' || d.source === 'syntax',
      );
      expect(blocking, id).toEqual([]);
      const warnings = (result?.onReplaced ?? []).map((d) => d.code);
      expect(warnings, id).toEqual(RELATION_FIXES.has(id) ? ['FK_NULL_RULE'] : []);
      if (SINGLE.has(id)) expect(result?.code, id).toBeLessThanOrEqual(1);
    });
  }

  // R13은 on_delete: "SET NULL"이라 FK에 [nn]을 더하면 REL_SET_NULL_NOT_NULL 경고가 나므로 R9·R10만 본다
  it('R9·R10: FK에 [nn]을 더한 판은 바꾼 줄에 진단이 하나도 없고 종료 코드 0', () => {
    for (const id of ['R9', 'R10']) {
      const result = replaceAndCheck(withNotNullFk(input(id)));
      expect(result?.onReplaced, id).toEqual([]);
      expect(result?.code, id).toBe(0);
    }
  });

  it('X8은 건너뛰었던 본문의 오류가 남고, D3는 둘째 쉼표 줄이 남는다', () => {
    const x8 = runJson(['schema.erd'], { 'schema.erd': input('X8') }).doc.files[0];
    const x8Rows = input('X8').split('\n');
    x8Rows.splice(1, 1, x8?.diagnostics[0]?.example ?? '');
    const x8After = runJson(['schema.erd'], { 'schema.erd': x8Rows.join('\n') });
    expect(x8After.code).toBe(2);

    const d3Rows = input('D3').split('\n');
    const d3 = runJson(['schema.erd'], { 'schema.erd': input('D3') }).doc.files[0];
    d3Rows.splice(2, 1, d3?.diagnostics[0]?.example ?? '');
    const d3After = runJson(['schema.erd'], { 'schema.erd': d3Rows.join('\n') });
    expect(d3After.doc.files[0]?.diagnostics.map((d) => d.line)).toEqual([4]);
  });
});
