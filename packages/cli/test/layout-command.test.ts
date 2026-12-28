// AC-LAY-015 (erd layout 몫)·016·017·018·019·021 — `erd layout` 명령(SPEC-LAYOUT-001 REQ-LAY-015~019·021, design.md §8, plan.md §I).
// 대부분 run(argv, io)에 읽기·쓰기를 주입해 시험한다. 실제 파일 쓰기(임시 파일 + 이름 바꾸기)는 빌드한 dist/cli.js를
// 자식 프로세스로 띄워 시험 전용 임시 디렉터리의 사본에서 본다(셸 없음).
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { layoutDocument } from '@erd-js/core/layout';
import {
  erdAdapter,
  jsonAdapter,
  loadSchema,
  parseErd,
  serializeJsonSchema,
} from '@erd-js/core/model';
import type { Position, Schema } from '@erd-js/core/model';
import { serializeYamlSchema, yamlAdapter } from '@erd-js/core/yaml';
import { LAYOUT_UNLIMITED_BUDGETS } from '../src/layout-command.js';
import { LAYOUT_USAGE, run } from '../src/run.js';
import { fixtureReader, runCli } from './helpers.js';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const CLI = `${PACKAGE}dist/cli.js`;
const ASPECT = fileURLToPath(new URL('../../core/test/layout/fixtures/aspect/', import.meta.url));
const T1 = readFileSync(`${ASPECT}t1-order.erd`, 'utf8');

interface LayoutRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly writes: readonly (readonly [string, string])[];
}

/** run(['layout', …])을 부른다. 읽기는 `files`(없으면 시험 표본), 쓰기는 기록만 한다(`writeFile`을 주면 그것) */
function layout(
  argv: readonly string[],
  files: Readonly<Record<string, string>> = {},
  writeFile?: (path: string, text: string) => void,
): LayoutRun {
  let stdout = '';
  let stderr = '';
  const writes: [string, string][] = [];
  const code = run(['layout', ...argv], {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    readFile: fixtureReader(files),
    writeFile:
      writeFile ??
      ((path, text) => {
        writes.push([path, text]);
      }),
  });
  return { code, stdout, stderr, writes };
}

/** 스키마의 바탕 자리 목록(테이블 차례) */
const basePositions = (schema: Schema): (Position | undefined)[] =>
  schema.tables.map((t) => t.position);
/** 영역마다 소속 차례의 탭 자리(자기 속성만) */
const areaPositions = (schema: Schema): (Position | undefined)[][] =>
  schema.subjectAreas.map((area) =>
    area.tableIds.map((id) => {
      const positions = area.positions ?? {};
      return Object.prototype.hasOwnProperty.call(positions, id) ? positions[id] : undefined;
    }),
  );

/** t1-order에 모든 테이블의 @pos와 영역 소속 모두의 @apos를 더한 글(자리가 모두 있음) */
function t1WithAllPositions(): string {
  const { schema } = parseErd(T1);
  const rows = schema.tables.map((t, i) => `@pos ${t.id} ${i * 400} ${i * 10}`);
  const area = schema.subjectAreas[0] as (typeof schema.subjectAreas)[number];
  const arows = area.tableIds.map((id, i) => `@apos ${area.id} ${id} ${i * 300} 0`);
  return `${T1}${rows.join('\n')}\n${arows.join('\n')}\n`;
}

describe('AC-LAY-015 바뀐 자리가 없으면 그대로 (erd layout)', () => {
  const erd = t1WithAllPositions();
  const schema = loadSchema(erd, erdAdapter).schema;
  const json = serializeJsonSchema(schema);
  const yaml = serializeYamlSchema(schema);
  const cases: [string, string][] = [
    ['full.erd', erd],
    ['full.erd.json', json],
    ['full.erd.yaml', yaml],
  ];

  for (const [name, text] of cases) {
    it(`${name}: 표준 출력 = 입력 바이트, 요약은 표준 오류, 종료 0`, () => {
      const result = layout([name], { [name]: text });
      expect(result).toEqual({
        code: 0,
        stdout: text,
        stderr: `erd: no positions to add in ${name}\n`,
        writes: [],
      });
    });

    it(`${name}: --write는 쓰지 않고 "unchanged" 한 줄, 종료 0`, () => {
      const result = layout(['--write', name], { [name]: text });
      expect(result).toEqual({
        code: 0,
        stdout: `erd: ${name} unchanged\n`,
        stderr: '',
        writes: [],
      });
    });
  }

  it('테이블이 0개인 파일: 출력 = 입력, 종료 0', () => {
    const text = 'erd 1\n// empty\n';
    expect(layout(['empty.erd'], { 'empty.erd': text })).toEqual({
      code: 0,
      stdout: text,
      stderr: 'erd: no positions to add in empty.erd\n',
      writes: [],
    });
  });
});

