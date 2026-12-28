// SPEC-CLI-001 M1 — `.erd` 파서 오류 정보 (REQ-CLI-001~007, AC-CLI-001~007, design.md §2·§7).
// 옛 계약(줄·열·메시지, 검사 결과 코드, 오류 없는 입력의 결과)은 erd-diagnostics.pinned.json과 비교한다.
// 그 파일은 특성 커밋에서 바꾸기 전 파서로 만든 값이며 M1 동안 고치지 않는다(pin-diagnostics.mjs).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { erdAdapter, loadSchema, parseErd, serializeErd } from '../../src/model/index.js';
import type { ErdDropScope, ErdSyntaxIssue } from '../../src/model/index.js';
import { yamlAdapter } from '../../src/yaml/index.js';
import { createRng, randomSchema } from '../support/random-schema.js';
import {
  CODE_TEMPLATES,
  corpus,
  coverageCases,
  expected,
  templateCodes,
} from './erd-diagnostics.cases.js';
import type { DiagnosticCase, Drop, Want } from './erd-diagnostics.cases.js';

type PinnedIssue = [number, number, string];
interface PinnedCase {
  issues: PinnedIssue[];
  findings: string[];
}
interface PinnedDigest {
  result: string;
  text: string;
}
interface Pinned {
  corpus: Record<string, PinnedCase>;
  coverage: Record<string, PinnedCase>;
  clean: Record<string, PinnedDigest>;
  random: PinnedDigest[];
}

const pinned = JSON.parse(
  readFileSync(new URL('./erd-diagnostics.pinned.json', import.meta.url), 'utf8'),
) as Pinned;

/** research.md §4.3 목록(103개) */
const RESEARCH_IDS = `
H1 H2 H3 H4 H5 H6 H7
T1 T2 T3 T4 T5 T7 T8 T9 T10
C1 C2 C3 C4 C5 C6 C7 C8a C8b C9 C10 C11 C12 C13 C14 C15 C16 C17 C18 C19 C20 C21 C22 C23 C24 C25 C26 C27 C28
I1 I2 I3 I4 I5 I6 I7
R1 R2 R3 R4 R4b R4c R5 R6 R7 R8 R9 R10 R11 R12 R13 R14 R15 R16 R17 R18
G1 G3
M1 M2 M4 M5 M6 M7 M8 M9 M10 M11 M12 M13
D1 D2 D3 D4 D5 D6
X2 X4 X5 X8 X9 X10 X15 X21
W1 W2 W3
`
  .trim()
  .split(/\s+/);

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function observe(c: DiagnosticCase): PinnedCase {
  return {
    issues: parseErd(c.input).errors.map((e): PinnedIssue => [e.line, e.column, e.message]),
    findings: loadSchema(c.input, erdAdapter).findings.map((f) => f.code),
  };
}

function digest(text: string): PinnedDigest {
  const result = parseErd(text);
  return { result: sha256(JSON.stringify(result)), text: sha256(serializeErd(result.schema)) };
}

const ids = (cases: readonly DiagnosticCase[]): string[] => cases.map((c) => c.id);

const allCases: readonly DiagnosticCase[] = [...corpus, ...coverageCases];
const byId = new Map(allCases.map((c) => [c.id, c]));

function issuesOf(id: string): ErdSyntaxIssue[] {
  const c = byId.get(id);
  if (c === undefined) throw new Error(`no case ${id}`);
  return parseErd(c.input).errors;
}

/** 이슈에서 줄·열·메시지를 뺀 새 필드 */
function newFields(issue: ErdSyntaxIssue): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(issue).filter(([key]) => !['line', 'column', 'message'].includes(key)),
  );
}

function wantFields([code, drop, more]: Want): Record<string, unknown> {
  return { code, drop, ...more };
}

const DROPS: readonly Drop[] = ['none', 'key', 'element', 'block', 'member', 'tail', 'line'];

/** erd-parse.test.ts:80-100의 무작위 깨뜨리기 반복을 그대로 옮긴 것(그 파일은 고치지 않는다). 깨진 입력 2,000개 */
function brokenInputs(): string[] {
  const rng = createRng(0xbad);
  const alphabet = ' \n\t"`[](){},:#@-|o.{}\\ab한🍣';
  const out: string[] = [];
  for (let i = 0; i < 2000; i++) {
    const base = serializeErd(randomSchema(i, { duplicateTableNames: true }));
    let broken = base;
    const edits = rng.int(1, 6);
    for (let k = 0; k < edits; k++) {
      const at = rng.int(0, broken.length);
      broken = rng.bool()
        ? broken.slice(0, at) + rng.pick([...alphabet]) + broken.slice(at)
        : broken.slice(0, at) + broken.slice(at + rng.int(1, 5));
    }
    out.push(broken);
  }
  return out;
}

