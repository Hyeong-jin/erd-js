// AC-LAY-003 (SPEC-LAYOUT-001 REQ-LAY-003, design.md §6·§7) — 큰 파일 erd check 시간.
// 입력은 시험 안에서 만든다(큰 픽스처를 커밋하지 않음, plan.md R6). 시간 한도는 넉넉히 5초다.
import { describe, expect, it } from 'vitest';
import { inspectText } from '../src/read.js';

/** 테이블 n개(컬럼 셋)와 `@pos` 줄. 자리는 at(i)이 정한다 */
function bigErd(n: number, at: (i: number) => readonly [number, number]): string {
  const out = ['erd 1'];
  for (let i = 0; i < n; i++) {
    out.push(`table t${i} {`, '  id INT [pk]', '  name VARCHAR(40)', '  note TEXT', '}');
  }
  out.push('---');
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    out.push(`@pos t${i} ${x} ${y}`);
  }
  return `${out.join('\n')}\n`;
}

/** inspectText 한 번의 진단 코드와 걸린 밀리초 */
function timed(text: string): { codes: string[]; ms: number } {
  const start = performance.now();
  const { entries } = inspectText(text, 'erd');
  return { codes: entries.map((e) => e.diagnostic.code), ms: performance.now() - start };
}

const count = (codes: readonly string[], code: string): number =>
  codes.filter((c) => c === code).length;

describe('AC-LAY-003 큰 파일 시간', () => {
  it(
    '(a) 같은 자리 테이블 1,000개: 5초 안, 겹침 20개 + OVERLAP_LIMIT 하나',
    { timeout: 60_000 },
    () => {
      const { codes, ms } = timed(bigErd(1000, () => [0, 0]));
      expect(ms).toBeLessThan(5000);
      expect(count(codes, 'TABLE_OVERLAP')).toBe(20);
      expect(count(codes, 'OVERLAP_LIMIT')).toBe(1);
      expect(codes.length).toBeLessThanOrEqual(50);
    },
  );

  it('(b) 겹치지 않는 격자 테이블 10,000개: 5초 안, 겹침 없음', { timeout: 60_000 }, () => {
    const { codes, ms } = timed(
      bigErd(10_000, (i) => [(i % 100) * 600, Math.floor(i / 100) * 300]),
    );
    expect(ms).toBeLessThan(5000);
    expect(count(codes, 'TABLE_OVERLAP')).toBe(0);
    expect(count(codes, 'OVERLAP_LIMIT')).toBe(0);
  });
});
