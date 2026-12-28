// 원문 훑기와 검사 결과 줄 찾기(SPEC-CLI-001 design.md §5, 사용자 결정 D8).
// @MX:NOTE: [AUTO] 줄 찾기는 최선을 다할 뿐이다(spec.md §6 가정 3). 검사 결과(LoadFinding)에는 줄이 없어서
// 요소 종류와 ID로 원문을 다시 훑어 줄을 고른다. 같은 이름이 여럿이면 DUPLICATE_* 코드는 둘째, 그 밖은 첫째를 고르고,
// 못 찾으면 null을 돌려 출력이 `at: <kind> "<id>" (line not found)`로 알린다.
// 훑기는 파서와 별개인 가벼운 읽기다. 오류를 내지 않고 모르는 줄은 건너뛴다. 파일 내용으로 정규식을 만들지 않는다.
// 표 본문이 닫히는 줄은 파서와 같은 최상위 줄 판정(core .erd 줄 문법)으로 본다
import { isTopLevelStart } from '@erd-js/core/layout';
import type { LoadFinding, Schema, Table } from '@erd-js/core/model';

/**
 * 자리 줄 표시(SPEC-AGENT-002 design.md §5.3): 겹침 진단은 테이블 줄이 아니라 `@pos <테이블>`, `@apos <영역> <테이블>`,
 * `@box <물건>` 줄에 단다. CLI 검사(lint.ts)만 채운다
 */
export type LineAnchor =
  | { readonly kind: 'pos'; readonly table: string }
  | { readonly kind: 'apos'; readonly area: string; readonly table: string }
  | { readonly kind: 'box'; readonly object: string };

/** 줄을 찾을 검사 결과: core 검사 결과 또는 CLI 검사(lint.ts) 결과. 코드는 글자로만 본다 */
export type FindingRef = Omit<LoadFinding, 'code'> & {
  readonly code: string;
  readonly anchor?: LineAnchor;
};

/** 훑기가 본 줄의 종류. 진단의 `element.kind`와 `dropped:` 문장에 그대로 쓴다 */
export type LineKind =
  'header' | 'table' | 'column' | 'index' | 'relationship' | 'group' | 'area' | 'tail' | 'other';

export interface ScannedLine {
  readonly kind: LineKind;
  /** 테이블 참조 이름, 컬럼·인덱스 이름, 관계의 부모 이름, 그룹·영역 ID, `@` 줄의 낱말. 읽지 못하면 null */
  readonly name: string | null;
  /** 관계 줄의 자식 이름 */
  readonly child?: string | null;
  /** 컬럼·인덱스 줄이 든 테이블 줄의 번호 */
  readonly table?: number;
}

export interface TableBlock {
  /** `table` 줄 번호 */
  readonly line: number;
  /** 참조 이름(`table` 다음 이름) */
  readonly ref: string | null;
  /** 물리명: `[name: "…"]`가 있으면 그 값, 없으면 참조 이름 */
  readonly physical: string | null;
  /** 빈 줄·`//` 주석 줄을 뺀 본문 줄 번호 */
  readonly body: number[];
}

export interface SourceScan {
  /** 원문 줄(끝의 `\r`을 뗀 것). 줄 번호 n은 `lines[n - 1]` */
  readonly lines: readonly string[];
  readonly info: ReadonlyMap<number, ScannedLine>;
  readonly tables: readonly TableBlock[];
}

const IDENT_CHAR = /[A-Za-z0-9_]/;

/** `pos`부터 공백·탭을 건너뛴 위치 */
function skipSpaces(text: string, pos: number): number {
  let at = pos;
  while (text[at] === ' ' || text[at] === '\t') at++;
  return at;
}

/**
 * 이름 하나(식별자 또는 백틱 이름)를 읽는다. `loose`이면 그 밖의 글자도 공백·괄호 앞까지 이름으로 읽는다
 * (백틱 없이 쓴 비ASCII 이름 `table 회원 {`처럼 파서가 거부한 줄의 이름을 보이려고).
 */
export function readName(
  text: string,
  pos: number,
  loose = false,
): { name: string; end: number } | null {
  const start = skipSpaces(text, pos);
  if (text[start] === '`') return readBacktick(text, start);
  let end = start;
  while (end < text.length && IDENT_CHAR.test(text[end] as string)) end++;
  if (end === start && loose) {
    while (end < text.length && !' \t{}[]()"'.includes(text[end] as string)) end++;
  }
  return end === start ? null : { name: text.slice(start, end), end };
}

