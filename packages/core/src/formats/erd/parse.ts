// erd 파서 (design.md §4.1·§4.3~§4.6, REQ-CORE-008·009).
//
// 두 단계로 읽는다.
// 1) 줄 단계: 줄마다 문법을 읽어 초안을 만든다. 한 줄이 깨지면 그 줄만 버리고 오류(줄 번호, 열, 이유)를 남긴다.
// 2) 연결 단계: 이름 참조를 요소로 바꾸고 ID를 정한다. 순서가 정해져 있다 —
//    테이블·컬럼 ID(@id) → 컬럼 재정의(@dbtype) → 관계(자식 컬럼 생략 시 관계 만들기 규칙) → 관계 ID(@id rel) → 인덱스
//    → 그룹 → 주제 영역 → @target·@pos·@view·@meta(줄 순서대로) → @ext. 없는 요소를 가리키면 그 줄을 버리고 오류로 남긴다.
//    `@target`·`@dbtype`(SPEC-DB-001 design.md §4.1·§4.2)은 다른 `@` 줄처럼 머리줄 뒤 어디에 있어도 읽는다.
// 신뢰할 수 없는 입력: 코드를 실행하지 않고(JSON은 JSON.parse만), 재귀 없이 줄 단위로 읽으며, 어떤 입력에도 예외를 던지지 않는다.
// 사용자 키는 Map이나 Object.defineProperty(JSON.parse 결과)로만 다뤄 프로토타입을 바꾸지 못한다.
import {
  CANVAS_ALIGNS,
  CANVAS_ARROWS,
  CANVAS_BORDER_WIDTHS,
  CANVAS_FONT_SIZES,
  CANVAS_MIN_HEIGHT,
  CANVAS_MIN_WIDTH,
  CANVAS_ROUTES,
  SHAPE_KINDS,
  sameLineEnds,
} from '../../model/canvas-objects.js';
import { normalizeSchema } from '../../model/normalize.js';
import { applyCreateRelationshipRule, isManyEnd } from '../../model/relationship-columns.js';
import type {
  CanvasAlign,
  CanvasArrow,
  CanvasBorderWidth,
  CanvasFontSize,
  CanvasLineEnd,
  CanvasLineObject,
  CanvasLineRoute,
  CanvasObject,
  CanvasObjectKind,
  ChildCardinality,
  Column,
  Group,
  Index,
  JsonValue,
  NameDisplay,
  Notation,
  ParentCardinality,
  Position,
  Relationship,
  Schema,
  ShapeKind,
  SubjectArea,
  Table,
  UnknownFields,
  ViewSettings,
} from '../../model/types.js';
import {
  decodePromotedField,
  isPlainObject,
  KNOWN_FIELDS,
  PROMOTED_FIELDS,
  setOwn,
} from '../object-codec.js';
import type { ObjectKind } from '../object-codec.js';
import {
  defaultColumnId,
  defaultIndexId,
  defaultRelationshipIds,
  defaultTableId,
  findColumnByName,
  interpretAttrs,
  readAttrs,
  readColumnRef,
  readNameList,
  readOccurrence,
  readRelationshipKey,
  readRelationshipSymbol,
  relationshipMatchKey,
  withOccurrence,
} from './shared.js';
import type { RelationshipKey } from './shared.js';
import { isTopLevelStart, LineError, LineReader } from './text.js';

/**
 * 오류로 버려진 범위(SPEC-CLI-001 design.md §2.3).
 * `none` 잃은 것 없음, `key` 줄의 값 하나, `element` 그 줄의 요소 하나, `block` 테이블 블록 전체,
 * `member` 그룹·영역 구성원 하나, `tail` `@` 끝 구역 줄 하나, `line` 알 수 없는 줄 하나.
 */
export type ErdDropScope = 'none' | 'key' | 'element' | 'block' | 'member' | 'tail' | 'line';

// @MX:ANCHOR: [AUTO] 이슈의 선택 필드와 코드 번호는 공개 계약이다(SPEC-CLI-001 design.md §2.1~§2.4). 코드는 메시지 틀마다 하나이고 번호를 다시 쓰지 않는다.
// @MX:REASON: CLI 힌트 목록이 코드 번호로 안내를 찾고 소비자가 필드를 읽는다. 번호나 틀을 바꾸면 CLI 안내가 엉뚱한 문장을 고른다.
/** 문법 오류 하나. 줄과 열은 1부터 센다. `code` 아래 다섯 필드는 선택이다(값이 없으면 키가 없다). */
export interface ErdSyntaxIssue {
  line: number;
  column: number;
  message: string;
  /** 메시지 틀의 안정 코드(SPEC-CLI-001 design.md §2.1). 없으면 분류되지 않은 오류(LineError가 아닌 예외) */
  code?: number;
  /** 이 오류로 버려진 범위. `.erd` 파서가 내는 모든 이슈에 있다 */
  drop?: ErdDropScope;
  /** `drop`이 `block`일 때, 자기 오류 없이 건너뛴 본문 줄 수(빈 줄·주석 줄은 세지 않음, 0이면 키가 없음) */
  skipped?: number;
  /** 이 줄에서 더 찾았지만 보고하지 않은 문제 수(한 줄에 이슈 하나, 0이면 키가 없음) */
  suppressed?: number;
  /** 코드마다 순서가 정해진 세부 정보(design.md §2.1 마지막 열) */
  detail?: readonly string[];
}

export interface ErdParseResult {
  /** 읽을 수 있었던 부분으로 만든 스키마(오류가 있어도 항상 있다) */
  schema: Schema;
  /** 줄 순서로 정렬한 오류 목록. 한 줄에 오류는 하나다 */
  errors: ErdSyntaxIssue[];
}

interface TableDraft {
  line: number;
  ref: string;
  id: string;
  physicalName: string;
  logicalName?: string;
  comment?: string;
  color?: string;
  collapsed?: boolean;
  emptyIndexes: boolean;
  columns: Column[];
  indexRows: IndexRow[];
  indexes: Index[];
  /** 인덱스 키(`이름#N`) → 인덱스 */
  indexByKey: Map<string, Index>;
  position?: Position;
  groupId?: string;
  extra?: UnknownFields;
  hasIdLine: boolean;
}

interface IndexRow {
  line: number;
  name: string;
  columnNames: string[];
  unique?: boolean;
}

interface RelRow {
  line: number;
  parentRef: string;
  parentColumns: string[] | null;
  childRef: string;
  childColumns: string[] | null;
  parentCardinality: ParentCardinality;
  identifying: boolean;
  childCardinality: ChildCardinality;
  name?: string;
  linked?: string[];
  onDelete?: string;
  onUpdate?: string;
}

interface GroupRow {
  line: number;
  group: Group;
  members: string[];
}

interface AreaRow {
  line: number;
  id: string;
  name: string;
  members: string[];
}

/** 캔버스 물건 선언 줄 하나(SPEC-CANVAS-001 design.md §2.3). 자리(x·y·w·h)는 `@box`가 채운다(placed) */
interface ObjectRow {
  line: number;
  object: CanvasObject;
  placed: boolean;
  /** 선의 `@line` 줄(대상 확인 전 끝). 상자 물건은 없다 */
  ends?: { line: number; from: RawLineEnd; to: RawLineEnd };
  /** 모르는 선 모양 값(K30): 그 키만 버리고 직선으로 읽는다. 진단 80(열·값) */
  badRoute?: { column: number; value: string };
}

/** `@line` 줄의 끝 하나: 이름 또는 `(x y)` */
type RawLineEnd = { name: string } | { x: number; y: number };

type ExtTarget =
  | { kind: 'schema' | 'view' | 'viewport' }
  | { kind: 'table' | 'pos'; ref: string }
  | { kind: 'column'; ref: string; column: string }
  | { kind: 'ix'; ref: string; key: string }
  | { kind: 'rel'; key: RelationshipKey }
  | { kind: 'group' | 'area'; key: string }
  | { kind: 'obj'; id: string };

type MetaItem =
  | { kind: 'pos'; line: number; ref: string; x: number; y: number }
  // 탭 자리(SPEC-AREA-001 design.md §2.2): 영역 이름·테이블 참조·x·y
  | { kind: 'apos'; line: number; area: string; ref: string; x: number; y: number }
  // 물건 자리(SPEC-CANVAS-001 design.md §2.3): note·shape는 x y w h, text는 x y w. 개수는 연결 단계에서 종류로 본다
  | { kind: 'box'; line: number; id: string; numbers: number[] }
  // 선 끝(M6): 이름(물건 ID·테이블 참조) 또는 자유 점. 대상 확인은 모든 자리 줄을 붙인 뒤에 한다(68)
  | { kind: 'lineEnds'; line: number; id: string; from: RawLineEnd; to: RawLineEnd }
  | {
      kind: 'idTable';
      line: number;
      ref: string;
      tableId: string | null;
      columnIds: (string | null)[];
    }
  | { kind: 'idIndex'; line: number; ref: string; key: string; id: string }
  | { kind: 'idRel'; line: number; key: RelationshipKey; id: string }
  | { kind: 'view'; line: number; view: ViewSettings }
  | { kind: 'meta'; line: number; value: Record<string, JsonValue> }
  | { kind: 'ext'; line: number; target: ExtTarget; value: UnknownFields }
  | { kind: 'target'; line: number; value: string }
  | { kind: 'dbtype'; line: number; ref: string; column: string; db: string; value: string };

