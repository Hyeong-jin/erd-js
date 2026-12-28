// AC-LAY-001 (SPEC-LAYOUT-001 REQ-LAY-001, design.md §6) — 진단 줄·열 골든 표.
// 골든(fixtures/locate-golden.json)은 색인·상한을 넣기 전 기준 코드로 만든다. 그 뒤 색인을 넣어도
// 파일마다 진단 행 (code, severity, line, column, elementId, relatedIds, message)이 차례까지 같아야 한다.
// 골든 다시 만들기(기준 코드에서만): ERD_LOCATE_GOLDEN_WRITE=1 pnpm --filter @erd-js/cli test -- locate-golden
// 뒤 prettier --write로 형식을 맞춘다.
// 예외(SPEC-LAYOUT-001 0.2.4 L23): M6에서 겹침 크기가 렌더러 규칙을 따르게 되어, 겹침 진단이 바뀐 8개 파일
// (overlap/s0-collapsed-table.erd, overlap/s0-edge.erd, 트라이얼 T1·T2·T4·T5·T7·T8)의 행만 새 크기 코드로 다시 만들었다.
// 나머지 파일 행은 기준 코드로 만든 그대로다.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { FIXTURES } from './helpers.js';
import type { JsonDoc } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const GOLDEN = `${FIXTURES}locate-golden.json`;
const TRIALS = 'packages/cli/test/trials/';
const SCHEMA_SUFFIXES = ['.erd', '.erd.json', '.erd.yaml', '.erd.yml'];

export interface GoldenRow {
  readonly code: string;
  readonly severity: string;
  readonly line: number | null;
  readonly column: number | null;
  readonly elementId: string | null;
  readonly relatedIds: readonly string[] | null;
  readonly message: string;
}

interface GoldenFile {
  readonly file: string;
  readonly rows: readonly GoldenRow[];
}

/** 디렉터리 아래 스키마 파일(저장소 루트 기준 경로, 이름 차례) */
function schemaFiles(dir: string, suffixes: readonly string[]): string[] {
  return readdirSync(`${ROOT}${dir}`, { recursive: true })
    .map((name) => `${dir}${String(name)}`)
    .filter((path) => suffixes.some((suffix) => path.endsWith(suffix)))
    .sort();
}

// 골든은 색인 전 기준 코드로 만든 고정 표다. M8(SPEC-LAYOUT-001)의 겹침 풀기 표본(fixtures/fix-overlaps/)은 그 뒤에 생겨 골든 밖에 둔다
const FILES = [
  ...schemaFiles('packages/cli/test/fixtures/', SCHEMA_SUFFIXES).filter(
    (path) => !path.startsWith('packages/cli/test/fixtures/fix-overlaps/'),
  ),
  ...schemaFiles(TRIALS, ['.erd']),
];

/** 파일 하나를 `erd check --json`으로 돌린 진단 행(출력 차례 그대로) */
function rowsOf(file: string): GoldenRow[] {
  let stdout = '';
  run(['check', '--json', `${ROOT}${file}`], {
    stdout: (text) => {
      stdout += text;
    },
    stderr: () => {},
    readFile: (path) => readFileSync(path, 'utf8'),
  });
  const doc = JSON.parse(stdout) as JsonDoc;
  return (doc.files[0]?.diagnostics ?? []).map((d) => ({
    code: d.code,
    severity: d.severity,
    line: d.line,
    column: d.column,
    elementId: typeof d.details['elementId'] === 'string' ? d.details['elementId'] : null,
    relatedIds: Array.isArray(d.details['relatedIds'])
      ? (d.details['relatedIds'] as string[])
      : null,
    message: d.message,
  }));
}

if (process.env['ERD_LOCATE_GOLDEN_WRITE'] === '1') {
  const files: GoldenFile[] = FILES.map((file) => ({ file, rows: rowsOf(file) }));
  writeFileSync(GOLDEN, `${JSON.stringify({ files }, null, 2)}\n`);
}

const golden = (JSON.parse(readFileSync(GOLDEN, 'utf8')) as { files: GoldenFile[] }).files;