// 백틱 이름의 이스케이프를 푼다(파서 text.ts readQuoted와 같은 낱말). 닫히지 않았거나 틀린 이스케이프는 읽은 데까지 쓴다.
function readBacktick(text: string, start: number): { name: string; end: number } {
  let out = '';
  let at = start + 1;
  while (at < text.length) {
    const ch = text[at] as string;
    if (ch === '`') return { name: out, end: at + 1 };
    if (ch !== '\\') {
      out += ch;
      at++;
      continue;
    }
    const next = text[at + 1] ?? '';
    const simple: Record<string, string> = {
      n: '\n',
      r: '\r',
      t: '\t',
      '\\': '\\',
      '"': '"',
      '`': '`',
    };
    if (next === 'u') {
      const code = Number.parseInt(text.slice(at + 2, at + 6), 16);
      if (Number.isNaN(code)) break;
      out += String.fromCharCode(code);
      at += 6;
      continue;
    }
    const value = simple[next];
    if (value === undefined) break;
    out += value;
    at += 2;
  }
  return { name: out, end: at };
}

/** 큰따옴표 문자열을 건너뛴 위치(닫히지 않으면 줄 끝) */
function skipQuoted(text: string, start: number): number {
  let at = start + 1;
  while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
  return Math.min(at + 1, text.length);
}

/** `[ … ]` 속성 목록에서 `name: "…"` 값을 찾는다. 없으면 null */
function nameAttribute(text: string, open: number): string | null {
  let at = open + 1;
  let entryStart = at;
  const entries: string[] = [];
  while (at < text.length && text[at] !== ']') {
    if (text[at] === '"') {
      at = skipQuoted(text, at);
      continue;
    }
    if (text[at] === ',') {
      entries.push(text.slice(entryStart, at));
      entryStart = at + 1;
    }
    at++;
  }
  entries.push(text.slice(entryStart, at));
  for (const entry of entries) {
    const colon = entry.indexOf(':');
    if (colon < 0 || entry.slice(0, colon).trim() !== 'name') continue;
    const value = entry.slice(colon + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try {
        return JSON.parse(value) as string;
      } catch {
        return value.slice(1, -1);
      }
    }
  }
  return null;
}

function scanTableLine(line: string, lineNo: number): TableBlock {
  const keyword = line.indexOf('table');
  const read = readName(line, keyword + 'table'.length, true);
  let physical = read?.name ?? null;
  if (read !== null) {
    let at = skipSpaces(line, read.end);
    if (line[at] === '"') at = skipSpaces(line, skipQuoted(line, at));
    if (line[at] === '[') physical = nameAttribute(line, at) ?? physical;
  }
  return { line: lineNo, ref: read?.name ?? null, physical, body: [] };
}

function scanRelLine(line: string): ScannedLine {
  const keyword = line.indexOf('rel');
  const parent = readName(line, keyword + 'rel'.length);
  if (parent === null) return { kind: 'relationship', name: null, child: null };
  let at = skipSpaces(line, parent.end);
  if (line[at] === '(') {
    const close = line.indexOf(')', at);
    at = close < 0 ? line.length : close + 1;
  }
  // 관계 기호는 공백 뒤 여섯 글자다(파서 readRelLine의 take(6)과 같다)
  at = skipSpaces(line, at) + 6;
  return { kind: 'relationship', name: parent.name, child: readName(line, at)?.name ?? null };
}

function scanBodyLine(line: string, table: number): ScannedLine {
  const start = skipSpaces(line, 0);
  const word = readName(line, start);
  const after = word === null ? '' : (line[word.end] ?? '');
  if (line[start] !== '`' && word?.name === 'index' && (after === ' ' || after === '\t')) {
    return { kind: 'index', name: readName(line, word.end)?.name ?? null, table };
  }
  return { kind: 'column', name: readName(line, start, true)?.name ?? null, table };
}