describe('AC-LAY-016 표준 출력과 --write (주입)', () => {
  it('표준 출력 모드: 자리 줄이 더해진 글, 표준 오류 요약 한 줄, 쓰기 없음', () => {
    const result = layout(['t1.erd'], { 't1.erd': T1 });
    expect(result.code).toBe(0);
    expect(result.writes).toEqual([]);
    expect(result.stderr).toBe('erd: placed 8 tables and 8 area positions in t1.erd\n');
    expect(result.stdout.startsWith(T1)).toBe(true);
    const back = parseErd(result.stdout);
    expect(back.errors).toEqual([]);
    expect(basePositions(back.schema).every((p) => p !== undefined)).toBe(true);
  });

  it('--write: 표준 출력 모드의 글을 그 파일에 한 번 쓰고, 표준 출력에 요약 한 줄', () => {
    const plain = layout(['t1.erd'], { 't1.erd': T1 });
    const result = layout(['--write', 't1.erd'], { 't1.erd': T1 });
    expect(result).toEqual({
      code: 0,
      stdout: 'erd: wrote t1.erd (8 tables, 8 area positions)\n',
      stderr: '',
      writes: [['t1.erd', plain.stdout]],
    });
  });

  it('(c) 쓰기가 실패하면 종료 3, 표준 출력 비어 있음, 표준 오류 한 줄', () => {
    const result = layout(['--write', 't1.erd'], { 't1.erd': T1 }, () => {
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    });
    expect(result.code).toBe(3);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('erd: cannot write "t1.erd": EACCES\n');
  });

  it('writeFile 주입이 없는 RunIo에서 --write는 쓰기 실패로 종료 3', () => {
    let stderr = '';
    const code = run(['layout', '--write', 't1.erd'], {
      stdout: () => {
        throw new Error('stdout must stay empty');
      },
      stderr: (t) => (stderr += t),
      readFile: fixtureReader({ 't1.erd': T1 }),
    });
    expect(code).toBe(3);
    expect(stderr).toBe('erd: cannot write "t1.erd": writing is not available\n');
  });
});

describe('AC-LAY-016 실제 파일 (dist/cli.js, 임시 디렉터리의 사본)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'erd-layout-'));
  afterAll(() => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  });
  const erd = (args: readonly string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const file = join(dir, 't1.erd');
  copyFileSync(`${ASPECT}t1-order.erd`, file);

  it('(a) 표준 출력 모드: 종료 0, 자리 줄 더한 글, 표준 오류 "erd: " 한 줄, 파일 그대로', () => {
    const a = erd(['layout', 't1.erd']);
    expect(a.code).toBe(0);
    expect(a.stdout).toBe(layout(['t1.erd'], { 't1.erd': T1 }).stdout);
    expect(a.stderr).toMatch(/^erd: [^\n]*\n$/);
    expect(readFileSync(file, 'utf8')).toBe(T1);
  });

  it('(b) --write: 종료 0, 파일 = (a) 출력, 표준 출력 한 줄, 임시 파일이 남지 않음', () => {
    const expected = erd(['layout', 't1.erd']).stdout;
    const b = erd(['layout', '--write', 't1.erd']);
    expect(b.code).toBe(0);
    expect(b.stderr).toBe('');
    expect(b.stdout).toMatch(/^erd: wrote t1\.erd [^\n]*\n$/);
    expect(readFileSync(file, 'utf8')).toBe(expected);
    expect(readdirSync(dir)).toEqual(['t1.erd']);
  });

  it('AC-LAY-015 자리가 모두 있는 파일: --write 뒤 내용과 수정 시각이 그대로, 종료 0', () => {
    const full = join(dir, 'full.erd');
    writeFileSync(full, t1WithAllPositions());
    const before = statSync(full).mtimeMs;
    const plain = erd(['layout', 'full.erd']);
    expect(plain.code).toBe(0);
    expect(plain.stdout).toBe(t1WithAllPositions());
    const w = erd(['layout', '--write', 'full.erd']);
    expect(w).toEqual({ code: 0, stdout: 'erd: full.erd unchanged\n', stderr: '' });
    expect(readFileSync(full, 'utf8')).toBe(t1WithAllPositions());
    expect(statSync(full).mtimeMs).toBe(before);
    rmSync(full);
  });

  it('같은 디렉터리에 쓰기 권한이 없음: 종료 3, 원래 파일 그대로, 임시 파일 없음', () => {
    const sub = mkdtempSync(join(dir, 'ro-'));
    const target = join(sub, 't1.erd');
    copyFileSync(`${ASPECT}t1-order.erd`, target);
    chmodSync(sub, 0o555);
    try {
      const r = spawnSync(process.execPath, [CLI, 'layout', '--write', target], {
        encoding: 'utf8',
      });
      expect(r.status).toBe(3);
      expect(r.stdout).toBe('');
      expect(r.stderr).toMatch(/^erd: cannot write "[^\n]*t1\.erd": [^\n]+\n$/);
      expect(readFileSync(target, 'utf8')).toBe(T1);
      expect(readdirSync(sub)).toEqual(['t1.erd']);
    } finally {
      chmodSync(sub, 0o755);
    }
  });
});

