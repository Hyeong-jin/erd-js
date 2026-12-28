// AC-AGT-001·002 — 문법 요약 원본과 가드(SPEC-AGENT-001 REQ-AGT-001·002, design.md §2.2·§2.3).
// 요약 원본은 packages/cli/erd-syntax.txt 하나다. 이 시험은 요약이 실제 문법과 어긋나지 않는지 본다:
// 예시가 검사를 통과하는지, 파서가 받는 속성 키·낱말이 모두 나오는지, 흔한 실수의 틀린 꼴이 정말 오류인지.
// 파서 목록은 core를 바꾸지 않고 읽는다(모르는 속성 오류, 코드 33의 detail[1], design.md D-b).
// SPEC-AGENT-002 M5(REQ-AG2-016~022, design.md §6): 상한 400줄, 배치·캔버스 절의 수와 이름이 코드 상수와 같은지(상수 어긋남),
// 기본값 규칙, 끝 구역 나눔, 점검표, 두 예제, CLI README와 합친 에이전트 정보. 판정 함수는 글을 받으므로 고친 사본에도 같은 판정을 돌린다.
import { readFileSync } from 'node:fs';
import { estimateTableSize, GROUP_SIDE, GROUP_TITLE } from '@erd-js/core/layout';
import { COLUMN_STYLE_COLORS, erdAdapter, loadSchema, parseErd } from '@erd-js/core/model';
import type { Table } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { SHAPE_KINDS } from '../../core/src/model/canvas-objects.js';
import { TAIL_WORDS, TOP_LEVEL_WORDS } from '../src/hints.js';
import { LAYOUT_USAGE } from '../src/layout-command.js';
import { bareDefault } from '../src/lint.js';
import { SUMMARY } from '../src/syntax.js';
import { runCli } from './helpers.js';

const FILE = new URL('../erd-syntax.txt', import.meta.url);
const BYTES = readFileSync(FILE);
const TEXT = BYTES.toString('utf8');
/** CLI README(REQ-AG2-020: 요약 또는 README 둘 중 한 곳에 있으면 된다) */
const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
/** 요약 줄 수 상한(SPEC-AGENT-001 REQ-AGT-001, SPEC-AGENT-002 U5로 200 → 400) */
const MAX_ROWS = 400;

/** 줄 목록(끝 줄바꿈 뒤 빈 칸은 뺌, `wc -l`과 같은 수) */
const rowsOf = (text: string): string[] => {
  const rows = text.split('\n');
  if (rows[rows.length - 1] === '') rows.pop();
  return rows;
};

/** 요약의 ```erd 코드 블록 본문들 */
function erdBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] | null = null;
  for (const row of rowsOf(text)) {
    if (current === null) {
      if (row.trim() === '```erd') current = [];
    } else if (row.trim() === '```') {
      blocks.push(`${current.join('\n')}\n`);
      current = null;
    } else current.push(row);
  }
  return blocks;
}

// ── 파서가 받는 속성 키(코드 33의 detail[1]) ───────────────────────────────

/** 줄 종류마다 모르는 속성 `zzz`를 넣은 최소 파일과 그 줄 번호(plan.md R3: 코드 33이 안 나오면 이 표본만 고친다) */
const ATTRIBUTE_SAMPLES: Readonly<Record<string, { text: string; line: number }>> = {
  table: { text: 'erd 1\ntable t [zzz] {\n  id INT [pk]\n}\n', line: 2 },
  column: { text: 'erd 1\ntable t {\n  id INT [zzz]\n}\n', line: 3 },
  index: { text: 'erd 1\ntable t {\n  id INT [pk]\n  index ix (id) [zzz]\n}\n', line: 4 },
  relationship: {
    text: 'erd 1\ntable a {\n  id INT [pk]\n}\ntable b {\n  id INT [pk]\n}\nrel a ||..o{ b [zzz]\n',
    line: 8,
  },
  group: {
    text: 'erd 1\ntable a {\n  id INT [pk]\n}\ngroup g "G" [zzz] { a }\n',
    line: 5,
  },
};

/** 줄 종류 → 파서가 받는 속성 키 목록 */
function parserAttributeKeys(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [kind, sample] of Object.entries(ATTRIBUTE_SAMPLES)) {
    const issue = parseErd(sample.text).errors.find((e) => e.line === sample.line && e.code === 33);
    if (issue === undefined) throw new Error(`no code 33 for the ${kind} sample`);
    out[kind] = (issue.detail?.[1] ?? '').split(' ').filter((key) => key !== '');
  }
  return out;
}

