// AC-AGT-006 — `erd check` 글 출력 끝의 안내 줄(SPEC-AGENT-001 REQ-AGT-006, design.md §3.2, 사용자 결정 10).
// (9) 특성: 바꾸기 전(e9c430c 계열) 코드로 남긴 황금 사례 26개의 `--json` 출력(fixtures/json-before/)과 지금 출력이 바이트가 같다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { corpus } from '../../core/test/formats/erd-diagnostics.cases.js';
import { runCli } from './helpers.js';
import type { JsonDoc } from './helpers.js';

/** golden.test.ts의 황금 사례 26개(같은 차례) */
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
] as const;

const before = (id: string): URL => new URL(`./fixtures/json-before/${id}.json`, import.meta.url);

const inputOf = (id: string): string => {
  const found = corpus.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no corpus case ${id}`);
  return found.input;
};

const REFERENCE = 'syntax reference: npx @erd-js/cli syntax';

/** 오류 하나(모르는 속성 foo, ERD33) */
const ONE_ERROR = 'erd 1\ntable a {\n  id INT [pk, foo]\n}\n';
/** 오류 둘이 든 다른 파일 */
const TWO_ERRORS = 'erd 1\ntable b {\n  id INT [pk, bar]\n  name TEXT [baz]\n}\n';

const count = (text: string, part: string): number => text.split(part).length - 1;
const lastRows = (text: string, n: number): string[] =>
  text.replace(/\n$/, '').split('\n').slice(-n);

describe('AC-AGT-006 안내 줄', () => {
  it('(1) 오류 든 파일 하나: 마지막 줄이 안내 줄, 그 앞 줄이 요약 줄, 한 번', () => {
    const result = runCli(['check', 'a.erd'], { 'a.erd': ONE_ERROR });
    expect(result.code).toBe(2);
    expect(lastRows(result.stdout, 2)).toEqual(['a.erd: 1 error, 0 warnings', REFERENCE]);
    expect(count(result.stdout, 'syntax reference')).toBe(1);
  });

  it('(2) 오류 든 파일 둘: b.erd 요약 줄 뒤에 한 번만', () => {
    const result = runCli(['check', 'a.erd', 'b.erd'], { 'a.erd': ONE_ERROR, 'b.erd': TWO_ERRORS });
    expect(result.code).toBe(2);
    expect(lastRows(result.stdout, 2)).toEqual(['b.erd: 2 errors, 0 warnings', REFERENCE]);
    expect(count(result.stdout, 'syntax reference')).toBe(1);
  });

  it('(3) 경고만 든 파일: 안내 줄 없음', () => {
    const warn = runCli(['check', 'warn-only.erd']);
    expect(warn.code).toBe(1);
    expect(warn.stdout).not.toContain('syntax reference');
    const c25 = runCli(['check', 'schema.erd'], { 'schema.erd': inputOf('C25') });
    expect(c25.stdout).not.toContain('syntax reference');
  });

  it('(4) 진단 없는 파일: 안내 줄 없음', () => {
    expect(runCli(['check', 'clean.erd'])).toEqual({
      code: 0,
      stdout: 'clean.erd: ok (2 tables, 4 columns, 1 relationship)\n',
      stderr: '',
    });
  });

  it('(5) 없는 파일과 진단 없는 파일: 안내 줄 없음, 표준 오류 한 줄, 종료 3', () => {
    const result = runCli(['check', 'missing.erd', 'clean.erd'], {});
    expect(result.code).toBe(3);
    expect(result.stdout).toBe('clean.erd: ok (2 tables, 4 columns, 1 relationship)\n');
    expect(result.stderr.replace(/\n$/, '').split('\n')).toHaveLength(1);
    expect(result.stderr).not.toContain('syntax reference');
  });

  it('(6) 없는 파일과 오류 든 파일: 안내 줄 한 번', () => {
    const result = runCli(['check', 'missing.erd', 'a.erd'], { 'a.erd': ONE_ERROR });
    expect(result.code).toBe(3);
    expect(lastRows(result.stdout, 1)).toEqual([REFERENCE]);
    expect(count(result.stdout, 'syntax reference')).toBe(1);
  });

  it('(7) --json에는 안내 줄이 없다', () => {
    for (const files of [['a.erd'], ['a.erd', 'b.erd']]) {
      const result = runCli(['check', '--json', ...files], {
        'a.erd': ONE_ERROR,
        'b.erd': TWO_ERRORS,
      });
      expect(result.stdout).not.toContain('syntax reference');
      expect(() => JSON.parse(result.stdout) as unknown).not.toThrow();
    }
  });
});

describe('AC-AGT-006 (9) --json 출력은 바꾸기 전과 바이트가 같다(특성)', () => {
  it('사례 26개', () => {
    expect(new Set(GOLDEN_IDS).size).toBe(26);
  });

  // 표본 파일은 저장소 형식 검사(prettier)를 받으므로 짧은 배열이 한 줄로 접힌 것이 있다(공백만 다름).
  // 그래서 표본을 renderJson과 같은 꼴(JSON.stringify 2칸 + 끝 줄바꿈)로 다시 써서 출력과 바이트를 비교한다.
  // 키 차례·값·들여쓰기 중 하나라도 바뀌면 실패한다. 바꾸기 전 원래 바이트는 progress.md §E.2의 증거 경로에 있다.
  // SPEC-AGENT-002 R10: 파일 항목 끝에 더한 `contents`(같은 판에서 키 더하기)는 지운 뒤 비교한다. 표본은 그대로 둔다.
  for (const id of GOLDEN_IDS) {
    it(`${id}: --json 출력이 json-before/${id}.json과 같다`, () => {
      const out = runCli(['check', '--json', 'schema.erd'], { 'schema.erd': inputOf(id) }).stdout;
      const parsed = JSON.parse(out) as JsonDoc;
      expect(parsed.files.every((f) => 'contents' in f)).toBe(true);
      const stripped = {
        ...parsed,
        files: parsed.files.map((file) => {
          const rest: Partial<typeof file> = { ...file };
          delete rest.contents;
          return rest;
        }),
      };
      const doc: unknown = JSON.parse(readFileSync(before(id), 'utf8'));
      expect(`${JSON.stringify(stripped, null, 2)}\n`).toBe(`${JSON.stringify(doc, null, 2)}\n`);
    });
  }
});
