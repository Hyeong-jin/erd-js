// 문장 읽기: 엔티티·속성·관계, 지원하지 않는 문장 건너뛰기, 이슈 목록 (SPEC-MERMAID-001 design.md §3, §4, §7).
// 입력은 신뢰할 수 없는 글이다. 코드를 실행하지 않고, 재귀 없이 줄마다 한 번 훑는다.
import { ErdError } from '@erd-js/core/model';
import type { ErdDropScope, ErdSyntaxIssue, FormatReadResult } from '@erd-js/core/model';
import { buildSchema } from './build.js';
import { readMetadata } from './meta.js';
import type { CommentLine, Metadata } from './meta.js';
import { Cursor, directiveEnd, isSpace, scanHeader, stripTrailingSemicolon } from './scan.js';
import type { HeaderScan } from './scan.js';
import {
  CARDINALITY_WORDS,
  LEFT_SYMBOLS,
  REL_SYMBOLS,
  REL_WORDS,
  RIGHT_SYMBOLS,
} from './symbols.js';
import type { Cardinality, MermaidIssueKind } from './symbols.js';

/** 속성 줄 하나(design.md §3.3) */
export interface AttributeDraft {
  readonly type: string;
  /** 타입 끝 `?`가 있었다(DD9) */
  readonly optional: boolean;
  readonly name: string;
  readonly pk: boolean;
  readonly uk: boolean;
  /** FK 표시. 모델 필드가 아니라 FK 대응의 맞춤 후보 표시다(design.md §6.2) */
  readonly fk: boolean;
  readonly comment?: string;
}

export interface EntityDraft {
  readonly name: string;
  alias?: string;
  readonly attributes: AttributeDraft[];
}

/** 관계 문장 하나. 방향은 아직 정하지 않았다(design.md §4.2는 build.ts) */
export interface RelationshipDraft {
  readonly left: string;
  readonly right: string;
  readonly leftCard: Cardinality;
  readonly rightCard: Cardinality;
  readonly identifying: boolean;
  /** 빈 라벨은 빈 문자열 */
  readonly label: string;
  readonly line: number;
  readonly column: number;
}

export interface MermaidDocument {
  /** 넣은 순서 = 글에 처음 나온 순서(엔티티 문장이든 관계든) */
  readonly entities: Map<string, EntityDraft>;
  readonly relationships: RelationshipDraft[];
  readonly issues: ErdSyntaxIssue[];
  /** `%% erd-js:` 메타데이터(design.md §8). 적용은 build.ts가 모든 문장을 읽은 뒤에 한다 */
  readonly meta: Metadata;
}

interface EntityRef {
  readonly name: string;
  readonly alias: string | undefined;
}

interface AttributeToken {
  readonly text: string;
  readonly col: number;
  readonly quoted: boolean;
}