/** 요약에 낱말로 나오는지(앞뒤가 식별자 글자가 아님) */
function mentions(summary: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_])${escaped}($|[^A-Za-z0-9_])`, 'm').test(summary);
}

/** 요약에 없는 속성 키(종류:키) */
function missingAttributeKeys(summary: string, keys: Record<string, string[]>): string[] {
  return Object.entries(keys).flatMap(([kind, list]) =>
    list.filter((key) => !mentions(summary, key)).map((key) => `${kind}:${key}`),
  );
}

// ── 낱말 ─────────────────────────────────────────────────────────────────────

/** CLI 쪽 목록에 상수가 없는 낱말(design.md D-b). 아래 어긋남 시험이 파서로 확인한다 */
const EXTRA_WORDS = ['index', '---'] as const;

/** 요약에 없는 낱말 */
function missingWords(summary: string): string[] {
  const wanted = [
    ...TOP_LEVEL_WORDS,
    ...TAIL_WORDS.map((word) => `@${word}`),
    ...EXTRA_WORDS,
    'erd 1',
    '//',
  ];
  return wanted.filter((word) => !summary.includes(word));
}

// ── 흔한 실수 ─────────────────────────────────────────────────────────────────

/** 틀린 꼴·바른 꼴을 넣을 최소 파일. 이름은 요약 예시와 같은 member·orders */
const CONTEXTS = {
  /** 테이블 둘 뒤의 최상위 줄 */
  top: (row: string) =>
    `erd 1\ntable member {\n  id INT [pk]\n  email VARCHAR(100)\n}\ntable orders {\n  id INT [pk]\n  member_id INT [nn]\n}\n${row}\n`,
  /** 테이블 머리 줄(본문과 닫는 줄은 시험이 붙임) */
  header: (row: string) => `erd 1\n${row}\n  id INT [pk]\n}\n`,
  /** orders 테이블 안의 컬럼 줄 */
  column: (row: string) => `erd 1\ntable member {\n  id INT [pk]\n}\ntable orders {\n  ${row}\n}\n`,
  /** a·b 컬럼이 있는 member 테이블 안의 줄 */
  body: (row: string) => `erd 1\ntable member {\n  id INT [pk]\n  a INT\n  b INT\n  ${row}\n}\n`,
} as const;
type Context = keyof typeof CONTEXTS;

/**
 * 요약의 틀린 꼴(앞뒤 공백 뺀 글) → 틀린 꼴과 바른 꼴을 넣을 자리. 요약의 행과 둘 다 같아야 한다.
 * `warning`이 있으면 틀린 꼴은 오류가 아니라 그 코드의 경고(종료 1)다(SPEC-AGENT-002 기본값 따옴표 줄)
 */
const MISTAKES: Readonly<Record<string, { wrong: Context; right: Context; warning?: string }>> = {
  'status VARCHAR(10) [default: "ACTIVE"]': {
    wrong: 'column',
    right: 'column',
    warning: 'DEFAULT_UNQUOTED',
  },
  'member_id INT [ref: > member.id]': { wrong: 'column', right: 'top' },
  'Ref: orders.member_id > member.id': { wrong: 'top', right: 'top' },
  'member ||--o{ orders : places': { wrong: 'top', right: 'top' },
  'table "member" {': { wrong: 'header', right: 'header' },
  'Table member {': { wrong: 'header', right: 'header' },
  '"index" INT': { wrong: 'column', right: 'column' },
  'id INT [primary key]': { wrong: 'column', right: 'column' },
  'member_id INT [not null]': { wrong: 'column', right: 'column' },
  'id INT [pk, increment]': { wrong: 'column', right: 'column' },
  'qty INT [default: 0]': { wrong: 'column', right: 'column' },
  'unique index ux_member_ab (a, b)': { wrong: 'body', right: 'body' },
};

interface MistakeRow {
  readonly wrong: string;
  readonly right: string;
}

/** 요약의 `wrong:`·`right:` 행 짝 */
function mistakeRows(summary: string): MistakeRow[] {
  const rows = rowsOf(summary);
  const out: MistakeRow[] = [];
  rows.forEach((row, at) => {
    const wrong = /^\s*wrong: (.+)$/.exec(row);
    if (wrong === null) return;
    const right = /^\s*right: (.+)$/.exec(rows[at + 1] ?? '');
    if (right === null) throw new Error(`no right: line after "${row}"`);
    out.push({ wrong: (wrong[1] as string).trim(), right: (right[1] as string).trim() });
  });
  return out;
}

const check = (text: string) => runCli(['check', 'sample.erd'], { 'sample.erd': text });

// ── SPEC-AGENT-002 판정(글을 받는 함수라 고친 사본에도 같은 판정을 돌린다, AC-AG2-022 (2)(3)) ─────

/** 줄 수(400 이하)와 바이트(0x20~0x7E·줄바꿈) 판정. 빈 배열이면 맞음 */
function shapeProblems(text: string): string[] {
  const out: string[] = [];
  const count = rowsOf(text).length;
  if (count > MAX_ROWS) out.push(`${count} lines (at most ${MAX_ROWS})`);
  const bytes = [...Buffer.from(text, 'utf8')];
  const bad = bytes.filter((b) => b !== 0x0a && (b < 0x20 || b > 0x7e)).length;
  if (bad > 0) out.push(`${bad} bytes outside 0x20-0x7E`);
  return out;
}

/** ```erd 블록마다 erd check가 종료 0·진단 0(새 경고 포함)·`sample.erd: ok (` 한 줄이 아니면 그 블록 */
function blockProblems(text: string): string[] {
  return erdBlocks(text).flatMap((block, at) => {
    const result = check(block);
    const clean = result.code === 0 && /^sample\.erd: ok \([^)\n]*\)\n$/.test(result.stdout);
    return clean ? [] : [`block ${at + 1}: exit ${result.code}\n${result.stdout}`];
  });
}

