// 고치기 안내(SPEC-CLI-001 design.md §6.1·§6.3·§6.4, REQ-CLI-016·018·019, 결정 DD14).
// 진단마다 안내(hint), 비슷한 이름(suggestion), 고친 예(example), 연쇄 원인(related)을 붙인다.
// @MX:NOTE: [AUTO] 힌트 목록 = 코드별 항목 { text, variants }. variants는 정해진 순서로 원문 줄과 문맥(테이블 본문 안인지,
// 줄의 첫 낱말)에 대한 단순 조건을 보고, 첫 일치가 이긴다. 없으면 기본 text. 조건은 고정 문자열 비교와 앵커가 있는
// 단순 정규식만 쓰고(중첩 반복 없음), 파일 내용으로 정규식을 만들지 않는다.
// 고친 예는 원문 줄에서 문자열 연산으로 만들고(들여쓰기 유지), 만들 수 없으면 null이다. 예가 그 줄의 진단을 없애는지는
// examples.test.ts가 실제로 바꿔 넣어 본다(AC-CLI-018). 별칭은 받지 않는다(사용자 결정 D4): 안내는 "erd에서는 이렇게 쓴다"만 알린다.
// 속성 키 목록은 core가 진단 세부 정보(`allowed`)로 주므로 사본이 없다(DD5, plan R9). 사본이 남는 고정 목록 넷은 drift.test.ts가 지킨다.
import { estimateTableSize, GROUP_SIDE, GROUP_TITLE } from '@erd-js/core/layout';
import type { Schema } from '@erd-js/core/model';
import { unquotedHint, unsupportedHint } from './lint.js';
import { readName } from './locate.js';
import type { SourceScan } from './locate.js';
import type { Diagnostic, Entry, Format } from './read.js';
import { suggest } from './suggest.js';

// ── 고정 목록 (design.md §6.4, 어긋남 시험 drift.test.ts) ─────────────────────

/** 최상위 줄의 첫 낱말 */
export const TOP_LEVEL_WORDS: readonly string[] = [
  'table',
  'rel',
  'group',
  'area',
  // SPEC-CANVAS-001 캔버스 물건(design.md §2.3)
  'note',
  'shape',
  'text',
  // M6 선
  'line',
];
/** `---` 뒤 끝 구역 줄의 `@` 낱말 */
export const TAIL_WORDS: readonly string[] = [
  'pos',
  'id',
  'view',
  'meta',
  'ext',
  'target',
  'dbtype',
  'box',
  'line',
];

/** 낱말 목록을 "a, b, or c" 꼴로 잇는다. 안내 글이 목록을 따라가게 한다(SPEC-CANVAS-001 design.md §2.3 N5) */
function orList(words: readonly string[]): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')}, or ${words[words.length - 1] as string}`;
}
/** `@view` 줄의 보기 설정 키 */
export const VIEW_KEYS: readonly string[] = [
  'names',
  'notation',
  'fields',
  'viewport',
  'area',
  'shadow',
];
/** 관계 기호 32개: 부모 쪽 4 × 선 2 × 자식 쪽 4 */
export const REL_SYMBOLS: readonly string[] = ['||', '|o', '}o', '}|'].flatMap((parent) =>
  ['..', '--'].flatMap((line) => ['o{', '|{', '||', 'o|'].map((child) => parent + line + child)),
);

// ── 바꿔 쓰기 표 (design.md §6.2, 공개 계약 아님) ──────────────────────────────
// 다른 도구에서 온 낱말을 erd 낱말로 제안만 한다. 파서는 이 낱말들을 받지 않는다.

/** 속성(코드 33) */
export const ATTRIBUTE_REWRITES: ReadonlyMap<string, string> = new Map([
  ['increment', 'auto'],
  ['autoincrement', 'auto'],
  ['auto_increment', 'auto'],
  ['identity', 'auto'],
  ['serial', 'auto'],
  ['primary', 'pk'],
  ['primary_key', 'pk'],
  ['primarykey', 'pk'],
  ['notnull', 'nn'],
  ['not_null', 'nn'],
  ['required', 'nn'],
  ['comment', 'note'],
  ['description', 'note'],
]);
/** 최상위 낱말(코드 13) */
export const TOP_LEVEL_REWRITES: ReadonlyMap<string, string> = new Map([
  ['ref', 'rel'],
  ['relation', 'rel'],
  ['relationship', 'rel'],
  ['entity', 'table'],
  ['tablegroup', 'group'],
]);

// ── 힌트 목록의 모양 ──────────────────────────────────────────────────────────

/** 안내를 고를 때 보는 문맥 */
export interface HintContext {
  readonly d: Diagnostic;
  /** 진단 줄의 원문(끝 `\r` 없음). 줄이 없으면 빈 글 */
  readonly line: string;
  /** 테이블 본문 안의 줄인지(원문 훑기에서 컬럼·인덱스 줄) */
  readonly inBody: boolean;
  readonly format: Format;
  /** 이미 고른 비슷한 이름(없으면 null) */
  readonly suggestion: string | null;
}

type Text = string | ((c: HintContext) => string);
type Example = (c: HintContext) => string | null;

/** 줄 모양 변형 하나. 첫 일치가 이긴다 */
export interface HintVariant {
  readonly when: (c: HintContext) => boolean;
  readonly text: Text;
  readonly example?: Example;
}

/** 코드 하나의 항목 */
export interface HintEntry {
  readonly text: Text;
  readonly variants?: readonly HintVariant[];
  readonly example?: Example;
}

// ── 문자열 도우미 (원문 줄은 믿을 수 없는 입력: 읽기만 하고 정규식을 만들지 않는다) ──

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const indentOf = (line: string): string => line.slice(0, line.length - line.trimStart().length);
const trimmed = (c: HintContext): string => c.line.trim();
const detail = (c: HintContext, name: string): string => {
  const value = c.d.details[name];
  return typeof value === 'string' ? value : '';
};
/** 이름이 있으면 ` "<이름>"`, 없으면 빈 글(세부 정보가 아직 이어지지 않은 코드용) */
const named = (value: string): string => (value === '' ? '' : ` "${value}"`);
const allowedOf = (c: HintContext): string[] => {
  const value = c.d.details['allowed'];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
};