const TABLE_ATTRS = {
  name: 'string',
  color: 'string',
  collapsed: 'bool',
  note: 'string',
  indexes: 'number',
} as const;
const COLUMN_ATTRS = {
  pk: 'bool',
  nn: 'bool',
  unique: 'bool',
  auto: 'bool',
  default: 'string',
  precision: 'number',
  scale: 'number',
  note: 'string',
} as const;
const INDEX_ATTRS = { unique: 'bool' } as const;
const REL_ATTRS = { linked: 'names', on_delete: 'string', on_update: 'string' } as const;
const GROUP_ATTRS = { color: 'string', fill: 'string', collapsed: 'bool' } as const;
const LIST_KEYS: ReadonlySet<string> = new Set(['linked']);
const NAME_DISPLAYS: readonly NameDisplay[] = ['logical', 'physical', 'both'];
const NOTATIONS: readonly Notation[] = ['ie', 'idef1x'];
/** @view shadow= 값(SPEC-ENGINE-001 T-080): on = tableShadow true, off = false */
const SHADOW_VALUES = ['on', 'off'] as const;
// 캔버스 물건 속성 표(SPEC-CANVAS-001 design.md §2.3). 종류가 받지 않는 키는 코드 33으로 그 물건 줄을 버린다
const BOX_OBJECT_ATTRS = {
  area: 'string',
  back: 'bool',
  front: 'bool',
  locked: 'bool',
  fill: 'string',
  color: 'string',
  border: 'number',
  dashed: 'bool',
  size: 'number',
  textcolor: 'string',
  bold: 'bool',
  italic: 'bool',
  align: 'string',
} as const;
const TEXT_OBJECT_ATTRS = {
  area: 'string',
  back: 'bool',
  front: 'bool',
  locked: 'bool',
  size: 'number',
  textcolor: 'string',
  bold: 'bool',
  italic: 'bool',
  align: 'string',
} as const;
// 선 속성 표(M6): 글·채움·글자 속성이 없고 arrow가 있다
const LINE_OBJECT_ATTRS = {
  area: 'string',
  back: 'bool',
  front: 'bool',
  locked: 'bool',
  color: 'string',
  border: 'number',
  dashed: 'bool',
  arrow: 'string',
  route: 'string',
} as const;
// @MX:ANCHOR: [AUTO] erd 파서 진입점 — erd 어댑터, 마크다운 블록 불러오기(SPEC-UI-001), 클립보드 붙여넣기(M6), 저장소 불러오기(M4), erd check CLI(SPEC-CLI-001)가 이 함수를 쓴다.
// @MX:REASON: REQ-CORE-008(줄 번호 오류 + 부분 결과)과 REQ-CORE-009(NULL 기본값, 자식 컬럼 생략)의 유일한 구현이다. 오류 정책을 바꾸면 모든 불러오기 경로의 동작이 바뀐다.
// 이슈의 선택 필드(코드·잃은 범위·건너뛴 줄 수·가려진 문제 수·세부 정보)도 공개 계약이다(SPEC-CLI-001 design.md §2). 메시지·오류 수·줄·열은 그대로 둔다(사용자 결정 D7).
// @MX:WARN: [AUTO] 신뢰할 수 없는 입력을 읽는다 — 예외를 밖으로 던지면 호스트가 멈춘다.
// @MX:REASON: spec.md §4 입력 신뢰. 줄마다 attempt()로 감싸 모든 예외를 오류 목록으로 바꾸고, 재귀·백트래킹 정규식 없이 입력 길이에 비례하는 시간만 쓴다. 건너뛴 줄 수·가려진 문제 수는 줄마다 상수 시간이다.
export function parseErd(text: string): ErdParseResult {
  return new Parser().parse(text);
}

class Parser {
  private readonly issues = new Map<number, ErdSyntaxIssue>();
  private readonly tables: TableDraft[] = [];
  private readonly rels: RelRow[] = [];
  private readonly groups: GroupRow[] = [];
  private readonly areas: AreaRow[] = [];
  private readonly objects: ObjectRow[] = [];
  private readonly meta: MetaItem[] = [];

  parse(text: string): ErdParseResult {
    this.readLines(text);
    return { schema: this.link(), errors: this.sortedIssues() };
  }

  // ── 오류 기록 ──────────────────────────────────────────────────────────

  /**
   * 오류 하나를 남긴다. 한 줄에 이슈는 하나이고 첫 이슈가 이긴다. 그 줄에 이미 이슈가 있으면
   * 새 이슈 대신 첫 이슈의 `suppressed`를 1 늘린다(SPEC-CLI-001 design.md §2.4, 첫 이슈의 다른 필드는 그대로).
   */
  private report(
    line: number,
    column: number,
    message: string,
    code?: number,
    drop?: ErdDropScope,
    detail?: readonly string[],
  ): void {
    const first = this.issues.get(line);
    if (first !== undefined) first.suppressed = (first.suppressed ?? 0) + 1;
    else {
      this.issues.set(line, {
        line,
        column,
        message,
        ...optional('code', code),
        ...optional('drop', drop),
        ...optional('detail', detail),
      });
    }
  }

  /** 연결 단계에서 `@` 끝 구역 줄 하나를 버리는 오류(열 1, 잃은 범위 `tail`) */
  private tail(line: number, message: string, code: number, detail?: readonly string[]): void {
    this.report(line, 1, message, code, 'tail', detail);
  }

  /** 한 줄 처리를 감싼다. 어떤 예외든 그 줄의 오류로 바꾼다. `drop`은 실패하면 버려지는 범위. 성공하면 true */
  private attempt(line: number, drop: ErdDropScope, work: () => void): boolean {
    try {
      work();
      return true;
    } catch (error) {
      if (error instanceof LineError) {
        this.report(line, error.column, error.message, error.code, drop, error.detail);
      } else {
        // LineError가 아닌 예외는 코드 없이 남긴다(design.md §2.1 중계 자리). 잃은 범위는 그대로 단다.
        this.report(
          line,
          1,
          error instanceof Error ? error.message : String(error),
          undefined,
          drop,
        );
      }
      return false;
    }
  }

  /** 실패한 `table … {` 줄의 이슈에 건너뛴 본문 줄 수를 적는다. 그 이슈가 `block`일 때만(design.md §2.4 우선순위) */
  private markSkipped(line: number, count: number): void {
    const issue = this.issues.get(line);
    if (count > 0 && issue?.drop === 'block') issue.skipped = count;
  }

  private sortedIssues(): ErdSyntaxIssue[] {
    return [...this.issues.values()].sort((a, b) => a.line - b.line || a.column - b.column);
  }

  // ── 1) 줄 단계 ─────────────────────────────────────────────────────────

  private readLines(text: string): void {
    const lines = text.split('\n');
    let headerSeen = false;
    // 클로저 안에서 바꾸므로 좁히기를 막기 위해 넓은 타입으로 둔다.
    let current = null as TableDraft | null;
    let skippingBody = false;
    // 실패한 `table … {` 줄과 그 뒤에서 자기 오류 없이 건너뛴 본문 줄 수(SPEC-CLI-001 design.md §2.4)
    let skipLine = 0;
    let skipped = 0;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const raw = lines[i] as string;
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('//')) continue;

      if (current !== null || skippingBody) {
        if (trimmed === '}') {
          if (skippingBody) this.markSkipped(skipLine, skipped);
          current = null;
          skippingBody = false;
          continue;
        }
        const indented = line.startsWith(' ') || line.startsWith('\t');
        if (indented || !isTopLevelStart(trimmed)) {
          const table = current;
          if (table !== null) {
            this.attempt(lineNo, 'element', () => this.readBodyLine(table, line, lineNo));
          } else skipped++;
          continue;
        }
        // `}` 없이 다음 최상위 줄이 나왔다: 블록을 여기서 닫는다(design.md §4.5).
        if (current !== null) {
          this.report(current.line, 1, 'table block is not closed with "}"', 12, 'none');
        } else this.markSkipped(skipLine, skipped);
        current = null;
        skippingBody = false;
      }