/** 제목 줄 `title` 다음부터 `next`로 시작하는 다음 제목 줄 앞까지(없으면 빈 글) */
function section(text: string, title: string, next: string): string {
  const start = text.indexOf(`\n${title}\n`);
  if (start < 0) return '';
  const end = text.indexOf(`\n${next}`, start + title.length + 2);
  return end < 0 ? '' : text.slice(start + title.length + 2, end);
}

/** 빈 줄로 나눈 문단 가운데 `head`로 시작하는 것(없으면 빈 글) */
const paragraph = (text: string, head: string): string =>
  text.split('\n\n').find((p) => p.startsWith(head)) ?? '';

/** 컬럼 n개짜리 시험용 테이블(타입은 INT, 논리명 없음) */
const sizedTable = (name: string, columns: number): Table => ({
  id: name,
  physicalName: name,
  columns: Array.from({ length: columns }, (_, i) => ({
    id: `${name}.c${i}`,
    physicalName: `c${i}`,
    dataType: 'INT',
    nullable: true,
    primaryKey: false,
  })),
});

/**
 * 코드가 쓰는 배치·캔버스 상수(design.md §6.2). 높이는 컬럼 0개·1개 테이블의 estimateTableSize 차이, 최소 폭은 짧은 이름의 폭
 * (SPEC-AGENT-002 0.1.6 / SPEC-LAYOUT-001 L11: 공유 크기 모듈, 폭 상한 없음),
 * 그룹 여백은 core 그룹 상자 규칙(/layout GROUP_SIDE·GROUP_TITLE, 렌더러가 쓰는 값), 모양·팔레트는 목록
 */
function codeConstants() {
  const empty = estimateTableSize(sizedTable('t', 0));
  const one = estimateTableSize(sizedTable('t', 1));
  return {
    header: empty.height,
    row: one.height - empty.height,
    minWidth: empty.width,
    groupPadding: GROUP_SIDE,
    groupTitle: GROUP_TITLE,
    shapes: [...SHAPE_KINDS],
    palette: [...COLUMN_STYLE_COLORS],
  };
}

