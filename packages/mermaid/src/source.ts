// erDiagram 글을 문장으로 나눈다. 문장과 그 조각마다 원문의 자리(0부터 센 글자 자리)를 남겨, 쓰기(write.ts)가 바뀐 조각만 고칠 수 있게 한다.
// 문법은 Mermaid의 erDiagram.jison(12.4)과 packages/diagram-er(13.0)를 따른다. Mermaid가 오류로 보는 글도 읽을 수 있는 문장은 읽는다.
// 입력은 신뢰할 수 없는 글이다: 재귀 없이 앞에서 뒤로 훑고, 코드를 실행하지 않는다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { CARDINALITY_WORDS, SYMBOLS, type Cardinality, type MermaidIssueKind } from './symbols.js';

/** 원문 조각 [start, end) */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** 이름이 적힌 자리(따옴표 포함) */
export interface NameRef extends Span {
  readonly name: string;
}

export interface Attribute extends Span {
  /** 타입 글자(끝의 `?`는 뺀다) */
  readonly type: string;
  readonly optional: boolean;
  /** 이름(앞의 `*`와 백틱은 뺀다) */
  readonly name: string;
  readonly star: boolean;
  /** `PK`·`FK`·`UK`(대문자로) */
  readonly keys: readonly string[];
  readonly comment: string;
  /** `?`까지 */
  readonly typeAt: Span;
  /** `*`와 백틱까지 */
  readonly nameAt: Span;
  readonly keysAt: Span | null;
  /** 따옴표까지 */
  readonly commentAt: Span | null;
}

interface StatementBase extends Span {
  /** 이 문장을 바로 감싼 subgraph */
  readonly parent: Subgraph | null;
}

/** `A`, `A["별칭"]`, `A:::클래스`, `A { … }` */
export interface EntityStatement extends StatementBase {
  readonly kind: 'entity';
  readonly ref: NameRef;
  readonly alias: (Span & { readonly text: string }) | null;
  readonly classes: readonly string[];
  /** 별칭·클래스까지의 끝(블록을 새로 붙일 자리) */
  readonly headEnd: number;
  /** 중괄호까지 */
  readonly block: Span | null;
  readonly attributes: readonly Attribute[];
}

/** `A ||--o{ B : 라벨` */
export interface RelationshipStatement extends StatementBase {
  readonly kind: 'relationship';
  readonly left: NameRef;
  readonly right: NameRef;
  readonly leftClasses: readonly string[];
  readonly rightClasses: readonly string[];
  readonly leftCard: Cardinality;
  readonly rightCard: Cardinality;
  readonly identifying: boolean;
  /** 카디널리티와 선(예: `||--o{`) */
  readonly symbolAt: Span;
  readonly label: string;
  readonly labelAt: Span;
}

/** `style A,B fill:#f9f` · `classDef x fill:#f9f` · `class A,B x` */
export interface StyleStatement extends StatementBase {
  readonly kind: 'style' | 'classDef' | 'class';
  /** `style`·`class`는 요소 이름, `classDef`는 클래스 이름 */
  readonly ids: readonly NameRef[];
  /** `class`만: 붙일 클래스 이름 */
  readonly classes: readonly string[];
  /** 쉼표로 나눈 선언(`fill:#f9f`)과 자리. `class`는 비어 있다 */
  readonly styles: readonly (Span & { readonly text: string })[];
}

export interface Subgraph extends StatementBase {
  readonly kind: 'subgraph';
  readonly ref: NameRef;
  readonly title: string;
  /** `[제목]`의 괄호 안. 제목을 따로 적지 않았으면 null */
  readonly titleAt: Span | null;
  /** 머리(`subgraph …`)와 꼬리(`end`)의 자리. 닫지 않았으면 꼬리가 null */
  readonly headAt: Span;
  endAt: Span | null;
  end: number;
}

/** 모델에 담지 않고 원문 그대로 두는 문장(direction, accTitle, accDescr) */
export interface OtherStatement extends StatementBase {
  readonly kind: 'other';
}

export type Statement =
  EntityStatement | RelationshipStatement | StyleStatement | Subgraph | OtherStatement;

export interface SourceIssue {
  readonly kind: MermaidIssueKind;
  readonly at: number;
  readonly message: string;
  readonly detail: readonly string[];
}