      if (!headerSeen) {
        headerSeen = true;
        if (/^erd(?:[ \t]|$)/.test(trimmed)) {
          this.attempt(lineNo, 'none', () => readHeader(line));
          continue;
        }
        this.report(lineNo, 1, 'expected the header line "erd 1"', 10, 'none');
      }

      if (trimmed === '---') continue;
      if (trimmed.startsWith('@')) {
        this.attempt(lineNo, 'tail', () => this.meta.push(this.readMetaLine(line, lineNo)));
        continue;
      }
      const keyword = /^[a-z]+/.exec(trimmed)?.[0];
      switch (keyword) {
        case 'table': {
          let opened: TableDraft | null = null;
          // `{`로 끝나는 줄이 실패하면 블록 전체를 잃는다(본문은 건너뜀). 아니면 테이블 하나만 잃는다.
          const block = trimmed.endsWith('{');
          const ok = this.attempt(lineNo, block ? 'block' : 'element', () => {
            opened = this.readTableLine(line, lineNo);
          });
          if (ok) current = opened;
          else {
            skippingBody = block;
            skipLine = lineNo;
            skipped = 0;
          }
          break;
        }
        case 'rel':
          this.attempt(lineNo, 'element', () => this.rels.push(readRelLine(line, lineNo)));
          break;
        case 'group':
          this.attempt(lineNo, 'element', () => this.groups.push(readGroupLine(line, lineNo)));
          break;
        case 'area':
          this.attempt(lineNo, 'element', () => this.areas.push(readAreaLine(line, lineNo)));
          break;
        case 'note':
        case 'shape':
        case 'text':
        case 'line':
          this.attempt(lineNo, 'element', () => {
            const row = readObjectLine(line, lineNo);
            this.objects.push(row);
            // 모르는 선 모양(K30): route 키 하나만 잃고 직선으로 남는다
            if (row.badRoute !== undefined) {
              const { column, value } = row.badRoute;
              this.report(lineNo, column, `unknown line route "${value}"`, 80, 'key', [
                'route',
                value,
              ]);
            }
          });
          break;
        default:
          this.report(lineNo, 1, `unknown line "${trimmed.slice(0, 20)}"`, 13, 'line');
      }
    }

    if (!headerSeen) this.report(1, 1, 'expected the header line "erd 1"', 10, 'none');
    if (current !== null) {
      this.report(current.line, 1, 'table block is not closed with "}"', 12, 'none');
    }
    if (skippingBody) this.markSkipped(skipLine, skipped);
  }

  /** `table 이름 ["논리명"] [속성] {` — 성공하면 열린 테이블(같은 줄에서 `}`로 닫혔으면 null) */
  private readTableLine(line: string, lineNo: number): TableDraft | null {
    const r = new LineReader(line);
    r.tryWord();
    const ref = r.readName('table name');
    const logicalName = r.peek() === '"' ? r.readString() : undefined;
    const attrs = r.peek() === '[' ? interpretAttrs(r, readAttrs(r), TABLE_ATTRS) : new Map();
    r.expectChar('{');
    const closed = r.tryChar('}');
    r.expectEnd();
    const indexes = attrs.get('indexes');
    if (indexes !== undefined && indexes !== 0) r.fail('"indexes" only accepts 0', 35);

    const physicalName = (attrs.get('name') as string | undefined) ?? ref;
    const draft: TableDraft = {
      line: lineNo,
      ref,
      id: defaultTableId(physicalName),
      physicalName,
      ...optional('logicalName', logicalName),
      ...optional('comment', attrs.get('note') as string | undefined),
      ...optional('color', attrs.get('color') as string | undefined),
      ...optional('collapsed', attrs.get('collapsed') as boolean | undefined),
      emptyIndexes: indexes === 0,
      columns: [],
      indexRows: [],
      indexes: [],
      indexByKey: new Map(),
      hasIdLine: false,
    };
    this.tables.push(draft);
    return closed ? null : draft;
  }

  private readBodyLine(table: TableDraft, line: string, lineNo: number): void {
    const r = new LineReader(line);
    if (r.peek() !== '`' && r.tryWord() === 'index' && /[ \t]/.test(r.peekRaw())) {
      const name = r.readName('index name');
      const columnNames = readNameList(r, '(', ')');
      const attrs = r.peek() === '[' ? interpretAttrs(r, readAttrs(r), INDEX_ATTRS) : new Map();
      r.expectEnd();
      table.indexRows.push({
        line: lineNo,
        name,
        columnNames,
        ...optional('unique', attrs.get('unique') as boolean | undefined),
      });
      return;
    }
    r.position = 0;
    table.columns.push(readColumn(r));
  }

  private readMetaLine(line: string, lineNo: number): MetaItem {
    const r = new LineReader(line);
    r.expectChar('@');
    const word = r.tryWord();
    switch (word) {
      case 'pos': {
        const ref = r.readName('table name');
        const x = r.readNumber();
        const y = r.readNumber();
        r.expectEnd();
        return { kind: 'pos', line: lineNo, ref, x, y };
      }
      case 'apos': {
        const area = r.readName('area id');
        const ref = r.readName('table name');
        const x = r.readNumber();
        const y = r.readNumber();
        r.expectEnd();
        return { kind: 'apos', line: lineNo, area, ref, x, y };
      }
      case 'box': {
        const id = r.readName('canvas object id');
        const numbers: number[] = [];
        while (!r.atEnd()) numbers.push(r.readNumber());
        return { kind: 'box', line: lineNo, id, numbers };
      }
      case 'line': {
        const id = r.readName('canvas object id');
        const from = readLineEnd(r);
        const to = readLineEnd(r);
        r.expectEnd();
        return { kind: 'lineEnds', line: lineNo, id, from, to };
      }
      case 'id':
        return readIdLine(r, lineNo);
      case 'view':
        return { kind: 'view', line: lineNo, view: readView(r) };
      case 'meta':
        return { kind: 'meta', line: lineNo, value: readJsonObject(r) };
      case 'ext': {
        const target = readExtTarget(r);
        return { kind: 'ext', line: lineNo, target, value: readJsonObject(r) };
      }
      case 'target': {
        // 값은 이름 토큰이다. 다섯 DB 밖의 값도 받아 그대로 보존한다(REQ-DB-009)
        const value = r.readName('target database');
        r.expectEnd();
        return { kind: 'target', line: lineNo, value };
      }
      case 'dbtype': {
        const { ref, column } = readColumnRef(r);
        const db = r.readName('database key');
        r.skipSpaces();
        const at = r.position;
        const value = r.readName('physical type');
        r.expectEnd();
        if (value === '') r.fail('empty physical type', 70, at);
        return { kind: 'dbtype', line: lineNo, ref, column, db, value };
      }
      default:
        return r.fail(`unknown line "@${word ?? ''}"`, 14, undefined, [word ?? '']);
    }
  }

  // ── 2) 연결 단계 ───────────────────────────────────────────────────────

  private link(): Schema {
    const byRef = new Map<string, TableDraft>();
    for (const t of this.tables) if (!byRef.has(t.ref)) byRef.set(t.ref, t);

    this.applyTableIds(byRef);
    // 재정의는 관계 연결 전에 붙인다: 자식 컬럼을 생략한 관계의 만들기 규칙이 공용 타입 같음(재정의 포함, REQ-DB-012)으로
    // 기존 컬럼을 고르고 새 FK 컬럼에 부모 재정의를 복사한다(REQ-DB-013). 그래서 `@id`처럼 규칙이 새로 만든 컬럼은 가리킬 수 없다.
    for (const item of this.meta) if (item.kind === 'dbtype') this.applyDbType(item, byRef);
    const rels = this.linkRelationships(byRef);
    this.linkIndexes(byRef);
    const groups = this.linkGroups(byRef);
    const areas = this.linkAreas(byRef);
    const objects = this.linkObjects(rels, groups, areas);

    let target: string | undefined;
    let view: ViewSettings | undefined;
    let meta: Record<string, JsonValue> | undefined;
    const ext: { line: number; target: ExtTarget; value: UnknownFields }[] = [];
    const placed = new Map<SubjectArea, AreaPlacement>();
    for (const item of this.meta) {
      switch (item.kind) {
        case 'target':
          // 두 번째 @target은 그 줄의 오류이고 첫 값을 쓴다(design.md §4.1)
          if (target === undefined) target = item.value;
          else this.tail(item.line, 'duplicate @target', 50);
          break;
        case 'pos': {
          const t = byRef.get(item.ref);
          if (t === undefined) this.tail(item.line, `unknown table "${item.ref}"`, 40, [item.ref]);
          else if (t.position !== undefined) this.tail(item.line, 'duplicate @pos', 51);
          else t.position = { x: item.x, y: item.y };
          break;
        }
        case 'apos':
          this.applyAreaPosition(item, byRef, areas, placed);
          break;
        case 'box':
          this.applyBox(item, objects);
          break;
        case 'lineEnds': {
          const row = objects.get(item.id);
          if (row === undefined) {
            this.tail(item.line, `unknown canvas object "${item.id}"`, 66, [item.id]);
          } else if (row.object.kind !== 'line') {
            this.tail(item.line, `canvas object "${item.id}" is not a line`, 66, [item.id]);
          } else if (row.placed) {
            this.tail(item.line, `duplicate geometry line for canvas object "${item.id}"`, 67, [
              item.id,
            ]);
          } else {
            row.ends = { line: item.line, from: item.from, to: item.to };
            row.placed = true;
          }
          break;
        }
        case 'view':
          if (view === undefined) view = item.view;
          else this.tail(item.line, 'duplicate @view', 52);
          break;
        case 'meta':
          if (meta === undefined) meta = item.value;
          else this.tail(item.line, 'duplicate @meta', 53);
          break;
        case 'ext':
          ext.push(item);
          break;
        default:
          break;
      }
    }
    attachAreaPositions(placed);
    // 자리 줄이 없는 물건은 그 선언 줄과 함께 버린다(코드 69). 남은 물건만 @ext obj 대상이 된다
    for (const [id, row] of objects) {
      if (row.placed) continue;
      this.report(row.line, 1, `canvas object "${id}" has no geometry line`, 69, 'element', [id]);
      objects.delete(id);
    }
    this.linkLineEnds(objects, byRef, areas);
    const canvasObjects = [...objects.values()].map((row) => row.object);

    // 대상 찾기는 모두 Map 조회다. 관계·그룹이 많아도 @ext 줄 수에 비례하는 시간만 쓴다.
    const targets: ExtTargets = {
      byRef,
      rels: new Map(rels.map((r) => [r.matchKey, r.rel])),
      groups: new Map(groups.map((g) => [g.key, g.group])),
      areas: new Map(
        withOccurrence(areas.map((a) => a.id)).map(([id, n], i) => [
          occurrenceKey(id, n),
          areas[i] as SubjectArea,
        ]),
      ),
      objects: new Map(canvasObjects.map((o) => [o.id, o])),
      view,
    };
    let schemaExtra: UnknownFields | undefined;
    const done = new Set<object | string>();
    for (const item of ext) {
      const holder = extHolder(item.target, targets);
      if (holder === null) {
        // `obj` 낱말이 대상이 물건임을 이미 말하므로 @box와 같은 66을 낸다(SPEC-CANVAS-001 design.md §2.5 O5)
        if (item.target.kind === 'obj') {
          const { id } = item.target;
          this.tail(item.line, `unknown canvas object "${id}"`, 66, [id]);
        } else this.tail(item.line, 'unknown @ext target', 46);
        continue;
      }
      // 승격 대상(SPEC-REL-001 결정 D1, design.md §7.2)은 충돌이 아니다. 그 밖의 알려진 키는 지금처럼 그 줄 전체 오류다
      const promotable = PROMOTED_FIELDS[holder.kind] ?? [];
      const collision = Object.keys(item.value).find(
        (k) => KNOWN_FIELDS[holder.kind].has(k) && !promotable.includes(k),
      );
      if (collision !== undefined) {
        this.tail(item.line, `unknown field "${collision}" collides with a known field`, 54, [
          collision,
        ]);
        continue;
      }
      if (done.has(holder.key)) {
        this.tail(item.line, 'duplicate @ext target', 55);
        continue;
      }
      done.add(holder.key);
      const rest = this.promoteExt(item.line, holder, item.value, promotable);
      if (Object.keys(rest).length === 0) continue;
      if (holder.kind === 'schema') schemaExtra = rest;
      else holder.set(rest);
    }

    const tables: Table[] = this.tables.map((t) => ({
      id: t.id,
      ...optional('logicalName', t.logicalName),
      physicalName: t.physicalName,
      ...optional('comment', t.comment),
      columns: t.columns,
      ...(t.indexRows.length > 0 || t.emptyIndexes ? { indexes: t.indexes } : {}),
      ...optional('position', t.position),
      ...optional('color', t.color),
      ...optional('collapsed', t.collapsed),
      ...optional('groupId', t.groupId),
      ...optional('extra', t.extra),
    }));
    return normalizeSchema({
      version: 1,
      ...optional('target', target),
      tables,
      relationships: rels.map((r) => r.rel),
      groups: groups.map((g) => g.group),
      subjectAreas: areas,
      ...(canvasObjects.length > 0 ? { canvasObjects } : {}),
      ...optional('view', view),
      ...optional('meta', meta),
      ...optional('extra', schemaExtra),
    });
  }

  // @MX:NOTE: [AUTO] `@ext` 승격(SPEC-REL-001 REQ-REL-023) — 승격 대상 키의 값을 코덱 규칙(모양)으로 검사해 맞으면 요소 필드로 옮긴다.
  // 틀리면 그 줄 번호와 키를 담은 오류를 남기고 그 키만 버린다(같은 줄의 다른 키는 적용). 무효 값을 extra에 남기면 JSON 쓰기가
  // "알려진 필드와 충돌"로 실패하므로 남기지 않는다(design.md §7.2). 돌려준 값은 승격하고 남은 모르는 필드다.
  private promoteExt(
    line: number,
    holder: ExtHolder,
    value: UnknownFields,
    promotable: readonly string[],
  ): UnknownFields {
    const rest: UnknownFields = {};
    for (const key of Object.keys(value)) {
      const raw = value[key] as JsonValue;
      if (!promotable.includes(key)) {
        setOwn(rest, key, raw);
        continue;
      }
      try {
        // 승격 대상이 있는 종류(관계·보기·컬럼)는 holder.key가 그 요소 객체다
        const target = holder.key as object;
        setOwn(target, key, decodePromotedField(holder.kind, key, raw, `@ext ${key}`));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // 그 키 하나만 잃는다(잃은 범위 key). 같은 줄의 둘째 키 오류는 가려진 문제로 센다.
        this.report(line, 1, `invalid value for "${key}": ${reason}`, 71, 'key', [key]);
      }
    }
    return rest;
  }

  /**
   * `@dbtype` 줄 하나 = (컬럼, DB) 재정의 하나(SPEC-DB-001 design.md §4.2). 없는 테이블·컬럼, 같은 (컬럼, DB)의 두 번째 줄은
   * 그 줄의 오류다. DB 키는 다섯 DB 밖의 값도 받는다(REQ-DB-009). 키는 자기 속성으로만 만든다(`__proto__` 포함).
   */
  private applyDbType(
    item: Extract<MetaItem, { kind: 'dbtype' }>,
    byRef: ReadonlyMap<string, TableDraft>,
  ): void {
    const t = byRef.get(item.ref);
    const column = findColumnByName(t?.columns, item.column);
    if (t === undefined) this.tail(item.line, `unknown table "${item.ref}"`, 40, [item.ref]);
    else if (column === undefined) {
      this.tail(item.line, `unknown column "${item.column}"`, 42, [item.column, item.ref]);
    } else if (column.physicalTypes !== undefined && Object.hasOwn(column.physicalTypes, item.db)) {
      this.tail(item.line, 'duplicate @dbtype for the column and database', 56);
    } else {
      column.physicalTypes ??= {};
      setOwn(column.physicalTypes, item.db, item.value);
    }
  }

  /** `@id <테이블>` 줄로 테이블·컬럼 ID를 정하고, 나머지는 기본 규칙으로 채운다(design.md §4.3). */
  private applyTableIds(byRef: ReadonlyMap<string, TableDraft>): void {
    const overrides = new Map<TableDraft, (string | null)[]>();
    for (const item of this.meta) {
      if (item.kind !== 'idTable') continue;
      const t = byRef.get(item.ref);
      if (t === undefined) this.tail(item.line, `unknown table "${item.ref}"`, 40, [item.ref]);
      else if (t.hasIdLine) this.tail(item.line, 'duplicate @id line for the table', 57);
      else if (item.columnIds.length > t.columns.length) {
        this.tail(item.line, 'more column IDs than columns', 58);
      } else {
        t.hasIdLine = true;
        if (item.tableId !== null) t.id = item.tableId;
        overrides.set(t, item.columnIds);
      }
    }
    for (const t of this.tables) {
      const ids = overrides.get(t) ?? [];
      t.columns.forEach((c, i) => {
        c.id = ids[i] ?? defaultColumnId(t.id, c.physicalName);
      });
    }
  }

  private linkRelationships(
    byRef: ReadonlyMap<string, TableDraft>,
  ): { rel: Relationship; matchKey: string }[] {
    const linked: { rel: Relationship; key: Omit<RelationshipKey, 'occurrence'> }[] = [];
    const previous: Relationship[] = [];
    for (const row of this.rels) {
      this.attempt(row.line, 'element', () => {
        // 통합 판정 문맥은 파일에서 앞선 줄로 이미 이은 관계뿐이다(뒤 줄은 보지 않아 결과가 결정적, SPEC-REL-001 design.md §2.3)
        const result = linkRelationship(row, byRef, previous);
        if (result === null) return;
        linked.push(result);
        previous.push(result.rel);
      });
    }
    const ids = defaultRelationshipIds(previous);
    const occurrences = withOccurrence(linked.map((l) => JSON.stringify(l.key)));
    const entries = linked.map((l, i) => {
      l.rel.id = ids[i] as string;
      const occurrence = (occurrences[i] as [string, number])[1];
      return { rel: l.rel, matchKey: relationshipMatchKey({ ...l.key, occurrence }) };
    });
    const byKey = new Map(entries.map((e) => [e.matchKey, e]));
    const seen = new Set<string>();
    for (const item of this.meta) {
      if (item.kind !== 'idRel') continue;
      const key = relationshipMatchKey(item.key);
      const entry = byKey.get(key);
      if (entry === undefined) this.tail(item.line, 'unknown relationship', 44);
      else if (seen.has(key)) this.tail(item.line, 'duplicate @id line for the relationship', 59);
      else {
        seen.add(key);
        entry.rel.id = item.id;
      }
    }
    return entries;
  }

  private linkIndexes(byRef: ReadonlyMap<string, TableDraft>): void {
    for (const t of this.tables) {
      const rows: IndexRow[] = [];
      for (const row of t.indexRows) {
        const missing = row.columnNames.find((n) => !t.columns.some((c) => c.physicalName === n));
        if (missing === undefined) rows.push(row);
        else {
          this.report(row.line, 1, `unknown column "${missing}" in index`, 43, 'element', [
            missing,
            t.ref,
          ]);
        }
      }
      withOccurrence(rows.map((r) => r.name)).forEach(([name, n], i) => {
        const row = rows[i] as IndexRow;
        const index: Index = {
          id: defaultIndexId(t.id, name),
          name,
          columnIds: row.columnNames.map(
            (cn) => (t.columns.find((c) => c.physicalName === cn) as Column).id,
          ),
          ...optional('unique', row.unique),
        };
        t.indexes.push(index);
        t.indexByKey.set(occurrenceKey(name, n), index);
      });
    }
    const seen = new Set<Index>();
    for (const item of this.meta) {
      if (item.kind !== 'idIndex') continue;
      const index = byRef.get(item.ref)?.indexByKey.get(item.key);
      if (index === undefined) this.tail(item.line, 'unknown index', 45);
      else if (seen.has(index)) this.tail(item.line, 'duplicate @id line for the index', 60);
      else {
        seen.add(index);
        index.id = item.id;
      }
    }
  }

  private linkGroups(byRef: ReadonlyMap<string, TableDraft>): { group: Group; key: string }[] {
    const keys = withOccurrence(this.groups.map((g) => g.group.id));
    return this.groups.map((row, i) => {
      for (const ref of row.members) {
        const t = byRef.get(ref);
        // 구성원 하나만 잃는다. 같은 줄의 둘째 이후 문제는 가려진 문제로 센다(X5).
        if (t === undefined)
          this.report(row.line, 1, `unknown table "${ref}"`, 40, 'member', [ref]);
        else if (t.groupId !== undefined && t.groupId !== row.group.id) {
          this.report(row.line, 1, `table "${ref}" is already in another group`, 61, 'member', [
            ref,
          ]);
        } else t.groupId = row.group.id;
      }
      const [id, n] = keys[i] as [string, number];
      return { group: row.group, key: occurrenceKey(id, n) };
    });
  }

  private linkAreas(byRef: ReadonlyMap<string, TableDraft>): SubjectArea[] {
    return this.areas.map((row) => {
      const tableIds: string[] = [];
      for (const ref of row.members) {
        const t = byRef.get(ref);
        if (t === undefined)
          this.report(row.line, 1, `unknown table "${ref}"`, 40, 'member', [ref]);
        else tableIds.push(t.id);
      }
      return { id: row.id, name: row.name, tableIds };
    });
  }

  /**
   * `@apos` 한 줄을 영역 탭 자리로 붙인다(SPEC-AREA-001 design.md §2.2). 영역·테이블을 다 읽은 뒤 줄 차례대로 부른다.
   * 없는 영역 63, 없는 테이블 40, 영역 소속이 아닌 테이블 64, 같은 영역·테이블 둘째 줄 65 — 모두 그 줄만 버린다.
   * 받은 자리는 영역마다 Map(placed)에 모으고, 모든 줄을 본 뒤 attachAreaPositions가 한 번에 붙인다
   * (줄마다 자리 맵을 다시 만들면 줄 수의 제곱, SPEC-AREA-001 감사 F2)
   */
  private applyAreaPosition(
    item: Extract<MetaItem, { kind: 'apos' }>,
    byRef: ReadonlyMap<string, TableDraft>,
    areas: readonly SubjectArea[],
    placed: Map<SubjectArea, AreaPlacement>,
  ): void {
    const area = areas.find((a) => a.id === item.area);
    if (area === undefined) {
      this.tail(item.line, `unknown subject area "${item.area}"`, 63, [item.area]);
      return;
    }
    const t = byRef.get(item.ref);
    if (t === undefined) {
      this.tail(item.line, `unknown table "${item.ref}"`, 40, [item.ref]);
      return;
    }
    let entry = placed.get(area);
    if (entry === undefined) {
      entry = { members: new Set(area.tableIds), at: new Map() };
      placed.set(area, entry);
    }
    if (!entry.members.has(t.id)) {
      this.tail(item.line, `table "${item.ref}" is not in subject area "${item.area}"`, 64, [
        item.ref,
        item.area,
      ]);
      return;
    }
    // Map이라 테이블 이름이 constructor·__proto__여도 상속 속성과 섞이지 않는다(SPEC-AREA-001 감사 F1)
    if (entry.at.has(t.id)) {
      this.tail(item.line, 'duplicate @apos for the subject area and table', 65);
      return;
    }
    entry.at.set(t.id, { x: item.x, y: item.y });
  }

  /**
   * 물건 선언을 확인한다(SPEC-CANVAS-001 design.md §2.4·§2.5). 영역·다른 요소를 다 읽은 뒤 선언 차례로 부른다.
   * ID가 테이블·컬럼·관계·그룹·영역·앞선 물건 ID와 같으면 78, 없는 영역이면 63 — 모두 그 선언 줄(물건 하나)만 버린다.
   * 남은 물건을 ID → 선언 줄 Map으로 돌려준다(차례 = 선언 차례)
   */
  private linkObjects(
    rels: readonly { rel: Relationship }[],
    groups: readonly { group: Group }[],
    areas: readonly SubjectArea[],
  ): Map<string, ObjectRow> {
    const taken = new Set<string>();
    for (const t of this.tables) {
      taken.add(t.id);
      for (const c of t.columns) taken.add(c.id);
    }
    for (const { rel } of rels) taken.add(rel.id);
    for (const { group } of groups) taken.add(group.id);
    for (const area of areas) taken.add(area.id);
    const areaIds = new Set(areas.map((a) => a.id));
    const byId = new Map<string, ObjectRow>();
    for (const row of this.objects) {
      const { id, area } = row.object;
      if (taken.has(id) || byId.has(id)) {
        this.report(row.line, 1, `id "${id}" is already used`, 78, 'element', [id]);
      } else if (area !== undefined && !areaIds.has(area)) {
        this.report(row.line, 1, `unknown subject area "${area}"`, 63, 'element', [area]);
      } else byId.set(id, row);
    }
    return byId;
  }

  /**
   * `@box` 한 줄을 물건 자리로 붙인다. 없는 물건 66, 둘째 자리 줄 67, 수 개수가 종류와 맞지 않으면 79(키 `@box`),
   * 최소 크기 아래면 79(키 `w`·`h`) — 모두 그 줄만 버린다. 버린 줄은 자리를 주지 않으므로 다음 `@box`가 받을 수 있다
   */
  private applyBox(
    item: Extract<MetaItem, { kind: 'box' }>,
    objects: ReadonlyMap<string, ObjectRow>,
  ): void {
    const row = objects.get(item.id);
    if (row === undefined) {
      this.tail(item.line, `unknown canvas object "${item.id}"`, 66, [item.id]);
      return;
    }
    if (row.object.kind === 'line') {
      this.tail(item.line, `canvas object "${item.id}" is a line`, 66, [item.id]);
      return;
    }
    if (row.placed) {
      this.tail(item.line, `duplicate geometry line for canvas object "${item.id}"`, 67, [item.id]);
      return;
    }
    const box = row.object.kind !== 'text';
    const outOfRange = (key: string): void =>
      this.tail(item.line, `canvas object value out of range for "${key}"`, 79, [key]);
    const [x, y, w, h] = item.numbers as [number, number, number, number];
    if (item.numbers.length !== (box ? 4 : 3)) outOfRange('@box');
    else if (w < CANVAS_MIN_WIDTH) outOfRange('w');
    else if (box && h < CANVAS_MIN_HEIGHT) outOfRange('h');
    else {
      Object.assign(row.object, box ? { x, y, w, h } : { x, y, w });
      row.placed = true;
    }
  }

  /**
   * 선 끝 이름을 대상 ID로 바꾼다(M6, design.md §3·D5). 이름은 물건 ID가 먼저, 없으면 테이블 참조다.
   * 대상이 선의 탭에서 보이는 테이블·메모·도형이 아니거나 두 끝이 같으면 68 — 그 선(선언 줄과 `@line` 줄)을 버린다
   */
  private linkLineEnds(
    objects: Map<string, ObjectRow>,
    byRef: ReadonlyMap<string, TableDraft>,
    areas: readonly SubjectArea[],
  ): void {
    for (const [id, row] of objects) {
      const line = row.object;
      if (line.kind !== 'line' || row.ends === undefined) continue;
      const area = line.area === undefined ? undefined : areas.find((a) => a.id === line.area);
      const resolve = (end: RawLineEnd): CanvasLineEnd | string => {
        if (!('name' in end)) return { x: end.x, y: end.y };
        const target = objects.get(end.name)?.object;
        if (target !== undefined) {
          const box = target.kind === 'note' || target.kind === 'shape';
          return box && target.area === line.area ? { ref: target.id } : end.name;
        }
        const table = byRef.get(end.name);
        if (table === undefined) return end.name;
        return area === undefined || area.tableIds.includes(table.id)
          ? { ref: table.id }
          : end.name;
      };
      const from = resolve(row.ends.from);
      const to = resolve(row.ends.to);
      const bad = typeof from === 'string' ? from : typeof to === 'string' ? to : null;
      if (bad !== null) {
        this.report(
          row.ends.line,
          1,
          `line end "${bad}" is not a visible table, note, or shape`,
          68,
          'element',
          [id, bad],
        );
        objects.delete(id);
        continue;
      }
      if (sameLineEnds(from as CanvasLineEnd, to as CanvasLineEnd)) {
        this.report(row.ends.line, 1, 'line ends are the same', 68, 'element', [id]);
        objects.delete(id);
        continue;
      }
      line.from = from as CanvasLineEnd;
      line.to = to as CanvasLineEnd;
    }
  }
}