/** 배치·캔버스 절에 적은 수와 이름이 코드 상수와 다르면 그 차이(REQ-AG2-022). 빈 배열이면 맞음 */
function constantDrift(text: string): string[] {
  const c = codeConstants();
  const out: string[] = [];
  const same = (label: string, pattern: RegExp, want: string): void => {
    const got = pattern.exec(text)?.slice(1).join(' ');
    if (got !== want) out.push(`${label}: summary ${got ?? '(missing)'}, code ${want}`);
  };
  same('table height', /height = (\d+) \+ (\d+) per shown column/, `${c.header} ${c.row}`);
  same('table width', /width {2}= at least (\d+):/, `${c.minWidth}`);
  same(
    'group box',
    /(\d+) px at the left, right and bottom and (\d+) px\s+at the top/,
    `${c.groupPadding} ${c.groupTitle}`,
  );
  same('shape kinds', /Shape kinds: ([a-z, ]+)\./, c.shapes.join(', '));
  same('palette names', /Palette names: ([a-z, ]+)\./, c.palette.join(', '));
  return out;
}

/** 틀린 꼴 줄을 뺀 모든 `default: "…"` 가운데 DEFAULT_UNQUOTED에 걸리는 값 */
function unquotedDefaults(text: string): string[] {
  return rowsOf(text)
    .filter((row) => !row.trimStart().startsWith('wrong:'))
    .flatMap((row) => [...row.matchAll(/default: "((?:[^"\\]|\\.)*)"/g)])
    .map((m) => m[1] as string)
    .filter((value) => value !== '<value>' && bareDefault(value) !== null);
}

// ── 시험 ─────────────────────────────────────────────────────────────────────

describe('R1 시험이 보는 요약 = 파일 바이트', () => {
  it('src/syntax.ts의 SUMMARY는 erd-syntax.txt와 바이트가 같다', () => {
    expect(SUMMARY).toBe(TEXT);
    expect(Buffer.from(SUMMARY, 'utf8').equals(BYTES)).toBe(true);
  });
});

describe('AC-AGT-001 요약 원본', () => {
  const rows = rowsOf(TEXT);

  it('(1) 400줄 이하, 끝은 줄바꿈 하나(SPEC-AGENT-002 U5)', () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(shapeProblems(TEXT)).toEqual([]);
    expect(TEXT.endsWith('\n')).toBe(true);
    expect(TEXT.endsWith('\n\n')).toBe(false);
  });

  it('(2) 바이트는 모두 0x20~0x7E 또는 줄바꿈(탭·제어 문자·비ASCII 없음)', () => {
    const bad = [...BYTES].filter((b) => b !== 0x0a && (b < 0x20 || b > 0x7e));
    expect(bad).toEqual([]);
  });

  it('(3) 머리 줄, table, 컬럼 줄, index, rel, group, area, ---, @ 줄, // 주석, 흔한 실수, 끝 안내가 나온다', () => {
    const items: Record<string, RegExp> = {
      header: /^erd 1$/m,
      table: /^table [a-z_]+ "[^"]*"( \[[^\]]+\])? \{$/m,
      column: /^ {2}[a-z_]+ "[^"]*" [A-Z][A-Z0-9_]*(\([0-9, ]+\))?( \[[^\]]+\])?$/m,
      index: /^ {2}index [a-z_]+ \([a-z_, ]+\)( \[unique\])?$/m,
      rel: /^rel [a-z_]+(\([a-z_, ]+\))? (\|\||\|o)(--|\.\.)(o\{|\|\{|\|\||o\|) [a-z_]+/m,
      group: /^group [a-z_]+ "[^"]*"( \[[^\]]+\])? \{ [^}]+ \}$/m,
      area: /^area [a-z_]+ "[^"]*"( \[[^\]]+\])? \{ [^}]+ \}$/m,
      tail: /^---$/m,
      at: /^@(pos|id|view|meta|ext|target|dbtype) /m,
      comment: /^\s*\/\/ /m,
      mistakes: /^Common mistakes/m,
      closing: /npx @erd-js\/cli check <file>/,
    };
    for (const [name, pattern] of Object.entries(items)) expect(TEXT, name).toMatch(pattern);
  });

  it('(4) 끝 안내: npx @erd-js/cli check <file>, 종료 코드 1 이하면 모든 줄을 읽었다는 뜻', () => {
    const tail = rows.slice(-6).join('\n');
    expect(tail).toContain('npx @erd-js/cli check <file>');
    expect(tail).toMatch(/exit code (is )?(0 or 1|1 or lower)/);
    expect(tail).toMatch(/every line was read/);
  });

  it('(5) 첫 줄(제목 줄)에는 " \' ` \\ $가 없다(AC-AGT-007 (1)(b)가 번들 안에서 찾는 줄)', () => {
    expect(rows[0]).toMatch(/^[^"'`\\$]+$/);
  });
});