export interface Source {
  readonly text: string;
  /** 나온 순서. subgraph는 머리 자리에 들고, 안의 문장이 뒤따른다 */
  readonly statements: readonly Statement[];
  readonly issues: readonly SourceIssue[];
}

const SPACE = /[ \t\r\f\v]*/y;
const QUOTED_NAME = /"([^"%\r\n\v\b\\]+)"/y;
const NAME = /(?:[^\x00-\x7F]|[\w\-*.])+/y; // eslint-disable-line no-control-regex -- Mermaid의 이름 글자 그대로
const REL_TYPE = /--|\.\.|\.-|-\.|to\b|optionally[ \t]+to\b/iy;
const LABEL = /"([^"]*)"|((?:[^\x00-\x7F]|[\w\-*.])+)/y; // eslint-disable-line no-control-regex -- 위와 같다
const KEYWORD = /(erDiagram|style|classDef|class|subgraph|end)(?![\w\-*.])/iy;
const ACCESSIBLE = /accTitle\s*:[^\n]*|accDescr\s*:[^\n]*|accDescr\s*\{[^}]*(\})?/iy;
const DIRECTION = /direction[ \t]+(?:TB|BT|RL|LR)[^\n]*/iy;
const ATTRIBUTE_SPACE = /\s*/y;
/** 블록 안 낱말: `~`로 감싼 제네릭, 보통 낱말, 백틱 */
const ATTRIBUTE_WORD =
  /[^\s~]*~[^\n]*~[^\s]*|[*A-Za-z_\u00C0-\uFFFF][A-Za-z0-9\-_[\]().,\u00C0-\uFFFF*]*|`([^`]+)`/y;
const KEY = /(?:PK|FK|UK)\b/iy;
const COMMENT = /"([^"]*)"/y;
const CARD_WORDS = CARDINALITY_WORDS.map(
  ([words, value]) =>
    [
      new RegExp(
        words.replace(/[()+]/g, '\\$&').replace(/ /g, '[ \\t]+') + (/\w$/.test(words) ? '\\b' : ''),
        'iy',
      ),
      value,
    ] as const,
);

// @MX:NOTE: [AUTO] erDiagram 판별 규칙의 유일한 구현이다. 호스트는 따로 판별하지 않고 read의 INVALID_SCHEMA 던짐으로 판별한다.
// 낱말 경계를 요구하고(`erDiagramX`는 아님) 대소문자를 가린다(`ERDIAGRAM`은 아님).
/** 본문이 시작하는 자리(`erDiagram` 바로 뒤). erDiagram이 아니면 -1. `view`는 주석을 지운 글이다 */
function bodyStart(view: string): number {
  const m = /^\ufeff?\s*erDiagram(?=\s|$)/.exec(view);
  return m === null ? -1 : m[0].length;
}

/**
 * 어휘 분석에 쓰는 글: front matter, `%%{…}%%` 지시문, `%%` 주석 줄을 같은 길이의 빈칸으로 바꾼다(자리가 원문과 같다).
 * 홀로 있는 CR은 줄바꿈으로 본다
 */
function blankTrivia(text: string): { view: string; unclosed: number } {
  let unclosed = -1;
  const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
  const view = text
    .replace(/\r(?!\n)/g, '\n')
    .replace(/^\ufeff?[ \t]*---[ \t]*\r?\n[^]*?\n[ \t]*---[ \t]*(?=\r?\n|$)/, blank)
    .replace(/%%\{[^]*?(\}%%|$)/g, (s, close: string, at: number) => {
      if (close !== '') return blank(s);
      unclosed = at;
      const line = s.indexOf('\n');
      return line < 0 ? blank(s) : blank(s.slice(0, line)) + s.slice(line);
    })
    .replace(/^[ \t\f\v]*%%[^\n]*/gm, blank);
  return { view, unclosed };
}

/** 글을 문장으로 나눈다. erDiagram이 아니면 null */
export function parseSource(text: string): Source | null {
  const { view, unclosed } = blankTrivia(text);
  const start = bodyStart(view);
  // 닫지 않은 지시문이 머리줄 앞에 있으면 Mermaid도 erDiagram으로 읽지 못한다
  if (start < 0 || (unclosed >= 0 && unclosed < start)) return null;
  return new Parser(text, view, start, unclosed).run();
}

class Parser {
  private readonly statements: Statement[] = [];
  private readonly issues: SourceIssue[] = [];
  private readonly open: Subgraph[] = [];
  private i: number;

  constructor(
    private readonly text: string,
    private readonly view: string,
    start: number,
    unclosed: number,
  ) {
    this.i = start;
    if (unclosed >= 0) this.issue('mermaid.syntax', unclosed, 'Directive is not closed');
  }

  run(): Source {
    for (;;) {
      this.space();
      const ch = this.view[this.i];
      if (ch === undefined) break;
      if (ch === '\n' || ch === ';') this.i++;
      else {
        const before = this.i;
        if (!this.statement()) this.skipLine();
        // 어떤 글에서도 앞으로 나아간다
        if (this.i === before) this.i++;
      }
    }
    for (const g of this.open) {
      g.end = this.text.length;
      this.issue('mermaid.syntax', g.start, 'Subgraph is not closed with end');
    }
    return {
      text: this.text,
      statements: this.statements,
      issues: this.issues.sort((a, b) => a.at - b.at),
    };
  }

  private get parent(): Subgraph | null {
    return this.open.at(-1) ?? null;
  }

  private issue(kind: MermaidIssueKind, at: number, message: string, ...detail: string[]): void {
    this.issues.push({ kind, at, message, detail });
  }

  /** 읽지 못함. 늘 false */
  private fail(message: string, at = this.i): false {
    this.issue('mermaid.syntax', at, message);
    return false;
  }

  private match(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.i;
    const m = re.exec(this.view);
    if (m !== null) this.i = re.lastIndex;
    return m;
  }

  private space(): void {
    this.match(SPACE);
  }

  private skipLine(): void {
    const end = this.view.indexOf('\n', this.i);
    this.i = end < 0 ? this.view.length : end;
  }

  private name(): NameRef | null {
    const start = this.i;
    const quoted = this.match(QUOTED_NAME);
    if (quoted !== null) return { start, end: this.i, name: quoted[1] as string };
    const bare = this.match(NAME);
    return bare === null ? null : { start, end: this.i, name: bare[0] };
  }

  /** 쉼표로 이은 이름들. 하나도 없으면 null */
  private names(): NameRef[] | null {
    const out: NameRef[] = [];
    for (;;) {
      this.space();
      const ref = this.name();
      if (ref === null) return null;
      out.push(ref);
      const back = this.i;
      this.space();
      if (this.view[this.i] !== ',') {
        this.i = back;
        return out;
      }
      this.i++;
    }
  }

  private statement(): boolean {
    const start = this.i;
    const parent = this.parent;
    const other = this.match(DIRECTION) ?? this.match(ACCESSIBLE);
    if (other !== null) {
      this.statements.push({ kind: 'other', start, end: this.i, parent });
      const unclosed = /^accDescr\s*\{/i.test(other[0]) && other[1] === undefined;
      return unclosed ? this.fail('Accessible description is not closed', start) : true;
    }
    const word = this.match(KEYWORD)?.[1]?.toLowerCase();
    switch (word) {
      case undefined:
        return this.entityOrRelationship(start, parent);
      case 'erdiagram':
        return this.fail('Unexpected erDiagram', start);
      case 'subgraph':
        return this.subgraph(start, parent);
      case 'end': {
        const g = this.open.pop();
        if (g === undefined) return this.fail('Unexpected end outside a subgraph', start);
        g.endAt = { start, end: this.i };
        g.end = this.i;
        return true;
      }
      case 'class': {
        const ids = this.names();
        const classes = ids === null ? null : this.names();
        if (ids === null || classes === null) return this.fail('Expected names after class');
        this.statements.push({
          kind: 'class',
          start,
          end: this.i,
          parent,
          ids,
          classes: classes.map((c) => c.name),
          styles: [],
        });
        return true;
      }
      default:
        return this.style(word === 'style' ? 'style' : 'classDef', start, parent);
    }
  }

  private style(kind: 'style' | 'classDef', start: number, parent: Subgraph | null): boolean {
    const ids = this.names();
    if (ids === null) return this.fail(`Expected a name after ${kind}`);
    this.space();
    const from = this.i;
    this.match(/[^\n;]*/y);
    const body = this.view.slice(from, this.i).trimEnd();
    if (body === '') return this.fail(`Expected styles after ${kind}`, from);
    const styles: (Span & { text: string })[] = [];
    let at = from;
    for (const part of body.split(',')) {
      const lead = part.length - part.trimStart().length;
      const s = part.trim();
      if (s !== '') styles.push({ start: at + lead, end: at + lead + s.length, text: s });
      at += part.length + 1;
    }
    this.statements.push({
      kind,
      start,
      end: from + body.length,
      parent,
      ids,
      classes: [],
      styles,
    });
    return true;
  }

  private subgraph(start: number, parent: Subgraph | null): boolean {
    this.space();
    const ref = this.name();
    if (ref === null) return this.fail('Expected a name after subgraph');
    const back = this.i;
    this.space();
    const title = this.view[this.i] === '[' ? this.bracket() : undefined;
    if (title === null) return false;
    if (title === undefined) this.i = back;
    const g: Subgraph = {
      kind: 'subgraph',
      start,
      end: this.i,
      parent,
      ref,
      title: title === undefined ? ref.name : title.text.trim(),
      titleAt: title === undefined ? null : { start: title.start + 1, end: title.end - 1 },
      headAt: { start, end: this.i },
      endAt: null,
    };
    this.statements.push(g);
    this.open.push(g);
    return true;
  }

  /** `[글]`(괄호까지의 자리). 따옴표로 감쌌으면 벗긴다 */
  private bracket(): (Span & { text: string }) | null {
    const start = this.i;
    const m = this.match(/\[[ \t]*(?:"([^"\n]*)"[ \t]*|([^\]\n"]*))\]/y);
    if (m === null) {
      this.fail('Expected a closing bracket');
      return null;
    }
    return { start, end: this.i, text: m[1] ?? (m[2] as string).trimEnd() };
  }

  /** `:::a,b`. 없으면 빈 목록, 이름이 없으면 null */
  private classSuffix(): string[] | null {
    const back = this.i;
    this.space();
    if (!this.view.startsWith(':::', this.i)) {
      this.i = back;
      return [];
    }
    this.i += 3;
    const names = this.names();
    if (names === null) {
      this.fail('Expected a class name after :::');
      return null;
    }
    return names.map((n) => n.name);
  }

  private card(): Cardinality | null {
    const two = this.view.slice(this.i, this.i + 2);
    if (Object.hasOwn(SYMBOLS, two)) {
      this.i += 2;
      return SYMBOLS[two] as Cardinality;
    }
    // `u`(MD_PARENT)는 선 기호 바로 앞에서만. Mermaid는 하나로 그린다
    if (this.match(/u(?=[.\-|])/iy) !== null) return 'one';
    for (const [re, value] of CARD_WORDS) if (this.match(re) !== null) return value;
    return null;
  }

  private entityOrRelationship(start: number, parent: Subgraph | null): boolean {
    const ref = this.name();
    if (ref === null) return this.fail('Expected an entity name');
    let alias: EntityStatement['alias'] = null;
    const back = this.i;
    this.space();
    if (this.view[this.i] === '[') {
      alias = this.bracket();
      if (alias === null) return false;
    } else this.i = back;
    const classes = this.classSuffix();
    if (classes === null) return false;
    const headEnd = this.i;
    this.space();
    const at = this.i;

    // 관계인가: 카디널리티 뒤에 선 기호가 와야 한다. 낱말(`one` 등)만 있으면 다음 문장의 이름이다
    const leftCard = this.card();
    if (leftCard !== null) {
      const symbolic = !/[\w)+]/.test(this.view[this.i - 1] as string) || this.i - at === 2;
      this.space();
      const type = this.match(REL_TYPE)?.[0];
      this.space();
      const rightCard = type === undefined ? null : this.card();
      if (type !== undefined && rightCard !== null) {
        const symbolAt = { start: at, end: this.i };
        const identifying = type === '--' || /^to$/i.test(type);
        return this.relationship(start, parent, ref, classes, {
          leftCard,
          rightCard,
          identifying,
          symbolAt,
        });
      }
      if (symbolic || type !== undefined) return this.fail('Expected a relationship symbol', at);
      this.i = at;
    }

    let block: Span | null = null;
    let attributes: Attribute[] = [];
    if (this.view[this.i] === '{') {
      attributes = this.attributes(ref.name);
      block = { start: at, end: this.i };
    } else if (/[|}o.\-:\]]/.test(this.view[this.i] ?? '') && !this.nextIsName()) {
      return this.fail('Unexpected text after an entity name');
    } else this.i = headEnd;
    this.statements.push({
      kind: 'entity',
      start,
      end: this.i,
      parent,
      ref,
      alias,
      classes,
      headEnd,
      block,
      attributes,
    });
    return true;
  }

  private nextIsName(): boolean {
    NAME.lastIndex = this.i;
    return NAME.test(this.view);
  }

  private relationship(
    start: number,
    parent: Subgraph | null,
    left: NameRef,
    leftClasses: string[],
    spec: Pick<RelationshipStatement, 'leftCard' | 'rightCard' | 'identifying' | 'symbolAt'>,
  ): boolean {
    this.space();
    const right = this.name();
    if (right === null) return this.fail('Expected an entity name after the relationship symbol');
    const rightClasses = this.classSuffix();
    if (rightClasses === null) return false;
    this.space();
    if (this.view[this.i] !== ':') return this.fail('Expected a colon and a relationship label');
    this.i++;
    this.space();
    const from = this.i;
    const label = this.match(LABEL);
    if (label === null) return this.fail('Relationship has no label');
    this.statements.push({
      kind: 'relationship',
      start,
      end: this.i,
      parent,
      left,
      right,
      leftClasses,
      rightClasses,
      ...spec,
      label: label[1] ?? (label[2] as string),
      labelAt: { start: from, end: this.i },
    });
    return true;
  }

  /** `{ … }`. 여는 중괄호 위에서 부른다. 한 줄에 여럿이어도, 여러 줄에 걸쳐도 된다 */
  private attributes(entity: string): Attribute[] {
    const open = this.i;
    const out: Attribute[] = [];
    this.i++;
    for (;;) {
      this.match(ATTRIBUTE_SPACE);
      const ch = this.view[this.i];
      if (ch === undefined) {
        this.issue(
          'mermaid.unclosed-block',
          open,
          'Attribute block is not closed before the end of the text',
          entity,
        );
        return out;
      }
      if (ch === '}') {
        this.i++;
        return out;
      }
      const a = this.attribute();
      if (a !== null) out.push(a);
      else {
        // 이 줄의 나머지를 건너뛰되 닫는 중괄호는 지나치지 않는다
        this.match(/[^\n}]*/y);
      }
    }
  }

  private attribute(): Attribute | null {
    const start = this.i;
    const fail = (message: string): null => {
      this.fail(message);
      return null;
    };
    // 키 낱말은 타입이나 이름이 될 수 없다(백틱으로 감싸면 된다)
    const word = (): { text: string; at: Span } | null => {
      const from = this.i;
      if (this.match(KEY) !== null) {
        this.i = from;
        return null;
      }
      const m = this.match(ATTRIBUTE_WORD);
      return m === null ? null : { text: m[1] ?? m[0], at: { start: from, end: this.i } };
    };
    const type = word();
    if (type === null) return fail('Expected an attribute type');
    const optional = this.view[this.i] === '?';
    if (optional) this.i++;
    const typeAt = { start, end: this.i };
    this.match(ATTRIBUTE_SPACE);
    const name = word();
    if (name === null) return fail('Expected an attribute name');
    let end = this.i;

    const keys: string[] = [];
    this.match(ATTRIBUTE_SPACE);
    const keysStart = this.i;
    for (;;) {
      const key = this.match(KEY);
      if (key === null) {
        if (keys.length > 0) return fail('Expected PK, FK or UK after a comma');
        break;
      }
      keys.push(key[0].toUpperCase());
      end = this.i;
      this.match(ATTRIBUTE_SPACE);
      if (this.view[this.i] !== ',') break;
      this.i++;
      this.match(ATTRIBUTE_SPACE);
    }
    const keysAt = keys.length === 0 ? null : { start: keysStart, end };
    if (this.match(KEY) !== null) return fail('Separate attribute keys with a comma');
    const commentStart = this.i;
    const comment = this.match(COMMENT);
    if (comment !== null) end = this.i;
    this.i = end;
    const star = name.text.startsWith('*');
    return {
      start,
      end,
      type: type.text,
      optional,
      name: star ? name.text.slice(1) : name.text,
      star,
      keys,
      comment: comment?.[1] ?? '',
      typeAt,
      nameAt: name.at,
      keysAt,
      commentAt: comment === null ? null : { start: commentStart, end },
    };
  }
}

/** 자리 → 줄·열(1부터) */
export function lineColumns(text: string): (at: number) => { line: number; column: number } {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\n|\r/g)) starts.push(m.index + m[0].length);
  return (at) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= at) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: at - (starts[lo] as number) + 1 };
  };
}
