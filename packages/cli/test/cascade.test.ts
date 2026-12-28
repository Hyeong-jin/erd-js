// AC-CLI-020 — 연쇄 원인(REQ-CLI-018, design.md §6.3). 없는 테이블 진단의 이름이 같은 파일에서 실패한 table 줄의
// 이름과 같으면 그 줄을 원인으로 가리킨다.
import { describe, expect, it } from 'vitest';
import { corpus } from '../../core/test/formats/erd-diagnostics.cases.js';
import { runCli, runJson } from './helpers.js';

const input = (id: string): string => {
  const found = corpus.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no corpus case ${id}`);
  return found.input;
};

// X2 백틱 판. 묶음의 X2는 FK `member_id INT`가 nullable이라 table 줄을 고쳐도 FK_NULL_RULE 경고가 남는다.
// (2) "진단이 없다"를 같은 파일로 보려고 FK에 [nn]만 더한 판을 쓴다(줄 번호와 연쇄 모양은 묶음 X2와 같다).
const X2_NN = input('X2').replace('  member_id INT\n', '  member_id INT [nn]\n');

describe('AC-CLI-020 연쇄 원인', () => {
  it('묶음 X2와 [nn] 판 모두 줄 8·10 진단이 줄 2를 원인으로 가리킨다', () => {
    expect(X2_NN).not.toBe(input('X2'));
    for (const text of [input('X2'), X2_NN]) {
      const { doc } = runJson(['schema.erd'], { 'schema.erd': text });
      const lines = (doc.files[0]?.diagnostics ?? [])
        .filter((d) => d.related !== null)
        .map((d) => [d.line, d.related?.line]);
      expect(lines).toEqual([
        [8, 2],
        [10, 2],
      ]);
    }
  });

  it('(1) X2 백틱 판: 줄 8·10 진단의 related가 줄 2, 글 출력에 caused by: line 2', () => {
    const { doc } = runJson(['schema.erd'], { 'schema.erd': X2_NN });
    const diagnostics = doc.files[0]?.diagnostics ?? [];
    const reason = 'the table line failed, so table "회원" was not defined';
    for (const line of [8, 10]) {
      const d = diagnostics.find((x) => x.line === line);
      expect(d?.code).toBe('ERD40');
      expect(d?.related).toEqual({ line: 2, reason });
    }
    // 원인 줄 자신에는 related가 없다
    expect(diagnostics.find((x) => x.line === 2)?.related).toBeNull();
    const text = runCli(['check', 'schema.erd'], { 'schema.erd': X2_NN }).stdout;
    expect(text).toContain(`  caused by: line 2 (${reason})\n`);
    expect(text.match(/caused by: line 2 /g)).toHaveLength(2);
  });

  it('(2) 같은 파일에서 table 회원 줄을 고친 판은 진단이 없다', () => {
    const rows = X2_NN.split('\n');
    rows[1] = 'table `회원` {';
    const { code, doc } = runJson(['schema.erd'], { 'schema.erd': rows.join('\n') });
    expect(doc.files[0]?.diagnostics).toEqual([]);
    expect(code).toBe(0);
  });

  it('(3) 실패한 테이블 줄이 없는 R2는 related가 null', () => {
    const { doc } = runJson(['schema.erd'], { 'schema.erd': input('R2') });
    const d = doc.files[0]?.diagnostics.find((x) => x.code === 'ERD40');
    expect(d).toBeDefined();
    expect(d?.related).toBeNull();
  });

  it('실패한 테이블과 이름이 다른 없는 테이블은 원인을 가리키지 않는다', () => {
    const text = [
      'erd 1',
      'table 회원 {',
      '  id INT [pk]',
      '}',
      'table orders {',
      '  member_id INT',
      '}',
      'rel `손님`(id) ||..o{ orders(member_id)',
    ].join('\n');
    const { doc } = runJson(['schema.erd'], { 'schema.erd': text });
    const d = doc.files[0]?.diagnostics.find((x) => x.code === 'ERD40');
    expect(d?.related).toBeNull();
  });
});