describe('AC-AGT-002 요약 가드', () => {
  it('(1) ```erd 블록마다 erd check가 종료 0, 진단 0', () => {
    const blocks = erdBlocks(TEXT);
    expect(blocks.length).toBeGreaterThan(0);
    blocks.forEach((block, at) => {
      const result = check(block);
      // SPEC-AGENT-002: 진단 없는 ok 줄에 읽은 수가 붙는다(`ok (…)`)
      expect({ block: at + 1, code: result.code, out: result.stdout }).toEqual({
        block: at + 1,
        code: 0,
        out: expect.stringMatching(/^sample\.erd: ok \(\d+ tables?, \d+ columns?, [^)\n]*\)\n$/),
      });
    });
  });

  it('(2) 다섯 종류의 속성 키가 모두 요약에 나온다(컬럼은 pk nn unique auto default precision scale note)', () => {
    const keys = parserAttributeKeys();
    expect(Object.keys(keys)).toEqual(['table', 'column', 'index', 'relationship', 'group']);
    expect(keys['column']).toEqual([
      'pk',
      'nn',
      'unique',
      'auto',
      'default',
      'precision',
      'scale',
      'note',
    ]);
    expect(missingAttributeKeys(TEXT, keys)).toEqual([]);
  });

  it('(3) TOP_LEVEL_WORDS·TAIL_WORDS·index·---·erd 1·//가 모두 나온다', () => {
    expect(missingWords(TEXT)).toEqual([]);
  });

  it('(3) 시험 쪽 낱말 index·---는 파서가 받는다: 그 줄은 이슈 0, 첫 글자를 x로 바꾼 이웃은 이슈 1 이상', () => {
    const samples: Record<(typeof EXTRA_WORDS)[number], { rows: string[]; line: number }> = {
      index: { rows: ['erd 1', 'table t {', '  id INT [pk]', '  index ix (id)', '}'], line: 4 },
      '---': { rows: ['erd 1', 'table t {', '  id INT [pk]', '}', '---', '@pos t 0 0'], line: 5 },
    };
    for (const word of EXTRA_WORDS) {
      const sample = samples[word];
      const on = (rows: string[]) =>
        parseErd(`${rows.join('\n')}\n`).errors.filter((e) => e.line === sample.line);
      expect(on(sample.rows), word).toEqual([]);
      const near = [...sample.rows];
      const row = near[sample.line - 1] as string;
      const at = row.indexOf(word);
      near[sample.line - 1] = `${row.slice(0, at)}x${row.slice(at + 1)}`;
      expect(on(near).length, word).toBeGreaterThanOrEqual(1);
    }
  });

  it('(4) 흔한 실수: 틀린 꼴은 오류 진단·종료 2(기본값 줄은 DEFAULT_UNQUOTED 경고·종료 1), 바른 꼴은 종료 1 이하', () => {
    const rows = mistakeRows(TEXT);
    expect(rows.map((row) => row.wrong).sort()).toEqual(Object.keys(MISTAKES).sort());
    for (const row of rows) {
      const where = MISTAKES[row.wrong];
      if (where === undefined) throw new Error(`no context for "${row.wrong}"`);
      const wrong = check(CONTEXTS[where.wrong](row.wrong));
      if (where.warning !== undefined) {
        expect({ form: row.wrong, code: wrong.code }).toEqual({ form: row.wrong, code: 1 });
        expect(wrong.stdout, row.wrong).toContain(`: warning ${where.warning}: `);
        const right = check(CONTEXTS[where.right](row.right));
        expect(right.stdout, row.right).not.toContain(where.warning);
        continue;
      }
      expect({ form: row.wrong, code: wrong.code }).toEqual({ form: row.wrong, code: 2 });
      expect(wrong.stdout, row.wrong).toMatch(/: error /);
      const right = check(CONTEXTS[where.right](row.right));
      expect({ form: row.right, code: right.code <= 1, out: right.stdout }).toEqual({
        form: row.right,
        code: true,
        out: right.stdout,
      });
    }
  });

  it('(5) 다듬은 줄이 //로 시작하지 않는데 //가 든 줄이 없다(줄 끝 주석 없음)', () => {
    const bad = rowsOf(TEXT).filter((row) => !row.trim().startsWith('//') && row.includes('//'));
    expect(bad).toEqual([]);
  });

  it('(6) 가드가 실제로 실패한다: precision을 지운 사본은 빠진 키로 보고된다', () => {
    const keys = parserAttributeKeys();
    const broken = TEXT.replace(/precision/g, 'p_r_e_c');
    expect(missingAttributeKeys(broken, keys)).toContain('column:precision');
    const noIndex = TEXT.replace(/index/g, 'i_n_d_e_x');
    expect(missingWords(noIndex)).toContain('index');
  });
});