/** `@line` 끝 하나: `(x y)` 자유 점 또는 이름 */
function readLineEnd(r: LineReader): RawLineEnd {
  if (r.tryChar('(')) {
    const x = r.readNumber();
    const y = r.readNumber();
    r.expectChar(')');
    return { x, y };
  }
  return { name: r.readName('line end') };
}

/** `@apos`로 받은 한 영역의 탭 자리. members는 소속 검사용 tableIds 집합 */
interface AreaPlacement {
  readonly members: ReadonlySet<string>;
  readonly at: Map<string, Position>;
}

/**
 * 모은 탭 자리를 영역에 붙인다. 키 차례는 tableIds 차례이고, 받은 자리가 없는 영역은 positions 키를 두지 않는다.
 * Object.fromEntries는 `__proto__`도 자기 속성으로 만든다
 */
function attachAreaPositions(placed: ReadonlyMap<SubjectArea, AreaPlacement>): void {
  for (const [area, { at }] of placed) {
    if (at.size === 0) continue;
    area.positions = Object.fromEntries(
      area.tableIds.filter((id) => at.has(id)).map((id) => [id, at.get(id) as Position]),
    );
  }
}

// ── @ext 대상 찾기 ───────────────────────────────────────────────────────

interface ExtTargets {
  byRef: ReadonlyMap<string, TableDraft>;
  rels: ReadonlyMap<string, Relationship>;
  groups: ReadonlyMap<string, Group>;
  areas: ReadonlyMap<string, SubjectArea>;
  objects: ReadonlyMap<string, CanvasObject>;
  view: ViewSettings | undefined;
}