describe('AC-CLI-001 특성: 경계 사례 묶음과 코드 덮기 표', () => {
  it('묶음의 id 집합이 research.md §4.3의 103개와 S1~S3의 합집합과 같다', () => {
    expect(RESEARCH_IDS).toHaveLength(103);
    expect(new Set(ids(corpus)).size).toBe(corpus.length);
    expect([...ids(corpus)].sort()).toEqual([...RESEARCH_IDS, 'S1', 'S2', 'S3'].sort());
  });

  it('코드 덮기 표의 id는 K<두 자리>이고, 그 집합이 고정 파일 coverage 구역의 키 집합과 같다', () => {
    for (const id of ids(coverageCases)) expect(id).toMatch(/^K\d\d$/);
    expect(new Set(ids(coverageCases)).size).toBe(coverageCases.length);
    expect([...ids(coverageCases)].sort()).toEqual(Object.keys(pinned.coverage).sort());
    expect([...ids(corpus)].sort()).toEqual(Object.keys(pinned.corpus).sort());
  });

  it.each(corpus.map((c) => [c.id, c] as const))(
    '묶음 %s: 이슈 [줄, 열, 메시지]와 검사 결과 코드가 고정 파일과 같다',
    (id, c) => {
      expect(observe(c)).toEqual(pinned.corpus[id]);
    },
  );

  it.each(coverageCases.map((c) => [c.id, c] as const))(
    '코드 덮기 %s: 이슈 [줄, 열, 메시지]와 검사 결과 코드가 고정 파일과 같다',
    (id, c) => {
      expect(observe(c)).toEqual(pinned.coverage[id]);
    },
  );

  it('신호 없음 사례 R4b, C25, C26, H6은 이슈 0개, 검사 결과 0개다', () => {
    for (const id of ['R4b', 'C25', 'C26', 'H6']) {
      expect(pinned.corpus[id]).toEqual({ issues: [], findings: [] });
    }
  });

  it('묶음과 코드 덮기 표의 모든 메시지가 메시지 틀 정확히 하나에 맞는다', () => {
    for (const [id, c] of [...Object.entries(pinned.corpus), ...Object.entries(pinned.coverage)]) {
      for (const [, , message] of c.issues) {
        expect(templateCodes(message), `${id}: ${message}`).toHaveLength(1);
      }
    }
  });

  // SPEC-AREA-001 §2.2: @apos 오류 틀 63·64·65를 더해 55 → 58. SPEC-CANVAS-001 §2.5: 66~69·78·79·80을 더해 65
  it('코드 덮기 K<nn>의 첫 이슈 메시지는 코드 nn의 틀에만 맞고, 65개 틀을 모두 어떤 사례가 낸다', () => {
    const seen = new Set<number>();
    for (const c of Object.values(pinned.corpus)) {
      for (const [, , message] of c.issues) seen.add(templateCodes(message)[0] as number);
    }
    for (const [id, c] of Object.entries(pinned.coverage)) {
      const first = c.issues[0];
      expect(first, id).toBeDefined();
      expect(templateCodes((first as PinnedIssue)[2]), id).toEqual([Number(id.slice(1))]);
      for (const [, , message] of c.issues) seen.add(templateCodes(message)[0] as number);
    }
    expect(CODE_TEMPLATES.size).toBe(65); // SPEC-AREA-001 §2.2: 63·64·65, SPEC-CANVAS-001 §2.5: 66~69·78~80 더함
    expect([...seen].sort((a, b) => a - b)).toEqual([...CODE_TEMPLATES.keys()]);
  });
});

describe('AC-CLI-007 (3) 오류 없는 입력의 결과는 바뀌지 않는다', () => {
  it('이슈 없는 묶음 사례의 파싱 결과와 직렬화 글이 고정 파일의 sha256과 같다', () => {
    const clean = corpus.filter((c) => pinned.corpus[c.id]?.issues.length === 0);
    expect(clean.map((c) => c.id).sort()).toEqual(Object.keys(pinned.clean).sort());
    for (const c of clean) expect(digest(c.input), c.id).toEqual(pinned.clean[c.id]);
  });

  it('randomSchema(0~199)를 쓰고 다시 읽은 결과와 다시 쓴 글이 고정 파일의 sha256과 같다', () => {
    expect(pinned.random).toHaveLength(200);
    for (let i = 0; i < 200; i++) {
      const text = serializeErd(randomSchema(i));
      expect(parseErd(text).errors, `randomSchema(${i})`).toEqual([]);
      expect(digest(text), `randomSchema(${i})`).toEqual(pinned.random[i]);
    }
  });

  it('오류 없는 입력의 결과에는 새 필드가 없다(errors가 빈 배열)', () => {
    for (const id of Object.keys(pinned.clean)) expect(issuesOf(id), id).toEqual([]);
  });
});

