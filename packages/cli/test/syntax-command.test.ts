// AC-AGT-004·005 — `erd syntax` 명령과 도움말(SPEC-AGENT-001 REQ-AGT-004·005, design.md §3.1, D-k).
// 실행 파일(dist/cli.js) 쪽 사례는 usage.test.ts에 있다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runCli } from './helpers.js';

const SUMMARY_FILE = readFileSync(new URL('../erd-syntax.txt', import.meta.url), 'utf8');
const USAGE_TAIL = '(usage: erd check [--json] [--format erd|json|yaml] <file> [<file> ...])';

describe('AC-AGT-004 erd syntax', () => {
  it('(4)(1) 인자 없음 → 요약을 표준 출력에 바이트 그대로, 종료 0, 표준 오류 없음', () => {
    expect(runCli(['syntax'])).toEqual({ code: 0, stdout: SUMMARY_FILE, stderr: '' });
  });

  it('(4)(2) syntax extra → 사용법 오류 한 줄, 종료 3, 표준 출력 없음', () => {
    expect(runCli(['syntax', 'extra'])).toEqual({
      code: 3,
      stdout: '',
      stderr: `erd: unexpected argument "extra" ${USAGE_TAIL}\n`,
    });
  });

  it('(4)(3) syntax --json → 사용법 오류 한 줄, 종료 3, 표준 출력 없음', () => {
    expect(runCli(['syntax', '--json'])).toEqual({
      code: 3,
      stdout: '',
      stderr: `erd: unexpected argument "--json" ${USAGE_TAIL}\n`,
    });
  });

  it('인자의 제어 문자는 이스케이프한다', () => {
    expect(runCli(['syntax', 'a\u0007']).stderr).toContain('unexpected argument "a\\u0007"');
  });
});

describe('AC-AGT-005 도움말과 사용법', () => {
  it('(1) --help에 두 칸 들여 쓴 erd syntax 줄이 하나 있고 같은 줄에 한 줄 설명이 있다', () => {
    const help = runCli(['--help']);
    expect(help.code).toBe(0);
    const rows = help.stdout.split('\n').filter((row) => row.trimStart().startsWith('erd syntax'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^ {2}erd syntax +\S.*$/);
    expect(rows[0]).toContain('syntax summary');
  });

  it('사용법 오류 문구는 그대로다(USAGE 상수)', () => {
    expect(runCli(['frobnicate']).stderr).toBe(`erd: unknown command "frobnicate" ${USAGE_TAIL}\n`);
  });
});