describe('AC-LAY-017 기본 범위와 --all', () => {
  // customer·address만 @pos, 영역 소속 가운데 customer만 @apos
  const partial = `${T1}@pos customer 40 40\n@pos address 500 40\n@apos order_area customer 900 900\n`;
  const input = loadSchema(partial, erdAdapter).schema;

  it('기본: 있던 @pos·@apos 값은 그대로이고 없던 것만 생긴다', () => {
    const result = layout(['p.erd'], { 'p.erd': partial });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('erd: placed 6 tables and 7 area positions in p.erd\n');
    const out = parseErd(result.stdout);
    expect(out.errors).toEqual([]);
    const before = basePositions(input);
    const after = basePositions(out.schema);
    after.forEach((p, i) => {
      expect(p).toBeDefined();
      if (before[i] !== undefined) expect(p).toEqual(before[i]);
    });
    const areaBefore = areaPositions(input)[0] ?? [];
    const areaAfter = areaPositions(out.schema)[0] ?? [];
    expect(areaAfter).toHaveLength(8);
    areaAfter.forEach((p, i) => {
      expect(p).toBeDefined();
      if (areaBefore[i] !== undefined) expect(p).toEqual(areaBefore[i]);
    });
  });

  it('--all: 모든 테이블·소속 자리가 있고 core 함수를 범위 "모두"로 부른 결과와 같다', () => {
    const result = layout(['--all', 'p.erd'], { 'p.erd': partial });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('erd: placed 8 tables and 8 area positions in p.erd\n');
    const out = parseErd(result.stdout).schema;
    const expected = layoutDocument(input, {
      scope: 'all',
      budgets: LAYOUT_UNLIMITED_BUDGETS,
    }).schema;
    expect(basePositions(out)).toEqual(basePositions(expected));
    expect(areaPositions(out)).toEqual(areaPositions(expected));
    expect(basePositions(out).every((p) => p !== undefined)).toBe(true);
  });
});

describe('AC-LAY-018 오류 파일 거절, 사용법 오류', () => {
  const bad = `${T1}@pos ghost 1 2\n`;

  for (const write of [false, true]) {
    const flag = write ? ['--write'] : [];
    it(`오류 파일${write ? ' (--write)' : ''}: 종료 2, 표준 출력 비어 있음, 쓰기 없음, 표준 오류 한 줄`, () => {
      expect(layout([...flag, 'bad.erd'], { 'bad.erd': bad })).toEqual({
        code: 2,
        stdout: '',
        stderr: 'erd: bad.erd has 1 error(s); run erd check bad.erd first\n',
        writes: [],
      });
    });

    const usage: [string, string[]][] = [
      ['파일 둘', ['a.erd', 'b.erd']],
      ['파일 없음', []],
      ['모르는 옵션', ['--nope', 'a.erd']],
      ['--format toml', ['--format', 'toml', 'a.erd']],
      ['값을 받는 --all', ['--all=yes', 'a.erd']],
    ];
    for (const [name, args] of usage) {
      it(`${name}${write ? ' (--write)' : ''}: 종료 3, 표준 출력 비어 있음, 사용법 꼬리 한 줄`, () => {
        const result = layout([...flag, ...args], { 'a.erd': T1, 'b.erd': T1 });
        expect(result.code).toBe(3);
        expect(result.stdout).toBe('');
        expect(result.writes).toEqual([]);
        const rows = result.stderr.replace(/\n$/, '').split('\n');
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatch(/^erd: /);
        expect(rows[0]?.endsWith(`(usage: ${LAYOUT_USAGE})`)).toBe(true);
      });
    }

    it(`읽을 수 없는 경로${write ? ' (--write)' : ''}: 종료 3, erd check와 같은 문구, 사용법 꼬리 없음`, () => {
      const result = layout([...flag, 'missing.erd']);
      expect(result).toEqual({
        code: 3,
        stdout: '',
        stderr: 'erd: cannot read "missing.erd": file not found\n',
        writes: [],
      });
      expect(runCli(['check', 'missing.erd']).stderr).toBe(result.stderr);
    });

    it(`이름 끝을 모름${write ? ' (--write)' : ''}: 종료 3, erd check와 같은 문구`, () => {
      const result = layout([...flag, 'notes.txt'], { 'notes.txt': T1 });
      expect(result.code).toBe(3);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(runCli(['check', 'notes.txt'], { 'notes.txt': T1 }).stderr);
    });
  }

  it('경고만 있는 파일은 종료 0으로 배치된다', () => {
    const result = layout(['warn-only.erd']);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('erd: placed 2 tables and 0 area positions in warn-only.erd\n');
    expect(parseErd(result.stdout).schema.tables.every((t) => t.position !== undefined)).toBe(true);
  });

  it('erd layout --help는 도움말을 표준 출력에 쓰고 종료 0', () => {
    const result = layout(['--help']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`  ${LAYOUT_USAGE}`);
    expect(result.stderr).toBe('');
  });

  it('사용법 줄은 plan.md §I 그대로다', () => {
    // M8(0.2.0): --fix-overlaps가 더해짐(AC-LAY-018)
    expect(LAYOUT_USAGE).toBe(
      'erd layout [--all | --fix-overlaps] [--write] [--format erd|json|yaml] <file>',
    );
  });
});

