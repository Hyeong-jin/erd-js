// AC-LAY-031 — `erd layout --fix-overlaps`(SPEC-LAYOUT-001 REQ-LAY-031, design.md §13.2, plan.md §I).
// 표본: test/fixtures/fix-overlaps/ — (a) mixed.erd 겹친 표 쌍·메모 걸침·그룹 상자 덮음·자리 없는 표, (b) clean.erd 겹침 없음,
// (c) error.erd 오류 하나, (d) mixed.erd.json (a)의 JSON 사본, (e) group.erd 혼자 놓을 자리가 없는 그룹 소속.
// run(argv, io)에 읽기·쓰기를 주입해 시험하고, 결과는 `erd check --json`으로 다시 읽어 겹침 코드 셋을 센다.
import { describe, expect, it } from 'vitest';
import { erdAdapter, jsonAdapter, loadSchema } from '@erd-js/core/model';
import type { Position, Schema } from '@erd-js/core/model';
import { run } from '../src/run.js';
import { fixtureReader } from './helpers.js';

const DIR = 'fix-overlaps/';
const read = fixtureReader();
const MIXED = read(`${DIR}mixed.erd`);
const OVERLAP_CODES = [
  'TABLE_OVERLAP',
  'CANVAS_OBJECT_OVER_TABLE',
  'GROUP_OVER_TABLE',
  'OVERLAP_LIMIT',
];
const USAGE_TAIL =
  '(usage: erd layout [--all | --fix-overlaps] [--write] [--format erd|json|yaml] <file>)\n';

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly writes: readonly (readonly [string, string])[];
}

function cli(argv: readonly string[], files: Readonly<Record<string, string>> = {}): Run {
  let stdout = '';
  let stderr = '';
  const writes: [string, string][] = [];
  const code = run(argv, {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    readFile: fixtureReader(files),
    writeFile: (path, text) => {
      writes.push([path, text]);
    },
  });
  return { code, stdout, stderr, writes };
}

/** 글을 `erd check --json`으로 읽어 겹침 코드 셋(과 상한 요약)의 수를 센다 */
function overlapCount(text: string, name = 'out.erd'): number {
  const r = cli(['check', '--json', name], { [name]: text });
  const report = JSON.parse(r.stdout) as {
    files: { diagnostics: { code: string }[] }[];
  };
  return (report.files[0]?.diagnostics ?? []).filter((d) => OVERLAP_CODES.includes(d.code)).length;
}

const positions = (text: string, json = false): Record<string, Position | undefined> =>
  Object.fromEntries(
    loadSchema(text, json ? jsonAdapter : erdAdapter).schema.tables.map((t) => [t.id, t.position]),
  );
/** `@pos` 줄을 뺀 줄들(자리 줄 밖 바이트 비교) */
const withoutPosLines = (text: string): string[] =>
  text.split('\n').filter((line) => !line.startsWith('@pos '));