/** 이름을 erd 글로 쓴다: 식별자면 그대로, 아니면 백틱(백틱·역슬래시는 이스케이프) */
export function writeName(name: string): string {
  return IDENT.test(name) ? name : `\`${name.replace(/[\\`]/g, (ch) => `\\${ch}`)}\``;
}

/** 따옴표·백틱 안과 괄호 안을 건너뛰며 `,`로 나눈다 */
export function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === '`') quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

interface AttrList {
  readonly open: number;
  /** 닫는 `]` 위치, 닫히지 않았으면 -1 */
  readonly close: number;
  readonly entries: string[];
}

/** 줄의 첫 속성 목록 `[ … ]`(따옴표·백틱 밖의 첫 `[`) */
function attrList(line: string): AttrList | null {
  let quote: string | null = null;
  let open = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === '`') quote = ch;
    else if (ch === '[' && open < 0) open = i;
    else if (ch === ']' && open >= 0) {
      return { open, close: i, entries: entriesIn(line.slice(open + 1, i)) };
    }
  }
  return open < 0 ? null : { open, close: -1, entries: entriesIn(line.slice(open + 1)) };
}

const entriesIn = (text: string): string[] =>
  splitTop(text)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');

/** 속성 목록을 새 항목으로 바꾼 줄. 항목이 없으면 목록과 그 앞 공백을 지운다 */
function withEntries(line: string, list: AttrList, entries: readonly string[]): string {
  const after = list.close < 0 ? '' : line.slice(list.close + 1);
  if (entries.length === 0) {
    const head = line.slice(0, list.open).replace(/[ \t]+$/, '');
    return after === '' || /^[ \t]/.test(after) ? head + after : `${head} ${after}`;
  }
  return `${line.slice(0, list.open)}[${entries.join(', ')}]${after}`;
}

const keyOf = (entry: string): string => {
  const colon = entry.indexOf(':');
  return (colon < 0 ? entry : entry.slice(0, colon)).trim();
};
const valueOf = (entry: string): string => {
  const colon = entry.indexOf(':');
  return colon < 0 ? '' : entry.slice(colon + 1).trim();
};

/** 속성 목록의 항목을 하나씩 바꾼다. 바뀐 것이 없으면 null */
function mapEntries(line: string, change: (entry: string, index: number) => string | null) {
  const list = attrList(line);
  if (list === null) return null;
  let changed = false;
  const entries: string[] = [];
  list.entries.forEach((entry, index) => {
    const next = change(entry, index);
    if (next !== entry) changed = true;
    if (next !== null) entries.push(next);
  });
  return changed ? withEntries(line, list, entries) : null;
}

/** 키가 `key`인 첫 항목만 바꾼다(null이면 지운다) */
function changeAttribute(line: string, key: string, next: (entry: string) => string | null) {
  let done = false;
  return mapEntries(line, (entry) => {
    if (done || keyOf(entry) !== key) return entry;
    done = true;
    return next(entry);
  });
}

/** 큰따옴표 없는 값에 공백·괄호가 있으면 큰따옴표 문자열로, NOT NULL·PRIMARY KEY는 nn·pk로 */
function repairEntry(entry: string): string {
  const words = entry.toLowerCase().split(/\s+/).join(' ');
  if (words === 'not null') return 'nn';
  if (words === 'primary key') return 'pk';
  const value = valueOf(entry);
  if (entry.includes(':') && value !== '' && !value.startsWith('"') && /[\s()]/.test(value)) {
    return `${keyOf(entry)}: ${JSON.stringify(value)}`;
  }
  return entry;
}

/** 속성 목록을 고친 줄(C13·C22·C21·R13·C5). 닫는 `]`가 없으면 더한다. 고칠 것이 없으면 null */
function repairAttributes(line: string): string | null {
  const list = attrList(line);
  if (list === null) return null;
  const entries = list.entries.map(repairEntry);
  const changed = list.close < 0 || entries.some((entry, i) => entry !== list.entries[i]);
  return changed ? withEntries(line, list, entries) : null;
}

/**
 * 줄에서 이름 `from`이 낱말(식별자 또는 백틱 이름)로 정확히 한 번 나오면 `to`로 바꾼다. 두 번 이상이면 어느 것인지
 * 알 수 없으므로 null(틀린 예는 예가 없는 것보다 나쁘다).
 */
function replaceName(line: string, from: string, to: string): string | null {
  const spots: [number, number][] = [];
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    const startsWord =
      ch === '`' || (/[A-Za-z0-9_]/.test(ch) && !/[A-Za-z0-9_]/.test(line[i - 1] ?? ''));
    if (!startsWord) continue;
    const read = readName(line, i);
    if (read === null) continue;
    if (read.name === from) spots.push([i, read.end]);
    i = read.end - 1;
  }
  const spot = spots.length === 1 ? spots[0] : undefined;
  return spot === undefined ? null : line.slice(0, spot[0]) + writeName(to) + line.slice(spot[1]);
}

/** 진단 열부터 공백·괄호·따옴표 앞까지의 이름(백틱 없이 쓴 비ASCII 이름 `회원`) */
function looseTokenAt(c: HintContext): { start: number; end: number; name: string } | null {
  const start = (c.d.column ?? 1) - 1;
  let end = start;
  while (end < c.line.length && !' \t{}[]()",'.includes(c.line[end] as string)) end++;
  const name = c.line.slice(start, end);
  // ASCII가 아닌 글자가 있는 이름만(`:` 같은 구두점 하나를 이름으로 보지 않는다)
  const nonAscii = [...name].some((ch) => ch.charCodeAt(0) > 0x7f);
  return nonAscii && !name.startsWith('`') ? { start, end, name } : null;
}

const backtickToken: Example = (c) => {
  const token = looseTokenAt(c);
  return token === null
    ? null
    : c.line.slice(0, token.start) + writeName(token.name) + c.line.slice(token.end);
};

/** 한 줄 테이블 `table a { id INT [pk] }`을 여러 줄로(T7) */
const splitOneLineTable: Example = (c) => {
  const open = c.line.indexOf('{');
  const close = c.line.lastIndexOf('}');
  if (open < 0 || close <= open || c.line.slice(close + 1).trim() !== '') return null;
  const columns = entriesIn(c.line.slice(open + 1, close));
  if (columns.length === 0) return null;
  const indent = indentOf(c.line);
  return [
    `${c.line.slice(0, open).trimEnd()} {`,
    ...columns.map((column) => `${indent}  ${column}`),
    `${indent}}`,
  ].join('\n');
};