describe('AC-LAY-019 형식별 쓰기', () => {
  const schema = loadSchema(T1, erdAdapter).schema;
  const json = serializeJsonSchema(schema);
  const yaml = serializeYamlSchema(schema);
  const files: Record<string, string> = {
    's.erd': T1,
    's.erd.json': json,
    's.erd.yaml': yaml,
    's.erd.yml': yaml,
    plain: json,
    'odd.erd': json,
  };
  const out = (args: string[]) => {
    const r = layout(args, files);
    expect(r.code, args.join(' ')).toBe(0);
    return r.stdout;
  };

  it('.erd는 자리 줄 밖 줄이 입력과 같다', () => {
    const text = out(['s.erd']);
    const kept = text.split('\n').filter((row) => !/^\s*@a?pos /.test(row));
    expect(kept.join('\n')).toBe(T1);
    expect(text).not.toBe(T1);
  });

  it('json·yaml 출력은 serializeJsonSchema·serializeYamlSchema의 표준 모양과 바이트가 같다', () => {
    const j = out(['s.erd.json']);
    expect(j).toBe(serializeJsonSchema(jsonAdapter.parse(j)));
    for (const name of ['s.erd.yaml', 's.erd.yml']) {
      const y = out([name]);
      expect(y).toBe(serializeYamlSchema(yamlAdapter.parse(y)));
    }
  });

  it('네 출력을 읽은 자리가 서로 같다', () => {
    const read = (name: string, adapter: typeof erdAdapter) =>
      loadSchema(out([name]), adapter).schema;
    const ref = read('s.erd', erdAdapter);
    for (const [name, adapter] of [
      ['s.erd.json', jsonAdapter],
      ['s.erd.yaml', yamlAdapter],
      ['s.erd.yml', yamlAdapter],
    ] as const) {
      const got = read(name, adapter);
      expect(basePositions(got), name).toEqual(basePositions(ref));
      expect(areaPositions(got), name).toEqual(areaPositions(ref));
    }
  });

  it('이름 끝이 없는 파일에 --format json, 그리고 --format이 이름 끝보다 앞선다', () => {
    const expected = out(['s.erd.json']);
    expect(out(['--format', 'json', 'plain'])).toBe(expected);
    expect(out(['--format=json', 'odd.erd'])).toBe(expected);
  });
});

describe('AC-LAY-021 erd check·erd syntax는 쓰기 주입을 부르지 않는다', () => {
  it('가짜 writeFile이 불리면 실패한다: check(글·JSON·여러 파일·읽기 실패)와 syntax', () => {
    const calls: string[] = [];
    const io = {
      stdout: () => undefined,
      stderr: () => undefined,
      readFile: fixtureReader({ 't1.erd': T1 }),
      writeFile: (path: string) => {
        calls.push(path);
        throw new Error('writeFile must not be called');
      },
    };
    for (const argv of [
      ['check', 't1.erd'],
      ['check', '--json', 't1.erd', 'clean.erd', 'missing.erd'],
      ['check', '--format', 'erd', 'warn-only.erd'],
      ['syntax'],
      ['--help'],
    ]) {
      run(argv, io);
    }
    expect(calls).toEqual([]);
  });

  it('erd check 사용법 오류 글(REQ-AGT-005)은 그대로다', () => {
    expect(runCli(['check']).stderr).toBe(
      'erd: check needs at least one file (usage: erd check [--json] [--format erd|json|yaml] <file> [<file> ...])\n',
    );
  });
});