describe('AC-AG2-016 기본값 규칙', () => {
  it('[default: "\'…\'"] 예가 있고, default 설명에 single quotes와 숫자·true·null·함수 예가 있다', () => {
    expect(TEXT).toContain(`[default: "'`);
    const rows = rowsOf(TEXT);
    const start = rows.findIndex((row) => row.trimStart().startsWith('default: "<value>"'));
    const end = rows.findIndex((row, at) => at > start && row.trimStart().startsWith('precision:'));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const rule = rows.slice(start, end).join('\n');
    for (const piece of [
      'single quotes',
      `[default: "'ACTIVE'"]`,
      '[default: "0"]',
      '[default: "true"]',
      '[default: "null"]',
      '[default: "now()"]',
    ]) {
      expect(rule, piece).toContain(piece);
    }
  });

  it('틀린 꼴 줄 말고 요약의 모든 default: "…"는 DEFAULT_UNQUOTED에 걸리지 않는다', () => {
    expect(unquotedDefaults(TEXT)).toEqual([]);
    // 판정이 실제로 잡는지: 따옴표 없는 낱말 기본값 한 줄
    expect(unquotedDefaults('  status VARCHAR(10) [default: "ACTIVE"]\n')).toEqual(['ACTIVE']);
  });
});

describe('AC-AG2-017 배치 절과 끝 구역 나눔', () => {
  // SPEC-AGENT-002 0.1.6(SPEC-LAYOUT-001 L11): 크기 수는 공유 크기 모듈의 머리 높이·행 높이·최소 폭이다. 420(폭 상한)은 없다
  it('배치 절에 px, top-left, 머리·행 높이와 최소 폭(공유 크기 모듈), 16, 48, without @pos가 있다', () => {
    const layout = section(TEXT, 'Layout (positions and sizes)', 'Canvas objects and tabs');
    expect(layout).not.toBe('');
    const c = codeConstants();
    const sizes = [c.header, c.row, c.minWidth].map(String);
    for (const piece of ['px', 'top-left', ...sizes, '16', '48', 'without @pos']) {
      expect(layout, piece).toContain(piece);
    }
    expect(layout).not.toContain('420');
  });

  it('끝 구역: @pos @apos @box @line은 에이전트 묶음, @id @dbtype @view @meta @ext는 도구 묶음', () => {
    const mine = paragraph(TEXT, 'You write these lines');
    const tools = paragraph(TEXT, 'Tools write these lines');
    expect(mine).not.toBe('');
    expect(tools).not.toBe('');
    for (const word of ['@pos', '@apos', '@box', '@line']) {
      expect(mine, word).toContain(`${word} `);
      expect(tools, word).not.toContain(`${word} `);
    }
    for (const word of ['@id', '@dbtype', '@view', '@meta', '@ext']) {
      expect(tools, word).toContain(`${word} `);
      expect(mine, word).not.toContain(`${word} `);
    }
    expect(tools).toContain('do not invent new ones');
    expect(mine).not.toContain('do not invent');
  });
});