/** 원문을 한 번 훑어 줄마다의 종류·이름과 테이블 블록을 만든다(파서 readLines와 같은 블록 규칙, design.md §5) */
export function scanSource(text: string): SourceScan {
  const lines = text.split('\n').map((raw) => (raw.endsWith('\r') ? raw.slice(0, -1) : raw));
  const info = new Map<number, ScannedLine>();
  const tables: TableBlock[] = [];
  let headerSeen = false;
  let block: TableBlock | null = null;

  for (const [index, line] of lines.entries()) {
    const lineNo = index + 1;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('//')) continue;
    if (block !== null) {
      if (trimmed === '}') {
        block = null;
        continue;
      }
      const indented = line.startsWith(' ') || line.startsWith('\t');
      if (indented || !isTopLevelStart(trimmed)) {
        info.set(lineNo, scanBodyLine(line, block.line));
        block.body.push(lineNo);
        continue;
      }
      block = null;
    }
    if (!headerSeen) {
      headerSeen = true;
      if (/^erd(?:[ \t]|$)/.test(trimmed)) {
        info.set(lineNo, { kind: 'header', name: null });
        continue;
      }
    }
    if (trimmed === '---') continue;
    if (trimmed.startsWith('@')) {
      info.set(lineNo, { kind: 'tail', name: readName(trimmed, 1)?.name ?? null });
      continue;
    }
    const keyword = /^[a-z]+/.exec(trimmed)?.[0];
    if (keyword === 'table') {
      const table = scanTableLine(line, lineNo);
      tables.push(table);
      info.set(lineNo, { kind: 'table', name: table.ref });
      if (trimmed.endsWith('{')) block = table;
    } else if (keyword === 'rel') info.set(lineNo, scanRelLine(line));
    else if (keyword === 'group' || keyword === 'area') {
      const at = line.indexOf(keyword) + keyword.length;
      info.set(lineNo, { kind: keyword, name: readName(line, at)?.name ?? null });
    } else info.set(lineNo, { kind: 'other', name: null });
  }
  return { lines, info, tables };
}

/**
 * `@apos <영역> <테이블> x y` 줄 오류의 칸(1부터, SPEC-AREA-001 design.md §2.2·AC-AREA-023). core는 끝 구역 줄 오류를 1칸으로 낸다.
 * 영역 이름(63), 테이블 이름(40·64), 줄 전체(65 = 1칸). `@apos` 줄이 아니거나 다른 코드면 null(core 칸을 그대로 쓴다)
 */
export function aposColumn(line: string | null, code: number | undefined): number | null {
  if (line === null || (code !== 63 && code !== 40 && code !== 64 && code !== 65)) return null;
  const keyword = skipSpaces(line, 0);
  if (!line.startsWith('@apos', keyword)) return null;
  const nameAt = keyword + '@apos'.length;
  if (line[nameAt] !== ' ' && line[nameAt] !== '\t') return null;
  if (code === 65) return 1;
  const area = readName(line, nameAt);
  if (area === null) return null;
  if (code === 63) return skipSpaces(line, nameAt) + 1;
  return readName(line, area.end) === null ? null : skipSpaces(line, area.end) + 1;
}

const isDuplicateCode = (code: string): boolean => code.startsWith('DUPLICATE_');

/** 후보 줄에서 고른다: DUPLICATE_* 코드는 둘째(셋 이상이어도 둘째), 그 밖은 첫째 */
function pick(candidates: readonly number[], code: string): number | null {
  return candidates[isDuplicateCode(code) ? 1 : 0] ?? null;
}

/** 색인 키: 낱말 여럿을 하나로(이름에 어떤 글자가 들어도 겹치지 않게 JSON으로 묶는다) */
const key = (...parts: readonly (string | null)[]): string => JSON.stringify(parts);

const EMPTY_LINES: readonly number[] = [];
const EMPTY_REFS: ReadonlySet<string | null> = new Set();

/** 키 → 줄 번호 목록에 줄 하나를 더한다(줄 차례로 부르므로 목록은 늘 오름차순) */
function addLine(map: Map<string, number[]>, at: string, line: number): void {
  const list = map.get(at);
  if (list === undefined) map.set(at, [line]);
  else list.push(line);
}

/**
 * `.erd` 원문 색인(SPEC-LAYOUT-001 design.md §6.2). inspectText가 파일마다 한 번 만든다.
 * @MX:NOTE: [AUTO] 색인은 훑기(scan)를 줄 차례로 한 번 읽어 만든다. 키마다 줄 목록이 오름차순이라 예전 전체 훑기와 같은
 * 후보를 같은 차례로 pick에 넘긴다(AC-LAY-001 골든 표). 진단마다 O(줄 수) 훑기가 O(1)~O(후보 수)가 된다
 */
export interface ErdIndex {
  readonly tableById: ReadonlyMap<string, Table>;
  /** 물리명 → `table` 줄 번호(파일 차례) */
  readonly tableLines: ReadonlyMap<string | null, readonly number[]>;
  /** 물리명 → 그 물리명 블록들의 참조 이름 */
  readonly refs: ReadonlyMap<string | null, ReadonlySet<string | null>>;
  /** `table` 줄 번호 → (줄 종류, 이름) 키 → 본문 줄 번호 */
  readonly body: ReadonlyMap<number, ReadonlyMap<string, readonly number[]>>;
  /** `pos`·`apos`·`box` 자리 줄 키 → 첫 줄 번호 */
  readonly anchors: ReadonlyMap<string, number>;
  /** (부모 이름, 자식 이름) 키 → 관계 줄 번호 */
  readonly rels: ReadonlyMap<string, readonly number[]>;
  /** 영역 ID → 첫 `area` 줄 번호 */
  readonly areas: ReadonlyMap<string, number>;
}