/** 문장 첫 낱말이 키워드인지 볼 때 쓴다(대소문자 무시, design.md §3.1) */
const KEYWORD = /^([A-Za-z]+)(?=$|[ \t\f\v:{])/;
const SKIPPED = new Set(['direction', 'style', 'classdef', 'class', 'acctitle', 'accdescr']);
/** 따옴표 없는 엔티티 이름(design.md §3.2) */
const ENTITY_NAME = /(?:[^\p{ASCII}]|[\w*.-])+/uy;
/** 속성 이름(이름 앞 `*` 하나는 PK 표시, design.md §3.3) */
const ATTRIBUTE_NAME = /^\*?(?:[^\p{ASCII}]|[\w\-[\]().,])+$/u;
const CLASS_NAME = /[^ \t\f\v:;{}"]*/y;
const ARROW = /^([^ \t\f\v]{1,2}?)(--|\.\.|\.-|-\.)([^ \t\f\v]{1,2})/;

const phrase = (words: string): RegExp =>
  new RegExp(
    words
      .split(' ')
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[ \\t]+') + '(?=[ \\t\\f\\v]|$)',
    'iy',
  );
const CARD_WORDS = CARDINALITY_WORDS.map(([w, c]) => [phrase(w), c] as const);
const REL_WORD_RES = REL_WORDS.map(([w, identifying]) => [phrase(w), identifying] as const);

// @MX:NOTE: [AUTO] read는 erDiagram인 글에는 어떤 글이 와도 던지지 않는다(REQ-MMD-003). erDiagram이 아닐 때만 ErdError(INVALID_SCHEMA)를 던지고,
// 호스트는 이 던짐을 판별로 쓴다(DD17). 이슈 목록은 줄·열 순서다.
/** Mermaid 글을 읽어 스키마와 이슈 목록을 돌려준다 */
export function readMermaid(text: string): FormatReadResult {
  const scan = scanHeader(text);
  if (scan === null) {
    throw new ErdError(
      'INVALID_SCHEMA',
      'Not a Mermaid erDiagram: the first meaningful line does not start with erDiagram',
    );
  }
  const doc = readDocument(scan);
  const built = buildSchema(doc);
  const errors = [...doc.issues, ...built.issues].sort(
    (a, b) => a.line - b.line || a.column - b.column,
  );
  return { schema: built.schema, errors };
}

/** 머리줄 뒤 본문을 줄마다 읽는다 */
export function readDocument(scan: HeaderScan): MermaidDocument {
  const { lines, header } = scan;
  const reader = new Reader();
  const comments: CommentLine[] = [];
  const head = lines[header] as string;
  // 머리줄 뒤 같은 줄의 글은 문장으로 읽는다(design.md §2)
  const after = head.indexOf('erDiagram') + 'erDiagram'.length;
  reader.line(head.slice(after), header + 1, after + 1);
  for (let i = header + 1; i < lines.length; i++) {
    const raw = lines[i] as string;
    if (raw.trim() === '') continue;
    if (reader.skipping) {
      reader.line(raw, i + 1, 1);
      continue;
    }
    const t = raw.trimStart();
    if (t.startsWith('%%{')) {
      // 본문의 지시문도 이슈 없이 건너뛴다. 닫지 않았으면 글 끝까지
      const end = directiveEnd(lines, i);
      i = end < 0 ? lines.length : end;
      continue;
    }
    // %% 줄은 메타데이터 후보로 모은다. erd-js: 메타데이터가 아닌 주석은 이슈 없이 무시된다
    if (t.startsWith('%%')) {
      comments.push({ text: raw, line: i + 1 });
      continue;
    }
    reader.line(raw, i + 1, 1);
  }
  reader.finish();
  const meta = readMetadata(comments, reader.issues);
  return {
    entities: reader.entities,
    relationships: reader.relationships,
    issues: reader.issues,
    meta,
  };
}

class Reader {
  readonly entities = new Map<string, EntityDraft>();
  readonly relationships: RelationshipDraft[] = [];
  readonly issues: ErdSyntaxIssue[] = [];
  /** 여러 줄로 건너뛰는 문장(`accDescr { … }`)의 닫는 `}`를 기다린다 */
  skipping = false;
  private block: { entity: EntityDraft; line: number; column: number } | null = null;
  private subgraphs = 0;

  line(raw: string, line: number, col0: number): void {
    if (this.skipping) {
      // Mermaid는 accDescr 블록을 따옴표와 상관없이 첫 `}`에서 닫는다
      if (raw.includes('}')) this.skipping = false;
      return;
    }
    const c = new Cursor(raw, col0);
    c.skipSpace();
    if (c.eof) return;
    if (this.block !== null) this.attributeLine(c, line);
    else this.statement(c, line);
  }

  finish(): void {
    if (this.block === null) return;
    const { entity, line, column } = this.block;
    this.issue(
      'mermaid.unclosed-block',
      line,
      column,
      'Attribute block is not closed before the end of the text',
      'block',
      entity.name,
    );
  }

  private issue(
    kind: MermaidIssueKind,
    line: number,
    column: number,
    message: string,
    drop: ErdDropScope,
    ...detail: string[]
  ): void {
    this.issues.push({ line, column, message, drop, detail: [kind, ...detail] });
  }

  private syntax(line: number, column: number, message: string): void {
    this.issue('mermaid.syntax', line, column, message, 'line');
  }

  private entity(ref: EntityRef): EntityDraft {
    let e = this.entities.get(ref.name);
    if (e === undefined) {
      e = { name: ref.name, attributes: [] };
      this.entities.set(ref.name, e);
    }
    // 같은 이름의 두 번째 엔티티 문장: 별칭은 처음 것을 지킨다(design.md §3.2)
    if (e.alias === undefined && ref.alias !== undefined) e.alias = ref.alias;
    return e;
  }

  private statement(c: Cursor, line: number): void {
    const start = c.col;
    const keyword = KEYWORD.exec(c.s.slice(c.i));
    if (keyword !== null) {
      const word = keyword[1] as string;
      const k = word.toLowerCase();
      if (SKIPPED.has(k)) {
        // 여러 줄 꼴은 `accDescr {`(키워드 바로 뒤 공백만 두고 `{`) 하나뿐이다. 이 줄에서 닫지 않으면
        // `}`까지 여러 줄을 건너뛰고 drop=block. 그 밖의 `{`(`accTitle:`·`accDescr:` 뒤 등)는 글자일 뿐이라 drop=line.
        // 블록 안 글자는 따옴표를 보지 않는다: Mermaid는 첫 `}`에서 블록을 닫는다
        const rest = c.s.slice(c.i + word.length);
        const open = k === 'accdescr' ? /^[ \t\f\v]*\{/.exec(rest) : null;
        const multi = open !== null && rest.indexOf('}', open[0].length) < 0;
        this.skipping = multi;
        this.issue(
          'mermaid.skipped-statement',
          line,
          start,
          'Skipped an unsupported statement',
          multi ? 'block' : 'line',
          word,
        );
        return;
      }
      if (k === 'subgraph') {
        this.subgraphs++;
        this.issue(
          'mermaid.skipped-subgraph',
          line,
          start,
          'Skipped a subgraph wrapper; the statements inside are read',
          'none',
          'subgraph',
        );
        return;
      }
      if (k === 'end') {
        if (this.subgraphs > 0) this.subgraphs--;
        else this.syntax(line, start, 'Unexpected end outside a subgraph');
        return;
      }
      if (k === 'title' || k === 'erdiagram') {
        this.syntax(line, start, 'Unsupported statement');
        return;
      }
    }

    const left = this.entityRef(c, line);
    if (left === null) return;
    c.skipSpace();
    if (c.ch() === '{') {
      const entity = this.entity(left);
      this.block = { entity, line, column: c.col };
      c.i++;
      c.skipSpace();
      if (!c.eof) this.attributeLine(c, line);
      return;
    }
    // 블록 밖 문장 끝의 따옴표 밖 `;` 하나는 무시한다
    const rest = new Cursor(stripTrailingSemicolon(c.s.slice(c.i)), c.col);
    rest.skipSpace();
    if (rest.eof) {
      this.entity(left);
      return;
    }
    this.relationship(left, rest, line, start);
  }

  private relationship(left: EntityRef, c: Cursor, line: number, start: number): void {
    const at = c.col;
    const from = c.i;
    const leftCard = card(c, LEFT_SYMBOLS);
    if (leftCard !== null) c.skipSpace();
    const identifying = leftCard === null ? null : relType(c);
    if (identifying !== null) c.skipSpace();
    const rightCard = identifying === null ? null : card(c, RIGHT_SYMBOLS);
    if (leftCard === null || identifying === null || rightCard === null) {
      this.badArrow(c.s.slice(from), line, at);
      return;
    }
    c.skipSpace();
    const right = this.entityRef(c, line);
    if (right === null) return;
    c.skipSpace();
    if (c.ch() !== ':') {
      this.syntax(line, c.col, 'Expected a colon and a relationship label');
      return;
    }
    c.i++;
    c.skipSpace();
    if (c.eof) {
      this.syntax(line, c.col, 'Relationship has no label');
      return;
    }
    let label: string;
    if (c.ch() === '"') {
      const q = c.quoted();
      c.skipSpace();
      if (q === null || !c.eof) {
        this.syntax(
          line,
          c.col,
          q === null ? 'Unclosed quote' : 'Unexpected text after the relationship label',
        );
        return;
      }
      label = q;
    } else {
      label = c.s.slice(c.i).trimEnd();
    }
    this.entity(left);
    this.entity(right);
    this.relationships.push({
      left: left.name,
      right: right.name,
      leftCard,
      rightCard,
      identifying,
      label,
      line,
      column: start,
    });
  }

  /** 관계 기호를 읽지 못함: 표 밖의 끝 기호(`u` 등)면 unsupported-cardinality, 아니면 syntax */
  private badArrow(text: string, line: number, column: number): void {
    const m = ARROW.exec(text);
    let symbol: string | undefined;
    if (m !== null) {
      const left = m[1] as string;
      const right = (m[3] as string).slice(0, 2);
      if (!Object.hasOwn(LEFT_SYMBOLS, left)) symbol = left;
      else if (!Object.hasOwn(RIGHT_SYMBOLS, right)) symbol = right;
    }
    if (symbol !== undefined) {
      this.issue(
        'mermaid.unsupported-cardinality',
        line,
        column,
        'Unsupported cardinality symbol; the relationship is dropped',
        'element',
        symbol,
      );
    } else {
      this.syntax(line, column, 'Expected a relationship cardinality symbol or word');
    }
  }

  /** 엔티티 이름(따옴표 있음·없음), 별칭, `:::클래스`를 읽는다. 실패하면 이슈를 내고 null */
  private entityRef(c: Cursor, line: number): EntityRef | null {
    const col = c.col;
    let name: string;
    if (c.ch() === '"') {
      const q = c.quoted();
      if (q === null || q === '') {
        this.syntax(line, col, q === null ? 'Unclosed quote' : 'Empty entity name');
        return null;
      }
      name = q;
    } else {
      const m = c.match(ENTITY_NAME);
      if (m === null) {
        this.syntax(line, col, 'Expected an entity name');
        return null;
      }
      name = m[0];
    }
    let alias: string | undefined;
    const save = c.i;
    c.skipSpace();
    if (c.ch() === '[') {
      c.i++;
      const end = c.ch() === '"' ? c.s.indexOf('"', c.i + 1) + 1 : c.s.indexOf(']', c.i);
      if (end <= 0 || c.s[end] !== ']') {
        this.syntax(line, c.col, 'Expected a closing bracket after the entity alias');
        return null;
      }
      alias = c.ch() === '"' ? c.s.slice(c.i + 1, end - 1) : c.s.slice(c.i, end);
      c.i = end + 1;
    } else {
      c.i = save;
    }
    if (c.startsWith(':::')) {
      c.i += 3;
      const cls = c.match(CLASS_NAME);
      this.issue(
        'mermaid.class-suffix',
        line,
        col,
        'Skipped a class suffix on an entity',
        'key',
        cls?.[0] ?? '',
      );
    }
    return { name, alias: alias === '' ? undefined : alias };
  }

  /** 속성 블록 안의 줄 하나. 따옴표 밖의 `}`는 블록을 닫고, `;`·`{`는 오류다(design.md §3.1) */
  private attributeLine(c: Cursor, line: number): void {
    const entity = (this.block as { entity: EntityDraft }).entity;
    const tokens: AttributeToken[] = [];
    let bad: { col: number; message: string } | null = null;
    let closed = false;
    for (;;) {
      c.skipSpace();
      if (c.eof) break;
      const col = c.col;
      const ch = c.ch();
      if (ch === '}') {
        closed = true;
        c.i++;
        c.skipSpace();
        if (!c.eof) bad ??= { col: c.col, message: 'Unexpected text after the closing brace' };
        break;
      }
      if (ch === ';' || ch === '{') {
        bad ??= {
          col,
          message: 'Unexpected character in an attribute line; write one attribute per line',
        };
        c.i++;
        continue;
      }
      if (ch === '"') {
        const q = c.quoted();
        if (q === null) {
          bad ??= { col, message: 'Unclosed quote' };
          break;
        }
        tokens.push({ text: q, col, quoted: true });
        continue;
      }
      const from = c.i;
      while (!c.eof && !isSpace(c.ch()) && !STOP.has(c.ch() as string)) c.i++;
      tokens.push({ text: c.s.slice(from, c.i), col, quoted: false });
    }
    if (closed) this.block = null;
    if (bad !== null) this.syntax(line, bad.col, bad.message);
    else if (tokens.length > 0) this.attribute(entity, tokens, line);
  }

  private attribute(entity: EntityDraft, tokens: readonly AttributeToken[], line: number): void {
    const [type, name, ...rest] = tokens as [AttributeToken, ...AttributeToken[]];
    const optional = type.text.endsWith('?');
    const dataType = optional ? type.text.slice(0, -1) : type.text;
    if (type.quoted || dataType === '') {
      this.syntax(line, type.col, 'Expected an attribute type');
      return;
    }
    if (name === undefined || name.quoted || !ATTRIBUTE_NAME.test(name.text)) {
      this.syntax(line, name?.col ?? type.col, 'Expected an attribute name');
      return;
    }
    let pk = name.text.startsWith('*');
    const physical = pk ? name.text.slice(1) : name.text;
    let uk = false;
    let fk = false;
    let comment: string | undefined;
    for (const t of rest) {
      if (comment !== undefined) {
        this.syntax(line, t.col, 'Unexpected text after the attribute comment');
        return;
      }
      if (t.quoted) {
        comment = t.text;
        continue;
      }
      let offset = 0;
      for (const piece of t.text.split(',')) {
        const key = piece.toLowerCase();
        if (key === 'pk') pk = true;
        else if (key === 'uk') uk = true;
        else if (key === 'fk') fk = true;
        else if (piece !== '') {
          this.syntax(
            line,
            t.col + offset,
            'Expected PK, FK, UK or a comment; write one attribute per line',
          );
          return;
        }
        offset += piece.length + 1;
      }
    }
    if (entity.attributes.some((a) => a.name === physical)) {
      this.issue(
        'mermaid.duplicate-attribute',
        line,
        name.col,
        'Dropped a duplicate attribute of the same entity',
        'element',
        entity.name,
        physical,
      );
      return;
    }
    entity.attributes.push({
      type: dataType,
      optional,
      name: physical,
      pk,
      uk,
      fk,
      ...(comment === undefined || comment === '' ? {} : { comment }),
    });
  }
}

/** 속성 줄에서 낱말을 끊는 글자(공백 말고) */
const STOP = new Set(['"', '}', ';', '{']);

/** 끝 카디널리티 하나(기호 2자 또는 낱말 꼴, 길게 맞는 쪽부터) */
function card(c: Cursor, symbols: Readonly<Record<string, Cardinality>>): Cardinality | null {
  const two = c.s.slice(c.i, c.i + 2);
  if (Object.hasOwn(symbols, two)) {
    c.i += 2;
    return symbols[two] as Cardinality;
  }
  for (const [re, value] of CARD_WORDS) if (c.match(re) !== null) return value;
  return null;
}

/** relType 하나(기호 2자 또는 낱말 꼴). 식별 관계 여부를 돌려준다 */
function relType(c: Cursor): boolean | null {
  const two = c.s.slice(c.i, c.i + 2);
  if (Object.hasOwn(REL_SYMBOLS, two)) {
    c.i += 2;
    return REL_SYMBOLS[two] as boolean;
  }
  for (const [re, value] of REL_WORD_RES) if (c.match(re) !== null) return value;
  return null;
}