interface ExtHolder {
  kind: ObjectKind;
  /** 같은 대상을 두 번 가리키는지 가리는 식별값 */
  key: object | string;
  set: (value: UnknownFields) => void;
}

/** `@ext` 대상을 찾는다. 없으면 null */
function extHolder(target: ExtTarget, targets: ExtTargets): ExtHolder | null {
  const holder = <T extends { extra?: UnknownFields }>(
    kind: ObjectKind,
    object: T | undefined,
  ): ExtHolder | null =>
    object === undefined
      ? null
      : { kind, key: object, set: (value) => void (object.extra = value) };
  const table = 'ref' in target ? targets.byRef.get(target.ref) : undefined;
  switch (target.kind) {
    case 'schema':
      return { kind: 'schema', key: 'schema', set: () => undefined };
    case 'view':
      return holder('view', targets.view);
    case 'viewport':
      return holder('viewport', targets.view?.viewport);
    case 'table':
      return holder('table', table);
    case 'pos':
      return holder('position', table?.position);
    case 'column':
      return holder('column', findColumnByName(table?.columns, target.column));
    case 'ix':
      return holder('index', table?.indexByKey.get(target.key));
    case 'rel':
      return holder('relationship', targets.rels.get(relationshipMatchKey(target.key)));
    case 'group':
      return holder('group', targets.groups.get(target.key));
    case 'area':
      return holder('subjectArea', targets.areas.get(target.key));
    case 'obj':
      return holder('canvasObject', targets.objects.get(target.id));
  }
}