/** `unique index ux (a, b)` → `index ux (a, b) [unique]`(I2) */
const uniqueIndexLine: Example = (c) => {
  const rest = c.line.trimStart().replace(/^unique\s+/, '');
  const line = indentOf(c.line) + rest;
  const list = attrList(line);
  if (list === null) return `${line.trimEnd()} [unique]`;
  return list.entries.includes('unique')
    ? line
    : withEntries(line, list, ['unique', ...list.entries]);
};

const NAME = '(?:[A-Za-z_][A-Za-z0-9_]*|`[^`]*`)(?:\\([^)]*\\))?';
/** 다른 도구의 관계 줄 `member ||--o{ orders : places`(R8) */
const OTHER_REL = new RegExp(`^(${NAME})\\s+(\\S{6})\\s+(${NAME})(?:\\s*:.*)?$`);
/** DBML 관계 줄 `Ref: b.a_id > a.id`(R9) */
const DBML_REF =
  /^ref\s*:\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*([<>-])\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/i;
/** 점 표기 `a.id`(R10) */
const DOTTED = /\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\b/g;
/** 컬럼 줄에서 논리명이 타입 뒤에 온 모양 `id INT "ID" [pk]`(C23) */
const LOGICAL_AFTER_TYPE = /^(\S+)\s+([^\s"]+)\s+("(?:[^"\\]|\\.)*")(.*)$/;
/** SQL 타입처럼 보이는 낱말(대문자로 시작, 선택 길이) */
const TYPE_WORD = /^[A-Z][A-Z0-9_]*(?:\([0-9, ]*\))?$/;

const otherRelLine = (c: HintContext): RegExpExecArray | null => {
  const match = OTHER_REL.exec(trimmed(c));
  return match !== null && REL_SYMBOLS.includes(match[2] as string) ? match : null;
};

const firstWord = (text: string): string => /^[A-Za-z_][A-Za-z0-9_]*/.exec(text)?.[0] ?? '';

// ── 힌트 목록 ────────────────────────────────────────────────────────────────

const COLUMN_FORM =
  'A column line is: <name> ["logical name"] <TYPE>[(n) or (p, s)] [attributes], one column per line.';
const NON_ASCII_NAME =
  'Names that are not ASCII letters, digits, or "_" must be written in backticks. Use the same backticks wherever the name is referenced.';
const SYMBOLS_TEXT =
  'A relationship symbol is six characters: ||..o{ (one to many), ||--o{ (identifying one to many), ||..|| (one to one), ||..o| (one to zero or one). The parent side may be |o (zero or one). Many-to-many is }o..o{ or }o--o{ and takes no columns: rel a }o..o{ b.';

const nonAsciiName: HintVariant = {
  when: (c) => looseTokenAt(c) !== null,
  text: NON_ASCII_NAME,
  example: backtickToken,
};

/**
 * 겹침 힌트 셋의 끝 문장: 표 크기 규칙과 권장 간격(SPEC-LAYOUT-001 plan.md §I, design.md §5.2·§5.3).
 * 수는 공유 표 크기 모듈에서 읽는다: 빈 표 = 머리 높이·최소 폭, 컬럼 하나 더 = 행 높이(estimateTableSize, 숫자를 따로 적지 않는다)
 */
const TABLE_SIZE_NOTE = ((): string => {
  const empty = estimateTableSize({ id: 't', physicalName: 't', columns: [] });
  const one = estimateTableSize({
    id: 't',
    physicalName: 't',
    columns: [{ id: 'c', physicalName: 'c', dataType: 'INT', nullable: true, primaryKey: false }],
  });
  return `Sizes follow the editor: a table is ${empty.height} + ${one.height - empty.height} px per shown column tall and as wide as its longest row (at least ${empty.width} px); leave 40 px or more between boxes.`;
})();

/** 겹침 힌트 넷의 마지막 문장(SPEC-LAYOUT-001 plan.md §I 힌트 글, REQ-LAY-032) */
const FIX_OVERLAPS = 'Run erd layout --fix-overlaps <file> to move only the overlapping tables.';

/** 코드별 힌트 목록(core 65, CLI 4, 검사 결과 19, CLI 검사 6). hints.test.ts가 빠진 코드와 남는 키를 본다 */
export const HINTS: Readonly<Record<string, HintEntry>> = {
  // ── core 1x 구조 ──
  ERD10: {
    text: 'The first line of an .erd file must be exactly "erd 1".',
    variants: [
      {
        when: (c) => /^Table\b/.test(trimmed(c)),
        text: 'The first line of an .erd file must be exactly "erd 1". Keywords are lowercase (table), and attributes are single words such as [pk].',
      },
    ],
  },
  ERD11: {
    text: 'Only version 1 is supported. The header line is "erd 1".',
    example: (c) => (trimmed(c).startsWith('erd') ? 'erd 1' : null),
  },
  ERD12: {
    text: 'Close the table block with a line holding only "}" before the next top-level line.',
  },
  ERD13: {
    text: `Top-level lines start with ${orList(TOP_LEVEL_WORDS)}. Lines after "---" start with "@". Comments start with "//".`,
    variants: [
      {
        when: (c) => DBML_REF.test(trimmed(c)),
        text: 'A relationship is a rel line: rel <parent>(<columns>) <symbol> <child>(<columns>). Symbols: ||..o{ (one to many), ||--o{ (identifying).',
        example: (c) => {
          const m = DBML_REF.exec(trimmed(c));
          if (m === null) return null;
          const [, lt, lc, op, rt, rc] = m;
          // DBML `>`는 왼쪽이 자식(다대일), `<`는 왼쪽이 부모, `-`는 일대일
          if (op === '>') return `rel ${rt}(${rc}) ||..o{ ${lt}(${lc})`;
          return `rel ${lt}(${lc}) ${op === '<' ? '||..o{' : '||..||'} ${rt}(${rc})`;
        },
      },
      {
        when: (c) => otherRelLine(c) !== null,
        text: 'A relationship line starts with the word rel: rel <parent> <symbol> <child>. A relationship name after ":" is not part of the line.',
        example: (c) => {
          const m = otherRelLine(c);
          return m === null ? null : `rel ${m[1]} ${m[2]} ${m[3]}`;
        },
      },
      {
        when: (c) => /^create\s+table\b/i.test(trimmed(c)),
        text: 'SQL DDL is not .erd. Write a table block: table <name> { on one line, one column per indented line, and "}" alone on the last line.',
      },
      {
        when: (c) => trimmed(c).startsWith('#'),
        text: 'Comments start with "//".',
        example: (c) => `${indentOf(c.line)}// ${trimmed(c).replace(/^#+\s*/, '')}`,
      },
      {
        when: (c) => trimmed(c).startsWith('/*'),
        text: 'Comments start with "//" and run to the end of the line. Block comments /* */ are not supported.',
        example: (c) => {
          const m = /^\/\*(.*)\*\/$/.exec(trimmed(c));
          return m === null ? null : `${indentOf(c.line)}// ${(m[1] as string).trim()}`;
        },
      },
      {
        when: (c) => {
          const word = firstWord(trimmed(c));
          return TOP_LEVEL_WORDS.includes(word.toLowerCase()) && word !== word.toLowerCase();
        },
        text: `Keywords are lowercase: ${TOP_LEVEL_WORDS.join(', ')}.`,
        example: (c) => {
          const word = firstWord(trimmed(c));
          return indentOf(c.line) + word.toLowerCase() + trimmed(c).slice(word.length);
        },
      },
      {
        when: (c) => trimmed(c) === '}',
        text: 'This "}" has no open table block. A failed line above, or an earlier "}", already ended the block.',
      },
      {
        when: (c) => /^[ \t]/.test(c.line),
        text: 'This indented line is outside any table block. A "}" or a failed table line above ended the block early, so this line was read as a top-level line.',
      },
    ],
  },
  ERD14: {
    text: `Lines after "---" start with ${orList(TAIL_WORDS.map((w) => `@${w}`))}.`,
  },
  // ── core 2x 낱말 ──
  ERD20: {
    text: 'Remove or fix the unexpected text.',
    variants: [
      {
        when: (c) => c.inBody && /^unique\s+index\s/.test(trimmed(c)),
        text: 'This line was read as a column named "unique". An index line starts with the word "index"; uniqueness is the attribute [unique] after the column list.',
        example: uniqueIndexLine,
      },
      {
        when: (c) => /^table\s/.test(trimmed(c)) && !c.inBody && /\{.*\S.*\}\s*$/.test(c.line),
        text: 'A table block spans several lines: "{" ends the table line, each column has its own indented line, and "}" stands alone.',
        example: splitOneLineTable,
      },
      {
        when: (c) => c.inBody && /^table\s/.test(trimmed(c)),
        text: 'A table line cannot stand inside another table block. End the block above with "}" first.',
      },
      {
        when: (c) => c.inBody && /^rel\s/.test(trimmed(c)),
        text: 'A rel line goes after the table blocks, not inside one.',
      },
      {
        when: (c) => trimmed(c).endsWith(','),
        text: 'Columns are separated by line breaks, not commas. Remove the trailing comma.',
        example: (c) => c.line.replace(/\s*,\s*$/, ''),
      },
      {
        when: (c) => c.inBody && /\snot\s+null\s*$/i.test(c.line),
        text: 'NOT NULL is the attribute nn in brackets after the type. Columns are nullable by default.',
        example: (c) =>
          c.line.includes('[') ? null : c.line.replace(/\s+not\s+null\s*$/i, ' [nn]'),
      },
      {
        when: (c) => c.inBody && /\s\/\//.test(c.line),
        text: 'Comments must stand on their own line, starting with "//".',
        example: (c) => {
          const at = c.line.search(/\s\/\//);
          const head = c.line.slice(0, at);
          return (head.match(/"/g) ?? []).length % 2 === 0 ? head.trimEnd() : null;
        },
      },
      {
        when: (c) => c.inBody && LOGICAL_AFTER_TYPE.test(trimmed(c)),
        text: 'The logical name in double quotes comes right after the column name, before the type.',
        example: (c) => {
          const m = LOGICAL_AFTER_TYPE.exec(trimmed(c));
          return m === null ? null : `${indentOf(c.line)}${m[1]} ${m[3]} ${m[2]}${m[4]}`;
        },
      },
      { when: (c) => c.inBody, text: COLUMN_FORM },
    ],
  },
  ERD21: {
    text: (c) => `Expected "${detail(c, 'expected')}" here.`,
    variants: [
      {
        when: (c) => detail(c, 'expected') === ']' && /\bnot\s+null\b/i.test(c.line),
        text: 'Attribute keys are single words. NOT NULL is the attribute nn; columns are nullable by default.',
        example: (c) => repairAttributes(c.line),
      },
      {
        when: (c) => detail(c, 'expected') === ']' && /\bprimary\s+key\b/i.test(c.line),
        text: 'Attribute keys are single words. PRIMARY KEY is the attribute pk.',
        example: (c) => repairAttributes(c.line),
      },
      {
        when: (c) => detail(c, 'expected') === ']',
        text: 'An attribute list holds single-word keys and key: value pairs separated by commas, closed by "]". A value with spaces or parentheses must be a double-quoted string, for example [default: "now()"].',
        example: (c) => repairAttributes(c.line),
      },
      {
        when: (c) => detail(c, 'expected') === '{' && /^table\s/.test(trimmed(c)),
        text: 'A table line ends with "{". The columns follow on their own lines, and "}" alone closes the block.',
        example: (c) => `${c.line.trimEnd()} {`,
      },
      {
        when: (c) =>
          detail(c, 'expected') === '(' &&
          firstWord(trimmed(c)) === 'index' &&
          TYPE_WORD.test(trimmed(c).split(/\s+/)[1] ?? ''),
        text: '"index" starts an index line. A column with a reserved name must be written in backticks.',
        example: (c) => `${indentOf(c.line)}\`index\`${trimmed(c).slice('index'.length)}`,
      },
      {
        when: (c) => detail(c, 'expected') === '(' && firstWord(trimmed(c)) === 'index',
        text: 'An index line is: index <name> (<columns>) [unique]. The column list is in parentheses.',
        example: (c) => {
          const m = /^index\s+([A-Za-z_]\w*|`[^`]*`)\s+([^([][^[]*?)\s*(\[.*)?$/.exec(trimmed(c));
          if (m === null) return null;
          return `${indentOf(c.line)}index ${m[1]} (${m[2]})${m[3] === undefined ? '' : ` ${m[3]}`}`;
        },
      },
    ],
  },
  ERD22: {
    text: (c) => `Expected ${detail(c, 'expected') || 'a name'} here.`,
    variants: [
      {
        when: (c) => detail(c, 'expected') === 'column type' && /^indexes\b/.test(trimmed(c)),
        text: 'There is no indexes block. Write each index as its own line inside the table: index <name> (<columns>) [unique]. The "}" of this block closed the table early, so the lines after it were read outside the table.',
      },
      nonAsciiName,
      {
        when: (c) => c.inBody && /^note\s*:/i.test(trimmed(c)),
        text: 'A table note is the attribute [note: "…"] on the table line, not a line in the block.',
      },
      {
        when: (c) => c.inBody && trimmed(c).startsWith('('),
        text: 'A line inside a table starts with a column name or the word "index". An index line is: index <name> (<columns>) [unique].',
      },
      {
        when: (c) => /^\}\s*\S/.test(trimmed(c)),
        text: 'The "}" that closes a table must stand alone on its line. Put a comment on its own line.',
        example: (c) => `${indentOf(c.line)}}`,
      },
      {
        when: (c) => detail(c, 'expected') === 'column type',
        text: `Every column needs a type after its name, for example INT or VARCHAR(255). ${COLUMN_FORM}`,
      },
      {
        when: (c) => detail(c, 'expected') === 'index name',
        text: 'An index line is: index <name> (<columns>) [unique]. The name comes right after "index".',
      },
    ],
  },
  ERD23: {
    text: 'Write a double-quoted string here.',
    variants: [
      {
        when: (c) => /^(?:group|area)\s/.test(trimmed(c)),
        text: 'A group or area line is: group <id> "<label>" { <tables> }. The label in double quotes is required.',
      },
    ],
  },
  ERD24: { text: 'The number is too large.' },
  ERD25: {
    text: 'Write a number here.',
    variants: [
      {
        when: (c) => c.line.startsWith('﻿'),
        text: 'The file starts with a byte order mark (U+FEFF). Save the file as UTF-8 without BOM.',
        example: (c) => c.line.slice(1),
      },
      {
        when: (c) => trimmed(c) === 'erd',
        text: 'The header line is "erd 1".',
        example: () => 'erd 1',
      },
      {
        when: (c) => trimmed(c).startsWith('@pos'),
        text: '@pos takes a table name and two numbers separated by spaces: @pos <table> <x> <y>.',
      },
      {
        when: (c) => c.inBody,
        text: 'Type arguments are numbers: VARCHAR(255), DECIMAL(10, 2).',
      },
    ],
  },
  ERD26: { text: 'A \\u escape needs four hex digits, for example \\u00e9.' },
  ERD27: { text: 'Allowed escapes are \\n, \\r, \\t, \\\\, \\", \\` and \\uXXXX.' },
  ERD28: {
    text: (c) =>
      detail(c, 'kind') === 'name'
        ? 'Close the name with a backtick (`).'
        : 'Close the string with a double quote (").',
  },
  ERD29: { text: 'Write the occurrence number after "#", for example a#2.' },
  // ── core 3x 속성·모양 ──
  ERD30: { text: 'Expected an attribute key. Remove the empty entry or the extra comma in [ ].' },
  ERD31: {
    text: (c) => `Each attribute may appear once. Remove the repeated "${detail(c, 'key')}".`,
    example: (c) => {
      const seen = new Set<string>();
      return mapEntries(c.line, (entry) => {
        const key = keyOf(entry);
        if (seen.has(key)) return null;
        seen.add(key);
        return entry;
      });
    },
  },
  ERD32: {
    text: 'Write a value after ":".',
    variants: [
      {
        when: (c) => /\bref\s*:/.test(c.line),
        text: 'There is no ref attribute. Write a relationship as its own line after the tables: rel <parent>(<columns>) ||..o{ <child>(<columns>).',
      },
      {
        when: (c) => /:\s*'/.test(c.line),
        text: 'Strings use double quotes, not single quotes.',
        example: (c) =>
          mapEntries(c.line, (entry) => {
            const value = valueOf(entry);
            return /^'.*'$/.test(value)
              ? `${keyOf(entry)}: ${JSON.stringify(value.slice(1, -1))}`
              : entry;
          }),
      },
    ],
  },
  ERD33: {
    text: (c) => {
      const allowed = allowedOf(c);
      return allowed.length === 0
        ? `"${detail(c, 'key')}" is not an attribute here.`
        : `"${detail(c, 'key')}" is not an attribute here. Allowed: ${allowed.join(', ')}.`;
    },
    variants: [
      {
        when: (c) => detail(c, 'key').toLowerCase() === 'null',
        text: 'Columns are nullable by default; remove "null". NOT NULL is the attribute nn.',
        example: (c) => changeAttribute(c.line, detail(c, 'key'), () => null),
      },
      {
        when: (c) => detail(c, 'key') === 'cascade' && allowedOf(c).includes('on_delete'),
        text: 'A referential action is a value: on_delete: cascade or on_update: cascade.',
        example: (c) => changeAttribute(c.line, 'cascade', () => 'on_delete: cascade'),
      },
      {
        when: (c) => detail(c, 'key') === 'name' && firstWord(trimmed(c)) === 'index',
        text: 'The index name is the word after "index"; it is not an attribute.',
        example: (c) => changeAttribute(c.line, 'name', () => null),
      },
    ],
    example: (c) =>
      changeAttribute(c.line, detail(c, 'key'), (entry) =>
        c.suggestion === null ? null : c.suggestion + entry.slice(keyOf(entry).length).trimEnd(),
      ),
  },
  ERD34: {
    text: (c) => `The value of "${detail(c, 'key')}" has the wrong kind.`,
    variants: [
      {
        when: (c) => detail(c, 'valueKind') === 'string',
        text: (c) =>
          `"${detail(c, 'key')}" takes a string. Write numbers and expressions in double quotes.`,
        example: (c) =>
          changeAttribute(c.line, detail(c, 'key'), (entry) => {
            const value = valueOf(entry);
            return value === '' || value.startsWith('"')
              ? entry
              : `${keyOf(entry)}: ${JSON.stringify(value)}`;
          }),
      },
      {
        when: (c) => detail(c, 'valueKind') === 'bool',
        text: (c) => `"${detail(c, 'key')}" is a flag: write it alone, or use true or false.`,
      },
      {
        when: (c) => detail(c, 'valueKind') === 'number',
        text: (c) => `"${detail(c, 'key')}" takes a number.`,
      },
      {
        when: (c) => detail(c, 'valueKind') === 'names',
        text: (c) => `"${detail(c, 'key')}" takes column names separated by commas.`,
      },
    ],
  },
  ERD35: { text: '"indexes" only accepts 0. Write [indexes: 0] or remove the attribute.' },
  ERD36: { text: 'A type takes at most two numbers: (length) or (precision, scale).' },
  ERD37: {
    text: 'Give precision and scale either in the type, DECIMAL(10, 2), or as attributes, not both.',
  },
  ERD38: {
    text: SYMBOLS_TEXT,
    variants: [
      {
        when: (c) => /^rel\s/.test(trimmed(c)) && /\b[A-Za-z_]\w*\.[A-Za-z_]\w*\b/.test(c.line),
        text: 'Columns of a relationship are written in parentheses after the table: rel a(id) ||..o{ b(a_id), not a.id.',
        example: (c) => c.line.replace(DOTTED, '$1($2)'),
      },
    ],
  },
  ERD39: {
    text: '"linked" needs explicit child columns: rel a(id) ||..o{ b(a_id) [linked: a_id].',
  },
  // ── core 4x 참조 ──
  ERD40: {
    text: (c) =>
      `No table "${detail(c, 'table')}" is defined in this file. Table names are case-sensitive; use the name written after "table".`,
    example: (c) =>
      c.suggestion === null ? null : replaceName(c.line, detail(c, 'table'), c.suggestion),
  },
  ERD41: {
    text: (c) => `Table "${detail(c, 'table')}" has no column "${detail(c, 'column')}".`,
    example: (c) =>
      c.suggestion === null ? null : replaceName(c.line, detail(c, 'column'), c.suggestion),
  },
  ERD42: {
    text: (c) => `Table "${detail(c, 'table')}" has no column "${detail(c, 'column')}".`,
    example: (c) =>
      c.suggestion === null ? null : replaceName(c.line, detail(c, 'column'), c.suggestion),
  },
  ERD43: {
    text: (c) =>
      `The index lists column "${detail(c, 'column')}", which table "${detail(c, 'table')}" does not have.`,
    example: (c) =>
      c.suggestion === null ? null : replaceName(c.line, detail(c, 'column'), c.suggestion),
  },
  ERD44: {
    text: 'No relationship matches this @id line. Write the endpoints as in the rel line, for example @id rel a(id)-b(a_id) <id>.',
  },
  ERD45: { text: 'No index matches this @id line. Write it as @id ix <table>.<index> <id>.' },
  ERD46: {
    text: 'The @ext target does not match a table, relationship, group, or area in this file.',
  },
  ERD47: {
    text: (c) =>
      `Table "${detail(c, 'table')}" has no primary key column. Mark one with [pk], or list the parent columns in the rel line.`,
  },
  ERD48: { text: 'A linked column must be one of the child columns listed in the rel line.' },
  // ── core 5x~6x 중복·충돌 ──
  ERD50: { text: 'Only one @target line is allowed. Remove the extra line.' },
  ERD51: { text: 'Only one @pos line per table is allowed. Remove the extra line.' },
  ERD52: { text: 'Only one @view line is allowed. Remove the extra line.' },
  ERD53: { text: 'Only one @meta line is allowed. Merge the JSON objects into one line.' },
  ERD54: {
    text: (c) =>
      `"${detail(c, 'key')}" is a field the format already uses. Rename it in the @ext JSON.`,
  },
  ERD55: { text: 'Each element may have one @ext line. Merge the JSON objects into one line.' },
  ERD56: { text: 'Only one @dbtype line per column and database is allowed.' },
  ERD57: { text: 'Only one @id line per table is allowed.' },
  ERD58: { text: 'The @id line lists more column IDs than the table has columns.' },
  ERD59: { text: 'Only one @id line per relationship is allowed.' },
  ERD60: { text: 'Only one @id line per index is allowed.' },
  ERD61: {
    text: (c) =>
      `A table belongs to one group only. Remove "${detail(c, 'table')}" from one of the groups.`,
  },
  ERD62: {
    text: (c) => `Each view setting may appear once. Remove the repeated "${detail(c, 'key')}".`,
  },
  // ── SPEC-AREA-001 design.md §2.2 @apos 오류(M1에서 M5 몫을 앞당김). 이름 세부 정보(read.ts)는 M5에서 잇는다 ──
  ERD63: {
    text: (c) =>
      `No subject area${named(detail(c, 'area'))} is defined. Write the id used in an area line.`,
  },
  ERD64: {
    text: (c) =>
      `Table${named(detail(c, 'table'))} is not in area${named(detail(c, 'area'))}. Add it to the area line or remove this @apos line.`,
  },
  ERD65: { text: 'Only one @apos line per area and table is allowed. Remove the extra line.' },
  // ── SPEC-CANVAS-001 design.md §2.5 캔버스 물건(66~69 끝 구역 참조·중복·자리 없음) ──
  ERD66: {
    text: (c) =>
      `No canvas object${named(detail(c, 'object'))} of that kind is declared. Declare it first with a note, shape, text, or line line before "---". A line takes @line, the others take @box.`,
  },
  ERD67: {
    text: 'Only one @box or @line line per canvas object is allowed. Remove the extra line.',
  },
  ERD68: {
    text: (c) =>
      // detail은 없는 이름을 빈 글로 준다(undefined가 아니다): 두 끝이 같으면 끝 이름이 없다
      detail(c, 'end') === ''
        ? `The two ends of line${named(detail(c, 'object'))} are the same. Point one end at another table, note, or shape, or use a free point (x y).`
        : `Line${named(detail(c, 'object'))} ends at${named(detail(c, 'end'))}, which is not a table, note, or shape shown in the same tab. Write a visible table or note/shape id, or a free point (x y).`,
  },
  ERD69: {
    text: (c) =>
      `Canvas object${named(detail(c, 'object'))} needs a position line, for example @box <id> 40 40 200 120 (text takes three numbers: x y width), or @line <id> <end> <end> for a line.`,
  },
  // ── core 7x 끝 구역 값 ──
  ERD70: { text: 'The physical type is empty. Write a type, for example TEXT.' },
  ERD71: {
    text: (c) =>
      `The value of "${detail(c, 'key')}" in @ext is invalid and was dropped; the rest of the line was kept.`,
  },
  ERD72: { text: 'Write view settings as key=value pairs separated by spaces.' },
  ERD73: { text: `View settings are ${VIEW_KEYS.join(', ')}.` },
  ERD74: {
    text: '@view needs both names= and notation=, for example @view names=logical notation=ie.',
  },
  ERD75: {
    text: (c) => `Allowed values: ${allowedOf(c).join(', ')}.`,
  },
  ERD76: { text: 'The value must be valid JSON: double-quoted keys and strings.' },
  ERD77: { text: 'The value must be a JSON object { … }.' },
  // ── SPEC-CANVAS-001 캔버스 물건(78 ID 겹침, 79 값 범위) ──
  ERD78: {
    text: (c) =>
      `The id${named(detail(c, 'id'))} is already used by a table, column, relationship, group, area, or another canvas object. Choose a new id.`,
  },
  ERD79: {
    text: 'Canvas object values: size 12, 14, 16, 20, 24, or 32; border 1, 2, or 4; align "left", "center", or "right"; shape rect, rounded, ellipse, diamond, or cylinder; width at least 40, height at least 24; @box takes x y w h (text: x y w).',
  },
  ERD80: {
    text: 'A line route is "straight", "elbow", or "curve". The line was read as straight; fix the route value or remove it.',
  },
  ERD81: {
    text: 'When the left (parent) end is many, the relationship has no columns: write "rel a }o--o{ b". For a foreign key, put the key side on the left: "rel a(id) ||--o{ b(a_id)".',
  },
  // ── CLI 코드 (design.md §2.6) ──
  ERD00: {
    text: 'This problem has no code. Fix the line as the message says and run erd check again.',
  },
  ERD90: {
    text: 'The YAML is not well-formed. Check the indentation and the list markers ("- ") near this line.',
  },
  ERD91: {
    text: 'The JSON is not well-formed. Check quotes, commas, and brackets near this position.',
  },
  ERD92: {
    text: 'The value at this path has the wrong type for an erd schema. Fix it as the message says.',
  },
  // ── 검사 결과 (packages/core/src/model/validate.ts LoadFindingCode) ──
  REL_MISSING_REF: { text: 'The relationship points at a table or column that does not exist.' },
  FK_TYPE_MISMATCH: { text: 'Give the child (FK) columns the same types as the parent columns.' },
  FK_NULL_RULE: {
    text: 'The nullability of the FK columns does not match the relationship: check [nn] on the child columns against the parent side (|| or |o) and the line (-- or ..).',
  },
  IDENTIFYING_CYCLE: {
    text: 'Identifying relationships (--) must not form a cycle. Make one of them non-identifying (..).',
  },
  DUPLICATE_NAME: {
    text: 'Physical table names must be unique.',
    variants: [
      {
        when: (c) => c.d.element?.kind === 'column',
        text: 'Column names in a table must be unique. Rename or remove the repeated column.',
      },
    ],
  },
  OWNED_NOT_CHILD: { text: 'Owned columns must be child columns of the relationship.' },
  GROUP_MISSING_REF: { text: 'The table refers to a group that does not exist.' },
  AREA_MISSING_REF: {
    text: 'The area lists a table that does not exist. Remove it or fix the name.',
  },
  INDEX_MISSING_REF: { text: 'The index lists a column that is not in its table.' },
  DUPLICATE_TABLE_ID: {
    text: (c) =>
      `More than one "table ${c.d.element?.name ?? ''}" block. rel, @pos, and group lines bind to the first one, so this table is unreachable. Rename one table or merge the blocks.`,
    variants: [
      { when: (c) => c.format !== 'erd', text: 'Table IDs must be unique. Change one "id".' },
    ],
  },
  REL_ID_DUPLICATE: {
    text: 'Two relationships share an ID. Remove the duplicate @id line or change one ID.',
  },
  REL_COLUMN_COUNT: { text: 'List as many child columns as parent columns, in the same order.' },
  FK_LINKED_NULL_MISMATCH: {
    text: 'The linked FK columns differ in nullability from the relationship rule. Check [nn] on them.',
  },
  REL_DUPLICATE: {
    text: 'Two relationships connect the same tables and columns. Remove one of them.',
  },
  REL_SET_NULL_NOT_NULL: {
    text: 'SET NULL needs nullable FK columns. Remove [nn] from them or choose another action.',
  },
  REL_CONSTRAINT_DUPLICATE: { text: 'Constraint names must be unique. Rename one of them.' },
  REL_CONSTRAINT_LENGTH: { text: 'Shorten the constraint name for the target database.' },
  REL_ACTION_UNSUPPORTED: {
    text: 'The target database does not support this referential action. Use one it supports, or change @target.',
  },
  REL_ROUTE_INVALID: {
    text: 'The route values in the @ext line of this relationship are invalid. Fix or remove them.',
  },
  // ── CLI 검사 (lint.ts, SPEC-AGENT-002 design.md §3.1·§3.2·§5.3). 겹침 힌트는 크기가 추정임을 적는다(plan.md §B R3) ──
  DEFAULT_UNQUOTED: { text: (c) => unquotedHint(c.d.message) },
  DEFAULT_UNSUPPORTED: { text: (c) => unsupportedHint(c.d.message) },
  // SPEC-LAYOUT-001 REQ-LAY-032(M8): 겹침 셋과 상한 요약 끝에 겹침 풀기 안내(FIX_OVERLAPS) 한 문장
  TABLE_OVERLAP: {
    text: `Move one table so the two boxes do not overlap. ${TABLE_SIZE_NOTE} ${FIX_OVERLAPS}`,
  },
  CANVAS_OBJECT_OVER_TABLE: {
    text: `Move or resize the note, shape or text box so it does not cover the table. A back-layer shape may fully contain tables as an area background. ${TABLE_SIZE_NOTE} ${FIX_OVERLAPS}`,
  },
  GROUP_OVER_TABLE: {
    text: `Move the table out of the group box, or add it to the group. The group box is its placed members plus ${GROUP_SIDE} px on the sides and bottom and ${GROUP_TITLE} px on top. ${TABLE_SIZE_NOTE} ${FIX_OVERLAPS}`,
  },
  // SPEC-LAYOUT-001 design.md §7.2: 상한 요약. 20개를 넘는 겹침은 자리 계산 전체가 틀린 경우라 erd layout --all로 안내한다(M5)
  OVERLAP_LIMIT: {
    text: `Run erd layout --all <file> to place every table, then run erd check again. ${FIX_OVERLAPS}`,
  },
};

/** 목록에 없는 코드(core가 나중에 더한 검사 결과 등)의 일반 안내 */
const FALLBACK: HintEntry = {
  text: 'Fix the problem the message describes and run erd check again.',
};

/** 문맥에 맞는 안내와 고친 예 하나를 고른다 */
export function pickHint(c: HintContext): { hint: string; example: string | null } {
  const entry = HINTS[c.d.code] ?? FALLBACK;
  const variant = entry.variants?.find((v) => v.when(c));
  const text = variant === undefined ? entry.text : variant.text;
  const make = variant === undefined ? entry.example : variant.example;
  // 고친 예는 줄이 있는 진단만, 원문과 같으면 쓰지 않는다
  const example = c.line === '' || make === undefined ? null : make(c);
  return {
    hint: typeof text === 'function' ? text(c) : text,
    example: example === null || example === c.line ? null : example,
  };
}

// ── 비슷한 이름 제안의 질의와 후보 (design.md §6.2 표) ─────────────────────────

/** 파일마다 제안을 찾는 진단 수 상한 */
const MAX_SUGGESTED = 100;

// @MX:NOTE: [AUTO] 테이블 후보는 부분 스키마의 물리명(처음 나온 것만, 파일 순서)이다. 같은 물리명 둘째부터의
// 참조 이름(`a#2`)은 core가 공개하지 않는 규칙이라 후보에 넣지 않는다.
function tableNames(schema: Schema | null): string[] {
  return [...new Set((schema?.tables ?? []).map((t) => t.physicalName))];
}

function columnNames(schema: Schema | null, table: string): string[] {
  const found = schema?.tables.find((t) => t.physicalName === table);
  return (found?.columns ?? []).map((c) => c.physicalName);
}

/** 제안을 찾는 진단이면 질의와 후보로 제안을 구한다. 아니면 undefined */
function suggestionFor(
  d: Diagnostic,
  line: string,
  schema: Schema | null,
): string | null | undefined {
  if (d.source !== 'syntax') return undefined;
  const value = (name: string): string => {
    const v = d.details[name];
    return typeof v === 'string' ? v : '';
  };
  switch (d.code) {
    case 'ERD40':
      return suggest(value('table'), tableNames(schema));
    case 'ERD41':
    case 'ERD42':
    case 'ERD43':
      return suggest(value('column'), columnNames(schema, value('table')));
    case 'ERD33': {
      const allowed = d.details['allowed'];
      const keys = Array.isArray(allowed)
        ? allowed.filter((k): k is string => typeof k === 'string')
        : [];
      return suggest(value('key'), keys, { rewrites: ATTRIBUTE_REWRITES });
    }
    case 'ERD73':
      return suggest(value('key'), VIEW_KEYS);
    case 'ERD14':
      return suggest(value('word'), TAIL_WORDS);
    case 'ERD13': {
      const word = firstWord(line.trim());
      return word === '' ? null : suggest(word, TOP_LEVEL_WORDS, { rewrites: TOP_LEVEL_REWRITES });
    }
    default:
      return undefined;
  }
}

// ── 연쇄 원인 (design.md §6.3) ───────────────────────────────────────────────

/** 같은 파일에서 줄 처리가 실패한 table 줄(그 줄에 syntax 진단이 있음): 이름 → 줄 번호(처음 것) */
function failedTables(entries: readonly Entry[], scan: SourceScan): Map<string, number> {
  const syntaxLines = new Set(
    entries.filter((e) => e.diagnostic.source === 'syntax').map((e) => e.diagnostic.line),
  );
  const failed = new Map<string, number>();
  for (const table of scan.tables) {
    if (table.ref !== null && syntaxLines.has(table.line) && !failed.has(table.ref)) {
      failed.set(table.ref, table.line);
    }
  }
  return failed;
}

function cascade(d: Diagnostic, failed: ReadonlyMap<string, number>): Diagnostic['related'] {
  const name = d.details['table'];
  if (d.code !== 'ERD40' || typeof name !== 'string') return null;
  const line = failed.get(name);
  if (line === undefined || line === d.line) return null;
  return { line, reason: `the table line failed, so table "${name}" was not defined` };
}

export interface AnnotateInput {
  readonly scan: SourceScan;
  /** 부분 스키마(어댑터가 던졌으면 null) */
  readonly schema: Schema | null;
  readonly format: Format;
}

/**
 * 한 파일의 진단마다 hint·suggestion·example·related를 채운다(순서·수·나머지 키는 그대로).
 * @MX:ANCHOR: [AUTO] 고치기 안내의 유일한 입구 — 글 출력과 JSON 출력이 같은 값을 쓴다(AC-CLI-014 "같은 진단").
 * @MX:REASON: checkText(read.ts)가 세 형식 모두 이 함수를 거친다. 여기서 순서나 수를 바꾸면 종료 코드·요약 줄·JSON 계약이 어긋난다.
 */
export function annotate(entries: readonly Entry[], input: AnnotateInput): Entry[] {
  const failed = failedTables(entries, input.scan);
  let suggested = 0;
  return entries.map((entry) => {
    const d = entry.diagnostic;
    const line = d.line === null ? '' : (input.scan.lines[d.line - 1] ?? '');
    let suggestion: string | null = null;
    if (suggested < MAX_SUGGESTED) {
      const found = suggestionFor(d, line, input.schema);
      if (found !== undefined) {
        suggested++;
        suggestion = found;
      }
    }
    const kind = d.line === null ? undefined : input.scan.info.get(d.line)?.kind;
    const context: HintContext = {
      d,
      line,
      inBody: kind === 'column' || kind === 'index',
      format: input.format,
      suggestion,
    };
    const { hint, example } = pickHint(context);
    return {
      ...entry,
      diagnostic: { ...d, hint, suggestion, example, related: cascade(d, failed) },
    };
  });
}