export function indexErd(scan: SourceScan, schema: Schema): ErdIndex {
  const tableById = new Map<string, Table>();
  for (const table of schema.tables) if (!tableById.has(table.id)) tableById.set(table.id, table);
  const tableLines = new Map<string | null, number[]>();
  const refs = new Map<string | null, Set<string | null>>();
  const body = new Map<number, Map<string, number[]>>();
  for (const block of scan.tables) {
    const lines = tableLines.get(block.physical);
    if (lines === undefined) tableLines.set(block.physical, [block.line]);
    else lines.push(block.line);
    const names = refs.get(block.physical);
    if (names === undefined) refs.set(block.physical, new Set([block.ref]));
    else names.add(block.ref);
    if (body.has(block.line)) continue;
    const own = new Map<string, number[]>();
    for (const n of block.body) {
      const line = scan.info.get(n);
      if (line !== undefined && line.name !== null) addLine(own, key(line.kind, line.name), n);
    }
    body.set(block.line, own);
  }
  const anchors = new Map<string, number>();
  const rels = new Map<string, number[]>();
  const areas = new Map<string, number>();
  const first = (at: string, line: number): void => {
    if (!anchors.has(at)) anchors.set(at, line);
  };
  // scan.info는 줄 차례로 채워졌다(scanSource)
  for (const [lineNo, info] of scan.info) {
    if (info.kind === 'relationship') addLine(rels, key(info.name, info.child ?? null), lineNo);
    else if (info.kind === 'area' && info.name !== null && !areas.has(info.name)) {
      areas.set(info.name, lineNo);
    } else if (info.kind === 'tail' && info.name !== null) {
      if (info.name !== 'pos' && info.name !== 'apos' && info.name !== 'box') continue;
      const text = (scan.lines[lineNo - 1] as string).trim();
      const word = readName(text, 1 + info.name.length);
      if (word === null) continue;
      if (info.name !== 'apos') first(key(info.name, word.name), lineNo);
      else {
        const second = readName(text, word.end);
        if (second !== null) first(key('apos', word.name, second.name), lineNo);
      }
    }
  }
  return { tableById, tableLines, refs, body, anchors, rels, areas };
}

function tableLines(index: ErdIndex, table: Table | undefined): readonly number[] {
  if (table === undefined) return EMPTY_LINES;
  return index.tableLines.get(table.physicalName) ?? EMPTY_LINES;
}

function bodyLines(index: ErdIndex, tableLine: number | undefined, kind: LineKind, name: string) {
  if (tableLine === undefined) return EMPTY_LINES;
  return index.body.get(tableLine)?.get(key(kind, name)) ?? EMPTY_LINES;
}

/** 테이블(ID) 물리명의 참조 이름들. 테이블이 없으면 빈 집합 */
function refsOf(index: ErdIndex, id: string | undefined): ReadonlySet<string | null> {
  const table = id === undefined ? undefined : index.tableById.get(id);
  return table === undefined ? EMPTY_REFS : (index.refs.get(table.physicalName) ?? EMPTY_REFS);
}

/** 자리 줄(`@pos`·`@apos`·`@box`)의 첫 줄 번호. 참조 이름마다 첫 줄을 찾아 가장 앞 줄을 고른다. 못 찾으면 null */
function anchorLine(anchor: LineAnchor, index: ErdIndex): number | null {
  if (anchor.kind === 'box') return index.anchors.get(key('box', anchor.object)) ?? null;
  let best: number | null = null;
  for (const ref of refsOf(index, anchor.table)) {
    if (ref === null) continue;
    const at =
      anchor.kind === 'pos'
        ? index.anchors.get(key('pos', ref))
        : index.anchors.get(key('apos', anchor.area, ref));
    if (at !== undefined && (best === null || at < best)) best = at;
  }
  return best;
}