// ── 줄 읽기 함수 ─────────────────────────────────────────────────────────

function readHeader(line: string): void {
  const r = new LineReader(line);
  r.tryWord();
  const version = r.readNumber();
  r.expectEnd();
  if (version !== 1) r.fail(`unsupported erd version ${version}`, 11);
}

function readColumn(r: LineReader): Column {
  const physicalName = r.readName('column name');
  const logicalName = r.peek() === '"' ? r.readString() : undefined;
  const dataType = r.readName('column type');
  const args: number[] = [];
  if (r.tryChar('(')) {
    do args.push(r.readNumber());
    while (r.tryChar(','));
    r.expectChar(')');
    if (args.length > 2) r.fail('a type takes at most two numbers', 36);
  }
  const attrs = r.peek() === '[' ? interpretAttrs(r, readAttrs(r), COLUMN_ATTRS) : new Map();
  r.expectEnd();

  let length: number | undefined;
  let precision = attrs.get('precision') as number | undefined;
  let scale = attrs.get('scale') as number | undefined;
  if (args.length === 1) length = args[0];
  if (args.length === 2) {
    if (precision !== undefined || scale !== undefined) {
      r.fail('precision and scale are given twice', 37);
    }
    [precision, scale] = args;
  }
  const primaryKey = (attrs.get('pk') as boolean | undefined) ?? false;
  const nn = attrs.get('nn') as boolean | undefined;
  return {
    id: '',
    ...optional('logicalName', logicalName),
    physicalName,
    dataType,
    ...optional('length', length),
    ...optional('precision', precision),
    ...optional('scale', scale),
    // NC-02: 표시가 없으면 NULL 허용. pk는 NOT NULL을 포함한다(`nn: false`로 뒤집을 수 있다).
    nullable: nn === undefined ? !primaryKey : !nn,
    primaryKey,
    ...optional('unique', attrs.get('unique') as boolean | undefined),
    ...optional('autoIncrement', attrs.get('auto') as boolean | undefined),
    ...optional('defaultValue', attrs.get('default') as string | undefined),
    ...optional('comment', attrs.get('note') as string | undefined),
  };
}

function readRelLine(line: string, lineNo: number): RelRow {
  const r = new LineReader(line);
  r.tryWord();
  const parentRef = r.readName('parent table');
  const parentColumns = r.peek() === '(' ? readNameList(r, '(', ')') : null;
  r.skipSpaces();
  const symbolAt = r.position;
  const symbol =
    readRelationshipSymbol(r.take(6)) ?? r.fail('unknown relationship symbol', 38, symbolAt);
  const childRef = r.readName('child table');
  const childColumns = r.peek() === '(' ? readNameList(r, '(', ')') : null;
  const name = r.peek() === '"' ? r.readString() : undefined;
  const attrs =
    r.peek() === '[' ? interpretAttrs(r, readAttrs(r, LIST_KEYS), REL_ATTRS) : new Map();
  r.expectEnd();
  const linked = attrs.get('linked') as string[] | undefined;
  if (linked !== undefined && childColumns === null) {
    r.fail('"linked" needs explicit child columns', 39);
  }
  return {
    line: lineNo,
    parentRef,
    parentColumns,
    childRef,
    childColumns,
    parentCardinality: symbol.parent,
    identifying: symbol.identifying,
    childCardinality: symbol.child,
    ...optional('name', name),
    ...optional('linked', linked),
    ...optional('onDelete', attrs.get('on_delete') as string | undefined),
    ...optional('onUpdate', attrs.get('on_update') as string | undefined),
  };
}