// 상한 묶음(SPEC-LAYOUT-001 결정 L8): (겹침 코드, 탭) 무리가 골든에서 20개를 넘는 것
const OVERLAP_CODES = new Set(['TABLE_OVERLAP', 'CANVAS_OBJECT_OVER_TABLE', 'GROUP_OVER_TABLE']);
const LIMIT = 20;
const LIMIT_MESSAGE =
  /^(\d+) more (\S+) warnings (.*) are not listed \(limit 20 per code and tab\)$/;

/** 행의 탭 표기: 메시지 끝의 `on the main canvas` 또는 `in subject area "<id>"` */
const tabOf = (message: string): string =>
  / (on the main canvas|in subject area ".*")$/.exec(message)?.[1] ?? '';

/** 겹침 행의 (코드, 탭) 무리 키. 겹침 코드가 아니면 null */
const groupOf = (row: GoldenRow): string | null =>
  OVERLAP_CODES.has(row.code) ? `${row.code} ${tabOf(row.message)}` : null;

describe('AC-LAY-001 진단 위치 골든 표', () => {
  it('골든이 픽스처·트라이얼 스키마 파일을 모두 담는다', () => {
    expect(golden.map((g) => g.file)).toEqual(FILES);
    expect(FILES.filter((f) => f.startsWith(TRIALS))).toHaveLength(11);
  });

  it('overlap-many.erd만 상한 묶음이 있고 두 탭 모두다(28개씩)', () => {
    const cappedFiles = golden.filter((g) => {
      const sizes = new Map<string, number>();
      for (const row of g.rows) {
        const group = groupOf(row);
        if (group !== null) sizes.set(group, (sizes.get(group) ?? 0) + 1);
      }
      return [...sizes.values()].some((n) => n > LIMIT);
    });
    expect(cappedFiles.map((g) => g.file)).toEqual(['packages/cli/test/fixtures/overlap-many.erd']);
  });

  it.each(golden.map((g) => [g.file, g] as const))('%s 행이 골든과 같다', (file, g) => {
    const rows = rowsOf(file);
    const goldenGroups = new Map<string, GoldenRow[]>();
    for (const row of g.rows) {
      const group = groupOf(row);
      if (group !== null) goldenGroups.set(group, [...(goldenGroups.get(group) ?? []), row]);
    }
    const capped = new Set(
      [...goldenGroups].filter(([, list]) => list.length > LIMIT).map(([group]) => group),
    );
    // (1) 상한 묶음이 없는 파일: 차례까지 같다
    if (capped.size === 0) {
      expect(rows).toEqual(g.rows);
      return;
    }
    // (2) 상한 묶음과 OVERLAP_LIMIT 행을 뺀 나머지는 차례까지 같다
    const inCapped = (row: GoldenRow): boolean => capped.has(groupOf(row) ?? '');
    expect(rows.filter((r) => r.code !== 'OVERLAP_LIMIT' && !inCapped(r))).toEqual(
      g.rows.filter((r) => !inCapped(r)),
    );
    const limits = rows.filter((r) => r.code === 'OVERLAP_LIMIT');
    expect(limits).toHaveLength(capped.size);
    for (const group of capped) {
      const expected = (goldenGroups.get(group) ?? []).map((r) => JSON.stringify(r));
      const kept = rows.filter((r) => groupOf(r) === group);
      // 묶음마다 꼭 20개, 각 행은 골든 같은 묶음 행 하나와 일곱 값이 모두 같다
      expect(kept).toHaveLength(LIMIT);
      for (const row of kept) expect(expected).toContain(JSON.stringify(row));
      expect(new Set(kept.map((r) => JSON.stringify(r))).size).toBe(LIMIT);
      // 그 묶음의 OVERLAP_LIMIT은 꼭 하나, N = 골든 수 − 20
      const own = limits.filter((r) => {
        const m = LIMIT_MESSAGE.exec(r.message);
        return m !== null && `${m[2]} ${m[3]}` === group;
      });
      expect(own).toHaveLength(1);
      expect(LIMIT_MESSAGE.exec(own[0]?.message ?? '')?.[1]).toBe(String(expected.length - LIMIT));
    }
  });
});