describe('AC-AG2-018 캔버스 절과 두 번째 예제', () => {
  it('물건 선언 넷, 도형 모양 다섯, 팔레트 이름 전부, @box 넷·셋 꼴, @apos가 있다', () => {
    const canvas = section(TEXT, 'Canvas objects and tabs', 'Second complete example');
    expect(canvas).not.toBe('');
    expect(canvas).toMatch(/^ {2}note <id> "<text>"/m);
    expect(canvas).toMatch(/^ {2}shape <id> <kind> "<text>"/m);
    expect(canvas).toMatch(/^ {2}text <id> "<text>"/m);
    expect(canvas).toMatch(/^ {2}line <id>/m);
    for (const kind of SHAPE_KINDS) expect(mentions(canvas, kind), kind).toBe(true);
    for (const name of COLUMN_STYLE_COLORS) expect(mentions(canvas, name), name).toBe(true);
    expect(canvas).toContain('@box <id> <x> <y> <w> <h>');
    expect(canvas).toMatch(/@box <id> <x> <y> <w> +text/);
    expect(canvas).toContain('@apos <area> <table> <x> <y>');
  });

  it('두 번째 erd 블록: 주제 영역 1개 이상, @apos 자리 1개 이상, note·shape·line 물건', () => {
    const block = erdBlocks(TEXT)[1] as string;
    const { schema, errors } = loadSchema(block, erdAdapter);
    expect(errors).toEqual([]);
    expect(schema.subjectAreas.length).toBeGreaterThanOrEqual(1);
    const placed = schema.subjectAreas.flatMap((a) => Object.keys(a.positions ?? {}));
    expect(placed.length).toBeGreaterThanOrEqual(1);
    const kinds = new Set((schema.canvasObjects ?? []).map((o) => o.kind));
    for (const kind of ['note', 'shape', 'line']) expect(kinds.has(kind as never), kind).toBe(true);
  });

  // SPEC-LAYOUT-001 sync: --all은 표만 다시 놓고 캔버스 물건 자리는 그대로 둔다.
  // 예제를 따라 한 에이전트가 --all 뒤에 경고를 받지 않도록 글·메모를 표 배치 바깥에 둔다
  it('두 번째 erd 블록: erd layout --all 뒤에도 erd check가 종료 0, 진단 0', () => {
    const block = erdBlocks(TEXT)[1] as string;
    const laid = runCli(['layout', '--all', 'sample.erd'], { 'sample.erd': block });
    expect(laid.code, laid.stderr).toBe(0);
    expect(laid.stdout).not.toBe(block);
    const result = check(laid.stdout);
    expect({ code: result.code, out: result.stdout }).toEqual({
      code: 0,
      out: expect.stringMatching(/^sample\.erd: ok \(/),
    });
  });
});

describe('AC-AG2-019 점검표와 첫 예제', () => {
  it('점검표 절에 여덟 항목 문자열이 있다', () => {
    const list = section(TEXT, 'Good ERD checklist', 'Common mistakes');
    expect(list).not.toBe('');
    for (const piece of [
      'primary key',
      'same type',
      'nn',
      'case',
      'logical name',
      'quote',
      'overlap',
      'exit code 0',
    ]) {
      expect(list, piece).toContain(piece);
    }
  });

  it('첫 erd 블록: 테이블 6~8개, 모든 테이블에 기본 키와 논리명, 모든 컬럼에 논리명', () => {
    const { schema, errors } = loadSchema(erdBlocks(TEXT)[0] as string, erdAdapter);
    expect(errors).toEqual([]);
    expect(schema.tables.length).toBeGreaterThanOrEqual(6);
    expect(schema.tables.length).toBeLessThanOrEqual(8);
    for (const table of schema.tables) {
      expect(table.logicalName, table.id).toBeTruthy();
      expect(
        table.columns.some((c) => c.primaryKey),
        table.id,
      ).toBe(true);
      for (const column of table.columns) expect(column.logicalName, column.id).toBeTruthy();
    }
  });
});

describe('AC-AG2-020 그 밖의 에이전트 정보(요약 + CLI README)', () => {
  const BOTH = `${TEXT}\n${README}`;

  it('별칭, 그룹·영역 기준, 자기 참조 rel, <table>.<column>, |o·o{ 뜻이 있다', () => {
    expect(BOTH).toMatch(/INT -> INTEGER/);
    expect(BOTH).toMatch(/DATETIME -> TIMESTAMP/);
    expect([...BOTH.matchAll(/(^|[-.] )Use a group /gm)].length).toBe(1);
    expect([...BOTH.matchAll(/(^|[-.] )Use a subject area /gm)].length).toBe(1);
    expect(BOTH).toMatch(/^\s*rel (\w+)\(\w+\) \S+ \1\(\w+\)/m);
    expect(BOTH).toContain('<table>.<column>');
    expect(BOTH).toMatch(/\|o zero or one/);
    expect(BOTH).toMatch(/o\{ zero or many/);
  });

  it('```sql·```erd 짝 예와 getSchema·명령으로 고치는 API 예가 있다', () => {
    expect(README).toMatch(/```sql\n[\s\S]*?\n```\n[\s\S]*?```erd\n/);
    expect(BOTH).toContain('getSchema()');
    expect(BOTH).toContain('store.execute(');
  });

  it('CLI README의 erd 블록은 erd check 종료 0, 진단 0', () => {
    expect(erdBlocks(README).length).toBeGreaterThan(0);
    expect(blockProblems(README)).toEqual([]);
  });
});

describe('AC-AG2-022 요약 가드', () => {
  it('(1) 모든 erd 블록 진단 0(새 경고 포함), 400줄 이하·ASCII, 배치·캔버스 수와 이름이 코드 상수와 같다', () => {
    expect(blockProblems(TEXT)).toEqual([]);
    expect(shapeProblems(TEXT)).toEqual([]);
    expect(constantDrift(TEXT)).toEqual([]);
  });

  it('코드 상수를 실제로 읽는다(빈 값·NaN 없음)', () => {
    const c = codeConstants();
    for (const value of [c.header, c.row, c.minWidth, c.groupPadding, c.groupTitle]) {
      expect(Number.isFinite(value) && value > 0).toBe(true);
    }
    expect(c.shapes.length).toBeGreaterThan(0);
    expect(c.palette.length).toBeGreaterThan(0);
  });

  // SPEC-AGENT-002 0.1.6: 머리 높이 수를 공유 크기 모듈 값과 다른 수로 바꾼 사본(28→30은 새 값과 같아질 수 있어 쓰지 않음)
  it('(2) 머리 높이 수를 모듈 값과 다른 수로 바꾼 사본은 상수 어긋남으로 실패한다', () => {
    const { header } = codeConstants();
    const copy = TEXT.replace(`height = ${header} +`, `height = ${header + 7} +`);
    expect(copy).not.toBe(TEXT);
    expect(constantDrift(copy).join('\n')).toContain('table height');
  });

  it('(3) 401줄 사본과 새 경고가 나는 예제 사본은 실패한다', () => {
    const rows = rowsOf(TEXT).length;
    const long = TEXT + 'x\n'.repeat(MAX_ROWS + 1 - rows);
    expect(rowsOf(long).length).toBe(MAX_ROWS + 1);
    expect(shapeProblems(long)).toEqual([`${MAX_ROWS + 1} lines (at most ${MAX_ROWS})`]);
    const bare = TEXT.replace(`[nn, default: "'BASIC'"]`, '[nn, default: "BASIC"]');
    expect(bare).not.toBe(TEXT);
    expect(blockProblems(bare).join('\n')).toContain('DEFAULT_UNQUOTED');
  });
});

// SPEC-LAYOUT-001 REQ-LAY-023(M9): 요약의 erd layout 절. 사용법 줄은 CLI 사용법 글을 가져와 비교한다
describe('AC-LAY-023 erd layout 절', () => {
  const TITLE = 'Place tables with erd layout (it writes the @pos and @apos lines for you)';
  const PART = section(TEXT, TITLE, 'Canvas objects and tabs');

  it('사용법 줄이 LAYOUT_USAGE와 같다(두 칸 들여 쓴 줄 하나)', () => {
    expect(PART).not.toBe('');
    const usage = rowsOf(TEXT).filter((row) => row.trimStart().startsWith('erd layout ['));
    expect(usage).toEqual([`  ${LAYOUT_USAGE}`]);
  });

  it('기본 범위, --all, 표준 출력, --write, 오류 파일 거절, --fix-overlaps 여섯이 나온다', () => {
    const pieces = [
      'only tables without a position get one',
      '--all places every table again',
      'goes to standard output',
      '--write\n  rewrites the file',
      'A file with errors is refused (exit code 2)',
      '--fix-overlaps moves only the tables that overlap',
    ];
    for (const piece of pieces) expect(PART, piece).toContain(piece);
  });

  it('옛 크기 어림(28 + 22, 120 to 420)이 없고, 배치 절이 erd layout을 가리킨다', () => {
    expect(TEXT).not.toContain('28 + 22');
    expect(TEXT).not.toContain('120 to 420');
    const layout = section(TEXT, 'Layout (positions and sizes)', TITLE);
    expect(layout).toContain('erd layout (below)');
  });
});