function readGroupLine(line: string, lineNo: number): GroupRow {
  const r = new LineReader(line);
  r.tryWord();
  const id = r.readName('group id');
  const name = r.readString();
  const attrs = r.peek() === '[' ? interpretAttrs(r, readAttrs(r), GROUP_ATTRS) : new Map();
  const members = readNameList(r, '{', '}');
  r.expectEnd();
  const group: Group = {
    id,
    name,
    ...optional('color', attrs.get('color') as string | undefined),
    ...optional('fill', attrs.get('fill') as string | undefined),
    ...optional('collapsed', attrs.get('collapsed') as boolean | undefined),
  };
  return { line: lineNo, group, members };
}

function readAreaLine(line: string, lineNo: number): AreaRow {
  const r = new LineReader(line);
  r.tryWord();
  const id = r.readName('subject area id');
  const name = r.readString();
  if (r.peek() === '[') interpretAttrs(r, readAttrs(r), {});
  const members = readNameList(r, '{', '}');
  r.expectEnd();
  return { line: lineNo, id, name, members };
}

// @MX:NOTE: [AUTO] 물건 선언 줄(SPEC-CANVAS-001 design.md §2.3) — `note <id> "<글>" [속성]`, `shape <id> <모양> "<글>" [속성]`,
// `text <id> "<글>" [속성]`. 값 모양이 틀리면 기존 34, 모양은 맞지만 허용 단계 밖이면 79(§2.5 N4). 빈 글·거짓 깃발은 키를 두지 않는다.
// 자리(x·y·w·h)는 0으로 두고 연결 단계의 `@box`가 채운다(못 받으면 69로 버린다)
/** 물건 선언 줄 하나 */
function readObjectLine(line: string, lineNo: number): ObjectRow {
  const r = new LineReader(line);
  const kind = r.tryWord() as CanvasObjectKind;
  const id = r.readName('canvas object id');
  if (kind === 'line') return readLineDeclaration(r, id, lineNo);
  let shape: ShapeKind | undefined;
  if (kind === 'shape') {
    r.skipSpaces();
    const at = r.position;
    const word = r.readName('shape');
    if (!(SHAPE_KINDS as readonly string[]).includes(word)) {
      r.fail('canvas object value out of range for "shape"', 79, at, ['shape']);
    }
    shape = word as ShapeKind;
  }
  const text = r.readString();
  const attrs = r.peek() === '[' ? readAttrs(r) : [];
  const values = interpretAttrs(r, attrs, kind === 'text' ? TEXT_OBJECT_ATTRS : BOX_OBJECT_ATTRS);
  r.expectEnd();

  const outOfRange = (key: string): never =>
    r.fail(
      `canvas object value out of range for "${key}"`,
      79,
      (attrs.find((a) => a.key === key)?.column ?? 1) - 1,
      [key],
    );
  const pick = <T extends string | number>(key: string, allowed: readonly T[]): T | undefined => {
    const value = values.get(key) as T | undefined;
    if (value !== undefined && !allowed.includes(value)) outOfRange(key);
    return value;
  };
  const fontSize = pick<CanvasFontSize>('size', CANVAS_FONT_SIZES);
  const borderWidth = pick<CanvasBorderWidth>('border', CANVAS_BORDER_WIDTHS);
  const align = pick<CanvasAlign>('align', CANVAS_ALIGNS);
  const back = values.get('back') === true;
  const front = values.get('front') === true;
  if (back && front) outOfRange('front');
  const flag = (key: string, field: string): Record<string, true> =>
    values.get(key) === true ? { [field]: true } : {};
  const object: CanvasObject = {
    id,
    kind,
    ...optional('shape', shape),
    ...optional('area', values.get('area') as string | undefined),
    ...(back ? { layer: 'back' as const } : front ? { layer: 'front' as const } : {}),
    ...flag('locked', 'locked'),
    x: 0,
    y: 0,
    w: 0,
    ...optional('text', text === '' ? undefined : text),
    ...optional('fill', values.get('fill') as string | undefined),
    ...optional('color', values.get('color') as string | undefined),
    ...optional('borderWidth', borderWidth),
    ...flag('dashed', 'dashed'),
    ...optional('fontSize', fontSize),
    ...optional('textColor', values.get('textcolor') as string | undefined),
    ...flag('bold', 'bold'),
    ...flag('italic', 'italic'),
    ...optional('align', align),
  };
  return { line: lineNo, object, placed: false };
}

/** 선 선언 줄 `line <id> [속성]`(M6). 끝은 `@line`이 채운다(그 전에는 자리 없는 두 점) */
function readLineDeclaration(r: LineReader, id: string, lineNo: number): ObjectRow {
  const attrs = r.peek() === '[' ? readAttrs(r) : [];
  const values = interpretAttrs(r, attrs, LINE_OBJECT_ATTRS);
  r.expectEnd();
  const outOfRange = (key: string): never =>
    r.fail(
      `canvas object value out of range for "${key}"`,
      79,
      (attrs.find((a) => a.key === key)?.column ?? 1) - 1,
      [key],
    );
  const pick = <T extends string | number>(key: string, allowed: readonly T[]): T | undefined => {
    const value = values.get(key) as T | undefined;
    if (value !== undefined && !allowed.includes(value)) outOfRange(key);
    return value;
  };
  const borderWidth = pick<CanvasBorderWidth>('border', CANVAS_BORDER_WIDTHS);
  const arrow = pick<CanvasArrow>('arrow', CANVAS_ARROWS);
  const rawRoute = values.get('route') as string | undefined;
  const route =
    rawRoute !== undefined && (CANVAS_ROUTES as readonly string[]).includes(rawRoute)
      ? rawRoute
      : undefined;
  const back = values.get('back') === true;
  const front = values.get('front') === true;
  if (back && front) outOfRange('front');
  const object: CanvasLineObject = {
    id,
    kind: 'line',
    ...optional('area', values.get('area') as string | undefined),
    ...(back ? { layer: 'back' as const } : front ? { layer: 'front' as const } : {}),
    ...(values.get('locked') === true ? { locked: true } : {}),
    from: { x: 0, y: 0 },
    to: { x: 0, y: 0 },
    ...optional('color', values.get('color') as string | undefined),
    ...optional('borderWidth', borderWidth),
    ...(values.get('dashed') === true ? { dashed: true } : {}),
    ...optional('arrow', arrow),
    ...optional('route', route as CanvasLineRoute | undefined),
  };
  if (rawRoute !== undefined && route === undefined) {
    const column = attrs.find((a) => a.key === 'route')?.column ?? 1;
    return { line: lineNo, object, placed: false, badRoute: { column, value: rawRoute } };
  }
  return { line: lineNo, object, placed: false };
}

/** `@id rel <키> <ID>`, `@id ix <테이블>.<인덱스> <ID>`, `@id <테이블> <ID|-> [컬럼ID|- …]` */
function readIdLine(r: LineReader, lineNo: number): MetaItem {
  const start = r.position;
  const word = r.peek() === '`' ? null : r.tryWord();
  if (word === 'rel') {
    const key = readRelationshipKey(r);
    const id = r.readName('relationship id');
    r.expectEnd();
    return { kind: 'idRel', line: lineNo, key, id };
  }
  if (word === 'ix') {
    const ref = r.readName('table name');
    r.expectChar('.');
    const key = readIndexKey(r);
    const id = r.readName('index id');
    r.expectEnd();
    return { kind: 'idIndex', line: lineNo, ref, key, id };
  }
  r.position = start;
  const ref = r.readName('table name');
  const tableId = readIdOrDefault(r);
  const columnIds: (string | null)[] = [];
  while (!r.atEnd()) columnIds.push(readIdOrDefault(r));
  return { kind: 'idTable', line: lineNo, ref, tableId, columnIds };
}

/** `-`는 기본 규칙, 그 밖에는 ID 이름 */
function readIdOrDefault(r: LineReader): string | null {
  if (r.peek() === '-') {
    const at = r.position;
    r.position = at + 1;
    const next = r.peekRaw();
    if (next === '' || next === ' ' || next === '\t') return null;
    r.position = at;
  }
  return r.readName('id');
}

function readIndexKey(r: LineReader): string {
  const name = r.readName('index name');
  return occurrenceKey(name, readOccurrence(r));
}

function occurrenceKey(name: string, occurrence: number): string {
  return JSON.stringify([name, occurrence]);
}