describe('REQ-CLI-007 사례마다 새 필드(코드, 잃은 범위, 건너뛴 줄 수, 가려진 문제 수, 세부 정보)', () => {
  it('기대값 표의 id는 모두 묶음이나 코드 덮기 표에 있다', () => {
    for (const id of Object.keys(expected)) expect(byId.has(id), id).toBe(true);
  });

  it.each(allCases.map((c) => [c.id, c] as const))(
    '%s: 이슈마다 새 필드가 기대값과 같다',
    (id, c) => {
      const issues = parseErd(c.input).errors;
      expect(issues.map(newFields)).toEqual((expected[id] ?? []).map(wantFields));
    },
  );
});

describe('AC-CLI-002 코드', () => {
  it('(1) 묶음과 코드 덮기 표의 모든 이슈에 코드 표의 코드가 있다', () => {
    for (const c of allCases) {
      for (const issue of parseErd(c.input).errors) {
        expect(issue.code, `${c.id}: ${issue.message}`).toBeDefined();
        expect(CODE_TEMPLATES.has(issue.code as number), `${c.id}: ${issue.code}`).toBe(true);
      }
    }
  });

  // SPEC-AREA-001 §2.2: 코드 수 55 → 58. SPEC-CANVAS-001 §2.5: 58 → 65
  it('(2) 코드 65개마다 그 코드를 내는 사례가 있고, K<nn>의 첫 이슈 코드는 nn이다', () => {
    const produced = new Set<number>();
    for (const c of allCases)
      for (const issue of parseErd(c.input).errors) produced.add(issue.code as number);
    expect([...produced].sort((a, b) => a - b)).toEqual([...CODE_TEMPLATES.keys()]);
    for (const c of coverageCases) {
      expect(parseErd(c.input).errors[0]?.code, c.id).toBe(Number(c.id.slice(1)));
    }
  });

  it('(3) 같은 코드를 가진 이슈의 메시지는 그 코드의 틀에만 맞는다(묶음과 코드 덮기 표)', () => {
    for (const c of allCases) {
      for (const issue of parseErd(c.input).errors) {
        expect(templateCodes(issue.message), `${c.id}: ${issue.message}`).toEqual([issue.code]);
      }
    }
  });

  it('(4) 무작위 깨뜨리기 2,000회의 모든 이슈의 코드가 표 안에 있거나 없다', () => {
    let count = 0;
    for (const broken of brokenInputs()) {
      for (const issue of parseErd(broken).errors) {
        count++;
        if (issue.code !== undefined)
          expect(CODE_TEMPLATES.has(issue.code), issue.message).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('AC-CLI-003 잃은 범위', () => {
  it('사례마다 잃은 범위가 정해진 값이다', () => {
    const drops = (id: string): (ErdDropScope | undefined)[] => issuesOf(id).map((e) => e.drop);
    expect(drops('H1')).toEqual(['none']);
    expect(drops('H5')).toEqual(['none']);
    expect(drops('T1')).toEqual(['none']);
    expect(drops('T2')).toEqual(['element', 'line', 'line']);
    expect(drops('T9')).toEqual(['block']);
    expect(drops('C4')).toEqual(['element']);
    expect(drops('I1')).toEqual(['element']);
    expect(drops('R2')).toEqual(['element']);
    expect(drops('G1')).toEqual(['member']);
    expect(drops('X5')).toEqual(['member']);
    expect(drops('M1')).toEqual(['tail']);
    expect(drops('X10')).toEqual(['key']);
    expect(drops('R9')).toEqual(['line']);
  });

  it('무작위 깨뜨리기 2,000회의 모든 이슈에 drop이 있고, skipped는 drop이 block일 때만 있다', () => {
    for (const broken of brokenInputs()) {
      for (const issue of parseErd(broken).errors) {
        expect(DROPS).toContain(issue.drop);
        if (issue.skipped !== undefined) {
          expect(issue.drop).toBe('block');
          expect(issue.skipped).toBeGreaterThan(0);
        }
        if (issue.suppressed !== undefined) expect(issue.suppressed).toBeGreaterThan(0);
      }
    }
  });
});

describe('AC-CLI-004 건너뛴 줄 수', () => {
  it('(1) T9: 줄 2 이슈의 skipped가 2', () => {
    expect(issuesOf('T9')[0]).toMatchObject({ line: 2, skipped: 2 });
  });

  it('(2) X8: 줄 2 이슈의 skipped가 3', () => {
    expect(issuesOf('X8')[0]).toMatchObject({ line: 2, skipped: 3 });
  });

  it('(3) S1: 다음 최상위 줄에서 끝난 블록, 빈 줄과 주석 줄은 세지 않음', () => {
    expect(issuesOf('S1')).toEqual([
      {
        line: 2,
        column: 7,
        message: 'expected table name',
        code: 22,
        drop: 'block',
        skipped: 2,
        detail: ['table name'],
      },
    ]);
  });

  it('(4) S2: 파일 끝에서 끝난 블록', () => {
    expect(issuesOf('S2')).toEqual([
      {
        line: 2,
        column: 7,
        message: 'expected table name',
        code: 22,
        drop: 'block',
        skipped: 1,
        detail: ['table name'],
      },
    ]);
  });

  it('(5) T2: { 없는 table 줄의 첫 이슈에 skipped 키가 없다', () => {
    expect(issuesOf('T2')[0]).not.toHaveProperty('skipped');
  });

  it('(6) S3: 머리줄 없이 실패한 첫 table 줄은 머리줄 이슈 하나, suppressed 1, skipped 없음', () => {
    expect(issuesOf('S3')).toEqual([
      {
        line: 1,
        column: 1,
        message: 'expected the header line "erd 1"',
        code: 10,
        drop: 'none',
        suppressed: 1,
      },
    ]);
  });
});

describe('AC-CLI-005 가려진 문제 수', () => {
  it('(1) D1: 줄 1 머리줄 이슈의 suppressed가 1', () => {
    expect(issuesOf('D1')[0]).toMatchObject({
      line: 1,
      message: 'expected the header line "erd 1"',
      suppressed: 1,
    });
  });

  it('(2) X5: 줄 5 이슈 unknown table "zz"의 suppressed가 1', () => {
    expect(issuesOf('X5')[0]).toMatchObject({
      line: 5,
      message: 'unknown table "zz"',
      suppressed: 1,
    });
  });

  it('(3) H1: 줄 1 이슈에 suppressed 키가 없다', () => {
    expect(issuesOf('H1')[0]).not.toHaveProperty('suppressed');
  });
});

describe('AC-CLI-006 세부 정보', () => {
  it('사례마다 detail이 정해진 순서의 문자열 목록이다', () => {
    const detail = (id: string): readonly string[] | undefined => issuesOf(id)[0]?.detail;
    expect(detail('C4')).toEqual(['foo', 'pk nn unique auto default precision scale note']);
    expect(detail('I7')).toEqual(['name', 'unique']);
    expect(detail('X8')).toEqual(['bogus', 'name color collapsed note indexes']);
    expect(detail('C20')).toEqual(['default', 'string']);
    expect(detail('R3')).toEqual(['a_id', 'b']);
    expect(detail('I1')).toEqual(['nope', 'a']);
    expect(detail('M12')).toEqual(['member']);
    expect(detail('T9')).toEqual(['table name']);
  });
});

describe('AC-CLI-007 (4) 선형 시간', () => {
  function failedBlock(bodyLines: number): string {
    return `erd 1\ntable 회원 {\n${'  c INT\n'.repeat(bodyLines)}`;
  }

  function fastest(text: string): { ms: number; issues: ErdSyntaxIssue[] } {
    let ms = Infinity;
    let issues: ErdSyntaxIssue[] = [];
    for (let k = 0; k < 3; k++) {
      const start = performance.now();
      issues = parseErd(text).errors;
      ms = Math.min(ms, performance.now() - start);
    }
    return { ms, issues };
  }

  it('본문 100,000줄의 시간이 25,000줄의 8배 미만이고, 둘 다 이슈 하나(skipped = 본문 줄 수)', () => {
    const small = fastest(failedBlock(25_000));
    const large = fastest(failedBlock(100_000));
    expect(small.issues).toHaveLength(1);
    expect(small.issues[0]).toMatchObject({ drop: 'block', skipped: 25_000 });
    expect(large.issues).toHaveLength(1);
    expect(large.issues[0]).toMatchObject({ drop: 'block', skipped: 100_000 });
    expect(large.ms / small.ms, `${large.ms.toFixed(1)}ms / ${small.ms.toFixed(1)}ms`).toBeLessThan(
      8,
    );
  });
});

describe('AC-CLI-008 YAML 생산자는 바뀌지 않는다', () => {
  it('YAML 문법 오류 이슈에는 line, column, message 세 키만 있다', () => {
    const text = 'version: 1\ntables:\n  - id: a\n   - id: b\n';
    const read = yamlAdapter.read?.(text);
    expect(read?.errors).toHaveLength(1);
    expect(Object.keys(read?.errors[0] ?? {})).toEqual(['line', 'column', 'message']);
  });
});