describe('AC-LAY-031 (a) 겹침이 섞인 .erd', () => {
  it('두 번 돌려도 표준 출력이 같고 종료 0, 결과의 겹침 코드 0, 겹치지 않은 표·자리 없는 표·자리 줄 밖 바이트는 그대로', () => {
    expect(overlapCount(MIXED, 'in.erd')).toBeGreaterThan(0);
    const first = cli(['layout', '--fix-overlaps', `${DIR}mixed.erd`]);
    const second = cli(['layout', '--fix-overlaps', `${DIR}mixed.erd`]);
    expect(first.code).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(first.writes).toEqual([]);
    expect(first.stderr).toMatch(
      /^erd: moved \d+ tables and 0 area positions in fix-overlaps\/mixed\.erd\n$/,
    );
    expect(overlapCount(first.stdout)).toBe(0);
    const before = positions(MIXED);
    const after = positions(first.stdout);
    for (const id of ['item', 'gx', 'alone']) expect(after[id], id).toEqual(before[id]);
    expect(after['unplaced']).toBeUndefined();
    expect(first.stdout).not.toMatch(/^@pos unplaced /m);
    expect(withoutPosLines(first.stdout)).toEqual(withoutPosLines(MIXED));
    // 옮긴 표는 처음에 겹쳤던 표뿐
    const moved = Object.keys(before).filter(
      (id) => JSON.stringify(after[id]) !== JSON.stringify(before[id]),
    );
    expect(moved.length).toBeGreaterThan(0);
    for (const id of moved) expect(['member', 'orders', 'mid', 'extra']).toContain(id);
  });

  it('--write: 같은 글을 파일에 쓰고 요약 줄을 표준 출력에 낸다', () => {
    const plain = cli(['layout', '--fix-overlaps', `${DIR}mixed.erd`]);
    const written = cli(['layout', '--fix-overlaps', '--write', `${DIR}mixed.erd`]);
    expect(written.code).toBe(0);
    expect(written.writes).toEqual([[`${DIR}mixed.erd`, plain.stdout]]);
    expect(written.stdout).toMatch(
      /^erd: wrote fix-overlaps\/mixed\.erd \(\d+ tables, 0 area positions moved\)\n$/,
    );
    expect(written.stderr).toBe('');
  });
});

describe('AC-LAY-031 (b) 겹침 없는 파일', () => {
  it('출력 = 입력 바이트, 요약은 no overlaps. --write는 쓰지 않고 unchanged', () => {
    const text = read(`${DIR}clean.erd`);
    const r = cli(['layout', '--fix-overlaps', `${DIR}clean.erd`]);
    expect(r).toEqual({
      code: 0,
      stdout: text,
      stderr: 'erd: no overlaps in fix-overlaps/clean.erd\n',
      writes: [],
    });
    expect(cli(['layout', '--fix-overlaps', '--write', `${DIR}clean.erd`])).toEqual({
      code: 0,
      stdout: 'erd: fix-overlaps/clean.erd unchanged\n',
      stderr: '',
      writes: [],
    });
  });
});

describe('AC-LAY-031 (c) 오류 파일·사용법 오류', () => {
  for (const write of [false, true]) {
    it(`오류 파일${write ? ' (--write)' : ''}: 종료 2, 표준 출력 비어 있음, 쓰기 없음`, () => {
      const flag = write ? ['--write'] : [];
      expect(cli(['layout', '--fix-overlaps', ...flag, `${DIR}error.erd`])).toEqual({
        code: 2,
        stdout: '',
        stderr:
          'erd: fix-overlaps/error.erd has 1 error(s); run erd check fix-overlaps/error.erd first\n',
        writes: [],
      });
    });
  }

  const usage: [string, string[]][] = [
    ['--all과 함께', ['--fix-overlaps', '--all', `${DIR}mixed.erd`]],
    ['--all과 함께(--write)', ['--all', '--fix-overlaps', '--write', `${DIR}mixed.erd`]],
    ['파일 둘', ['--fix-overlaps', `${DIR}mixed.erd`, `${DIR}clean.erd`]],
    ['모르는 옵션', ['--fix-overlaps', '--nope', `${DIR}mixed.erd`]],
  ];
  for (const [name, argv] of usage) {
    it(`사용법 오류 ${name}: 종료 3, 사용법 꼬리, 쓰기 없음`, () => {
      const r = cli(['layout', ...argv]);
      expect(r.code).toBe(3);
      expect(r.stdout).toBe('');
      expect(r.stderr.endsWith(USAGE_TAIL)).toBe(true);
      expect(r.stderr.split('\n')).toHaveLength(2);
      expect(r.writes).toEqual([]);
    });
  }

  it('읽을 수 없는 경로: 종료 3, cannot read', () => {
    const r = cli(['layout', '--fix-overlaps', 'missing/none.erd']);
    expect(r.code).toBe(3);
    expect(r.stderr).toMatch(/^erd: cannot read .*none\.erd.*\n$/);
    expect(r.writes).toEqual([]);
  });
});