/** `.erd` 원문에서 검사 결과의 줄을 찾는다(design.md §5 표). 못 찾으면 null. 색인이 없으면 이번만 만든다 */
export function locateErdFinding(
  finding: FindingRef,
  schema: Schema,
  scan: SourceScan,
  index: ErdIndex = indexErd(scan, schema),
): number | null {
  const tableById = (id: string | undefined): Table | undefined =>
    id === undefined ? undefined : index.tableById.get(id);
  // 자리 줄 표시가 있으면 그 줄, 못 찾으면 아래 요소 규칙(테이블 줄)으로 물러난다
  if (finding.anchor !== undefined) {
    const line = anchorLine(finding.anchor, index);
    if (line !== null) return line;
  }
  switch (finding.elementKind) {
    case 'table':
      return pick(tableLines(index, tableById(finding.elementId)), finding.code);
    case 'column': {
      const table = tableById(finding.tableId);
      const column = table?.columns.find((c) => c.id === finding.elementId);
      if (column === undefined) return null;
      const home = tableLines(index, table)[0];
      return pick(bodyLines(index, home, 'column', column.physicalName), finding.code);
    }
    case 'index': {
      const table = tableById(finding.tableId);
      const found = table?.indexes?.find((i) => i.id === finding.elementId);
      if (found === undefined) return null;
      return bodyLines(index, tableLines(index, table)[0], 'index', found.name)[0] ?? null;
    }
    case 'relationship': {
      const rel = schema.relationships.find((r) => r.id === finding.elementId);
      if (rel === undefined) return null;
      const candidates: number[] = [];
      for (const parent of refsOf(index, rel.parentTableId)) {
        for (const child of refsOf(index, rel.childTableId)) {
          candidates.push(...(index.rels.get(key(parent, child)) ?? EMPTY_LINES));
        }
      }
      candidates.sort((a, b) => a - b);
      // 같은 끝점 관계가 여럿이면 스키마 관계 순서에서 몇 번째인지로 고른다
      const nth = schema.relationships
        .filter((r) => r.parentTableId === rel.parentTableId && r.childTableId === rel.childTableId)
        .indexOf(rel);
      return candidates[nth] ?? null;
    }
    case 'subjectArea':
      return finding.elementId === undefined ? null : (index.areas.get(finding.elementId) ?? null);
    default:
      return null;
  }
}

/**
 * `.erd.json`·`.erd.yaml` 원문 색인: 비교에 쓰는 줄 글(JSON은 앞뒤 공백을 지운 줄, YAML은 거기서 `- `도 지운 줄) →
 * 줄 번호(오름차순). inspectText가 파일마다 한 번 만든다(SPEC-LAYOUT-001 design.md §6.2)
 */
export function indexObjectLines(
  lines: readonly string[],
  format: 'json' | 'yaml',
): ReadonlyMap<string, readonly number[]> {
  const out = new Map<string, number[]>();
  for (const [index, raw] of lines.entries()) {
    let text = raw.trim();
    if (format === 'yaml' && text.startsWith('- ')) text = text.slice(2).trim();
    addLine(out, text, index + 1);
  }
  return out;
}

/**
 * `.erd.json`·`.erd.yaml` 원문에서 `id` 키와 값의 쌍이 있는 줄을 후보로 모아 고른다(design.md §5).
 * JSON: 앞뒤 공백을 지운 줄이 `"id": "<id>"`(끝 쉼표·콜론 뒤 공백 0~1개 허용). YAML: 앞 공백과 `- `를 지운 줄이
 * `id: <id>`, `id: "<id>"`, `id: '<id>'` 가운데 하나. 색인이 없으면 이번만 만든다
 */
export function locateObjectFinding(
  finding: FindingRef,
  lines: readonly string[],
  format: 'json' | 'yaml',
  index: ReadonlyMap<string, readonly number[]> = indexObjectLines(lines, format),
): number | null {
  // 물건 자리 표시(CANVAS_OBJECT_OVER_TABLE)는 그 물건의 id 줄, 그 밖은 요소 id 줄
  const id = finding.anchor?.kind === 'box' ? finding.anchor.object : finding.elementId;
  const inner = JSON.stringify(id).slice(1, -1);
  const wanted =
    format === 'json'
      ? [`"id": "${inner}"`, `"id":"${inner}"`, `"id": "${inner}",`, `"id":"${inner}",`]
      : [`id: ${id}`, `id: "${inner}"`, `id: '${id}'`];
  // 줄 하나는 한 글이라 많아야 한 후보 글에 맞는다. 모은 뒤 줄 차례로 정렬하면 예전 전체 훑기와 같다
  const candidates = [...new Set(wanted)].flatMap((text) => index.get(text) ?? EMPTY_LINES);
  candidates.sort((a, b) => a - b);
  return pick(candidates, finding.code);
}
