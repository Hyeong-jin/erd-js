// AC-CLI-013 (4) — 황금 출력(REQ-CLI-011, design.md §7 "CLI 쪽"). 최악 사례와 의미 변화 사례 30개(SPEC-AREA-001 §12.1로 @apos 넷 더함)의 글 출력을
// test/golden/<id>.txt와 바이트 단위로 비교한다. 입력은 core 경계 사례 묶음(erd-diagnostics.cases.ts)의 그 사례이고
// 표본 파일 이름은 schema.erd다(design.md §4.2).
// 황금 파일을 다시 만들 때만 `UPDATE_GOLDEN=1`로 돌린다. 다시 만든 파일은 눈으로 검토하고 커밋한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { corpus, coverageCases } from '../../core/test/formats/erd-diagnostics.cases.js';
import { runCli } from './helpers.js';

const GOLDEN_IDS = [
  'I2',
  'T3',
  'T9',
  'X8',
  'T7',
  'C13',
  'C22',
  'C21',
  'R13',
  'C20',
  'I5',
  'R8',
  'R9',
  'R10',
  'C8b',
  'D3',
  'X2',
  'X5',
  'X4',
  'D1',
  'T5',
  'R7',
  'C24',
  'I1',
  'R4b',
  'C25',
  // SPEC-AREA-001 §12.1 AC-AREA-023: @apos 오류 골든 넷(63·40·64·65)
  'K63',
  'K40',
  'K64',
  'K65',
  // SPEC-CANVAS-001 §12.1: 캔버스 물건 오류 골든 일곱(66~69·78·79·80)
  'K66',
  'K67',
  'K68',
  'K69',
  'K78',
  'K79',
  'K80',
] as const;

const golden = (id: string): URL => new URL(`./golden/${id}.txt`, import.meta.url);

describe('AC-CLI-013 (4) 황금 출력', () => {
  // SPEC-AREA-001 §12.1: @apos 골든 넷을 더해 26 → 30. SPEC-CANVAS-001 §12.1: 물건 골든 일곱을 더해 37
  it('사례 37개', () => {
    expect(new Set(GOLDEN_IDS).size).toBe(37);
  });

  for (const id of GOLDEN_IDS) {
    it(`${id}: 글 출력이 golden/${id}.txt와 바이트가 같다`, () => {
      // SPEC-AREA-001 §12.1: @apos 사례(K63·K40·K64·K65)는 코드 덮기 묶음(coverageCases)에 있다
      const found = [...corpus, ...coverageCases].find((c) => c.id === id);
      expect(found, id).toBeDefined();
      const out = runCli(['check', 'schema.erd'], { 'schema.erd': found?.input ?? '' }).stdout;
      if (process.env['UPDATE_GOLDEN'] === '1') writeFileSync(golden(id), out);
      expect(out).toBe(readFileSync(golden(id), 'utf8'));
    });
  }

  it('I2·T9·T3 출력의 핵심 줄', () => {
    const text = (id: string): string => readFileSync(golden(id), 'utf8');
    expect(text('I2')).toContain('  example:   index ux_member_ab (a, b) [unique]\n');
    expect(text('T9')).toContain('  dropped: table "회원" and its 2 body lines (lines 3-4)\n');
    expect(text('T3')).toContain('schema.erd:5:1: error DUPLICATE_TABLE_ID:');
    // 신호가 없는 사례는 ok로 고정한다(알려진 한계)
    // SPEC-AGENT-002: ok 줄에 읽은 수가 붙는다
    expect(text('R4b')).toBe('schema.erd: ok (2 tables, 3 columns, 1 relationship)\n');
    expect(text('C25')).toBe('schema.erd: ok (1 table, 2 columns, 0 relationships)\n');
  });

  it('원문 줄은 앞뒤 공백을 그대로 둔다(design.md §4.1, 사용자 결정 2026-11-21)', () => {
    expect(readFileSync(golden('I2'), 'utf8')).toContain(
      '  >   unique index ux_member_ab (a, b)\n',
    );
  });
});