function readView(r: LineReader): ViewSettings {
  const seen = new Set<string>();
  let names: NameDisplay | undefined;
  let notation: Notation | undefined;
  // fields= 없음(undefined)과 fields=()(빈 배열)을 구분한다(SPEC-ENGINE-001 M6c)
  let visibleFields: string[] | undefined;
  let viewport: ViewSettings['viewport'];
  let subjectAreaId: string | undefined;
  // shadow= 없음(undefined)과 shadow=off(false)를 구분한다(SPEC-ENGINE-001 T-080)
  let tableShadow: boolean | undefined;
  while (!r.atEnd()) {
    const at = r.position;
    const key = r.tryWord();
    if (key === null) r.fail('expected a view setting', 72);
    if (seen.has(key)) r.fail(`duplicate view setting "${key}"`, 62, at, [key]);
    seen.add(key);
    r.expectChar('=');
    switch (key) {
      case 'names':
        names = oneOf(r, NAME_DISPLAYS);
        break;
      case 'notation':
        notation = oneOf(r, NOTATIONS);
        break;
      case 'fields':
        visibleFields = readNameList(r, '(', ')');
        break;
      case 'viewport': {
        r.expectChar('(');
        const x = r.readNumber();
        r.expectChar(',');
        const y = r.readNumber();
        r.expectChar(',');
        const zoom = r.readNumber();
        r.expectChar(')');
        viewport = { x, y, zoom };
        break;
      }
      case 'area':
        subjectAreaId = r.readName('subject area id');
        break;
      case 'shadow':
        tableShadow = oneOf(r, SHADOW_VALUES) === 'on';
        break;
      default:
        r.fail(`unknown view setting "${key}"`, 73, at, [key]);
    }
  }
  if (names === undefined || notation === undefined) r.fail('@view needs names= and notation=', 74);
  return {
    names,
    notation,
    ...optional('visibleFields', visibleFields),
    ...optional('viewport', viewport),
    ...optional('subjectAreaId', subjectAreaId),
    ...optional('tableShadow', tableShadow),
  };
}

function oneOf<T extends string>(r: LineReader, values: readonly T[]): T {
  const at = r.position;
  const word = r.tryWord();
  if (word === null || !(values as readonly string[]).includes(word)) {
    r.fail(`expected one of ${values.join(', ')}`, 75, at, [values.join(' ')]);
  }
  return word as T;
}

function readExtTarget(r: LineReader): ExtTarget {
  const start = r.position;
  const word = r.peek() === '`' ? null : r.tryWord();
  switch (word) {
    case 'schema':
    case 'view':
    case 'viewport':
      return { kind: word };
    case 'pos':
      return { kind: 'pos', ref: r.readName('table name') };
    case 'ix': {
      const ref = r.readName('table name');
      r.expectChar('.');
      return { kind: 'ix', ref, key: readIndexKey(r) };
    }
    case 'rel':
      return { kind: 'rel', key: readRelationshipKey(r) };
    case 'group':
    case 'area': {
      const id = r.readName(`${word} id`);
      return { kind: word, key: occurrenceKey(id, readOccurrence(r)) };
    }
    // @MX:NOTE: [AUTO] `obj`는 예약어가 아니다(SPEC-CANVAS-001 design.md §2.3.1 D3). 바로 다음 글자가 `.`이면 테이블 `obj`의 컬럼,
    // 공백 뒤 이름 첫 글자(영문·숫자·`_`·백틱)면 물건 ID, 그 밖(`{` 등)이면 테이블 `obj`다. 그래서 기존 문서 출력이 그대로다
    case 'obj': {
      if (r.peekRaw() === '.') {
        r.position = start;
        return { kind: 'column', ...readColumnRef(r) };
      }
      if (/^[A-Za-z0-9_`]$/.test(r.peek())) {
        return { kind: 'obj', id: r.readName('canvas object id') };
      }
      return { kind: 'table', ref: 'obj' };
    }
    default: {
      r.position = start;
      const ref = r.readName('table name');
      if (r.peekRaw() !== '.') return { kind: 'table', ref };
      r.position = start;
      return { kind: 'column', ...readColumnRef(r) };
    }
  }
}

/** 줄의 나머지를 JSON 객체로 읽는다. JSON.parse는 `__proto__`도 보통 자기 속성으로 만든다. */
function readJsonObject(r: LineReader): Record<string, JsonValue> {
  r.skipSpaces();
  const at = r.position;
  let value: unknown;
  try {
    value = JSON.parse(r.rest());
  } catch {
    return r.fail('invalid JSON', 76, at);
  }
  if (!isPlainObject(value)) r.fail('expected a JSON object', 77, at);
  return value as Record<string, JsonValue>;
}

// ── 관계 연결 ───────────────────────────────────────────────────────────

function linkRelationship(
  row: RelRow,
  byRef: ReadonlyMap<string, TableDraft>,
  previous: readonly Relationship[],
): { rel: Relationship; key: Omit<RelationshipKey, 'occurrence'> } | null {
  // 관계 하나를 버리는 오류(열 1). 잃은 범위 element는 감싼 attempt()가 단다.
  const fail = (message: string, code: number, detail?: readonly string[]): never => {
    throw new LineError(1, message, code, detail);
  };
  const parent =
    byRef.get(row.parentRef) ?? fail(`unknown table "${row.parentRef}"`, 40, [row.parentRef]);
  const child =
    byRef.get(row.childRef) ?? fail(`unknown table "${row.childRef}"`, 40, [row.childRef]);
  const resolve = (t: TableDraft, names: readonly string[]): Column[] =>
    names.map(
      (n) =>
        t.columns.find((c) => c.physicalName === n) ??
        fail(`unknown column "${n}" in table "${t.ref}"`, 41, [n, t.ref]),
    );

  // 컬럼 쌍 없는 관계: 다대다이거나, 두 끝에 빈 괄호를 적었다(`rel A() ||--o{ B()`)
  const bare =
    isManyEnd(row.parentCardinality) ||
    (row.parentColumns?.length === 0 && row.childColumns?.length === 0);
  if (bare && (row.parentColumns?.length || row.childColumns?.length)) {
    fail('a relationship with a many parent end takes no columns', 81);
  }
  const parentColumns = bare
    ? []
    : row.parentColumns === null
      ? parent.columns.filter((c) => c.primaryKey)
      : resolve(parent, row.parentColumns);
  if (!bare && parentColumns.length === 0) {
    fail(`table "${parent.ref}" has no primary key column`, 47, [parent.ref]);
  }

  let childColumnIds: string[];
  let owned: string[] | undefined;
  if (bare) childColumnIds = [];
  else if (row.childColumns === null) {
    // NC-03: 자식 컬럼을 생략하면 관계 만들기 규칙을 적용한다(REQ-CORE-009, design.md §4.6). 통합은 뿌리 키 규칙을 따른다(SPEC-REL-001 REQ-REL-001)
    const result = applyCreateRelationshipRule({
      parentColumns,
      child,
      selfReference: parent === child,
      parentTableName: parent.physicalName,
      parentTableLogicalName: parent.logicalName,
      identifying: row.identifying,
      parentCardinality: row.parentCardinality,
      context: { relationships: previous, parentTableId: parent.id },
    });
    childColumnIds = result.childColumnIds;
    owned = result.ownedChildColumnIds;
  } else {
    const childColumns = resolve(child, row.childColumns);
    childColumnIds = childColumns.map((c) => c.id);
    if (row.linked !== undefined) {
      const linked = new Set(row.linked);
      const stray = row.linked.find((n) => !row.childColumns?.includes(n));
      if (stray !== undefined) fail(`linked column "${stray}" is not a child column`, 48, [stray]);
      owned = childColumns.filter((c) => !linked.has(c.physicalName)).map((c) => c.id);
    }
  }

  const columnNames = (t: TableDraft, ids: readonly string[]): string[] =>
    ids.map((id) => (t.columns.find((c) => c.id === id) as Column).physicalName);
  const rel: Relationship = {
    id: '',
    ...optional('name', row.name),
    parentTableId: parent.id,
    parentColumnIds: parentColumns.map((c) => c.id),
    childTableId: child.id,
    childColumnIds,
    ...optional('ownedChildColumnIds', owned),
    identifying: row.identifying,
    parentCardinality: row.parentCardinality,
    childCardinality: row.childCardinality,
    ...optional('onDelete', row.onDelete),
    ...optional('onUpdate', row.onUpdate),
  };
  return {
    rel,
    key: {
      parentRef: parent.ref,
      parentColumns: parentColumns.map((c) => c.physicalName),
      childRef: child.ref,
      childColumns: columnNames(child, childColumnIds),
    },
  };
}

/** 값이 있을 때만 키를 둔다(exactOptionalPropertyTypes: 선택 필드에 undefined를 넣지 않는다). */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}