describe('AC-LAY-031 (d) JSON 사본', () => {
  it('표준 직렬화로 쓰고 겹침 0, (a)와 같은 자리', () => {
    const r = cli(['layout', '--fix-overlaps', `${DIR}mixed.erd.json`]);
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout) as Schema;
    expect(out.version).toBe(1);
    expect(overlapCount(r.stdout, 'out.erd.json')).toBe(0);
    const fromErd = positions(cli(['layout', '--fix-overlaps', `${DIR}mixed.erd`]).stdout);
    expect(positions(r.stdout, true)).toEqual(fromErd);
  });
});

describe('AC-LAY-031 (e) 혼자 놓을 자리가 없는 그룹 소속', () => {
  it('그룹 소속의 자리 줄이 모두 같은 거리만큼 바뀌고 다른 표는 그대로, 겹침 0', () => {
    const text = read(`${DIR}group.erd`);
    expect(overlapCount(text, 'in.erd')).toBe(1);
    const r = cli(['layout', '--fix-overlaps', `${DIR}group.erd`]);
    expect(r.code).toBe(0);
    expect(overlapCount(r.stdout)).toBe(0);
    const before = positions(text);
    const after = positions(r.stdout);
    const d = (id: string) => [
      (after[id]?.x ?? 0) - (before[id]?.x ?? 0),
      (after[id]?.y ?? 0) - (before[id]?.y ?? 0),
    ];
    expect(d('g1')).not.toEqual([0, 0]);
    expect(d('g2')).toEqual(d('g1'));
    expect(d('g3')).toEqual(d('g1'));
    for (const id of Object.keys(before).filter((k) => k.startsWith('r'))) {
      expect(after[id], id).toEqual(before[id]);
    }
  });
});

describe('AC-LAY-031 (f) 한 그룹 안 줄줄이 겹침', () => {
  it('한 번 돌리면 겹침 코드 0, 두 번째 실행은 옮길 것이 없다', () => {
    const text = read(`${DIR}group-chain.erd`);
    expect(overlapCount(text, 'in.erd')).toBe(4);
    const first = cli(['layout', '--fix-overlaps', `${DIR}group-chain.erd`]);
    expect(first.code).toBe(0);
    expect(overlapCount(first.stdout)).toBe(0);
    const second = cli(['layout', '--fix-overlaps', 'again.erd'], { 'again.erd': first.stdout });
    expect(second.code).toBe(0);
    expect(second.stderr).toBe('erd: no overlaps in again.erd\n');
    expect(second.stdout).toBe(first.stdout);
  });
});

describe('영역 탭(design.md §13.2: 전체 탭 다음 영역마다, 탭 자리는 @apos)', () => {
  it('영역 탭에서만 겹친 소속은 영역 자리만 옮기고 바탕 자리는 그대로, 요약에 영역 자리 수', () => {
    const text = [
      'erd 1',
      'table a {',
      '  id INT [pk]',
      '}',
      'table b {',
      '  id INT [pk]',
      '}',
      'area s "S" { a, b }',
      '---',
      '@pos a 0 0',
      '@pos b 1000 0',
      '@apos s a 0 0',
      '@apos s b 10 10',
      '',
    ].join('\n');
    expect(overlapCount(text, 'in.erd')).toBe(1);
    const r = cli(['layout', '--fix-overlaps', 'area.erd'], { 'area.erd': text });
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('erd: moved 0 tables and 1 area positions in area.erd\n');
    expect(overlapCount(r.stdout)).toBe(0);
    expect(positions(r.stdout)).toEqual(positions(text));
    expect(r.stdout).toMatch(/^@apos s a 0 0$/m);
    expect(r.stdout).not.toMatch(/^@apos s b 10 10$/m);
  });
});
