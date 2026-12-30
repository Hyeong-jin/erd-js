// erd check 안 검사(SPEC-AGENT-002 design.md §3, D1~D3, REQ-AG2-004·005·007).
// core validateSchema가 아니라 CLI 안에서만 돈다: 진단 묶음 고정 파일, 편집기, VS Code 진단은 바뀌지 않는다(D1).
// 결과는 core 검사 결과(LoadFinding)와 같은 모양이라 read.ts가 같은 줄 찾기·진단 맞추기(findingEntry)를 쓴다.
// 심각도는 늘 warning, `elementKind`는 기존 값(table·column)만 쓴다(D2, JSON v1 계약).
// M3은 겹침 검사(TABLE_OVERLAP·CANVAS_OBJECT_OVER_TABLE·GROUP_OVER_TABLE)를 더한다(design.md §5, REQ-AG2-008~011).
import { unsupportedDefault } from '@erd-js/core/dialects';
import { foldedAs, forEachOverlap, sizeViewOf, type SizeView } from '@erd-js/core/layout';
import { DATABASES, isDatabaseId } from '@erd-js/core/model';
import type {
  CanvasBoxObject,
  DatabaseId,
  LoadFinding,
  Position,
  Schema,
  SubjectArea,
  Table,
} from '@erd-js/core/model';
import type { LineAnchor } from './locate.js';
import { obstaclesOf, ownPosition, tabObjects, tabPosition, tableSize, type Rect } from './tabs.js';

/** CLI 검사 코드(design.md §0 D3). 코드를 더하면 hints.ts 항목과 README 코드 표 행도 같은 마일스톤에 더한다(REQ-AG2-007) */
export type LintCode =
  | 'DEFAULT_UNQUOTED'
  | 'DEFAULT_UNSUPPORTED'
  | 'TABLE_OVERLAP'
  | 'CANVAS_OBJECT_OVER_TABLE'
  | 'GROUP_OVER_TABLE'
  | 'OVERLAP_LIMIT';

/**
 * CLI 검사 결과 하나. core LoadFinding과 같은 모양이고 코드만 CLI 코드다.
 * `anchor`는 줄 찾기(locate.ts)만 읽는 자리 줄 표시다(겹침 진단: `@pos`·`@apos`·`@box` 줄). JSON 출력에는 나가지 않는다
 */
export interface LintFinding extends Omit<LoadFinding, 'code' | 'severity'> {
  readonly code: LintCode;
  readonly severity: 'warning';
  readonly anchor?: LineAnchor;
}

// @MX:NOTE: [AUTO] 따옴표 없는 기본값 판정(design.md §3.1). 낱말 하나(글자로 시작, 글자·숫자·_)만 보고,
// 숫자·따옴표·괄호·공백·연산자가 든 값은 보지 않는다. 아래 키워드는 SQL이 이름이 아닌 값으로 읽으므로 뺀다.
const BARE_WORD = /^\p{L}[\p{L}\p{N}_]*$/u;
const SQL_KEYWORDS = new Set([
  'TRUE',
  'FALSE',
  'NULL',
  'CURRENT_TIMESTAMP',
  'CURRENT_DATE',
  'CURRENT_TIME',
  'LOCALTIMESTAMP',
  'LOCALTIME',
  'CURRENT_USER',
  'SESSION_USER',
  'SYSTEM_USER',
  'USER',
  'SYSDATE',
  'SYSTIMESTAMP',
  'DEFAULT',
]);

/** 따옴표 없는 낱말 기본값이면 앞뒤 공백을 지운 그 낱말, 아니면 null */
export function bareDefault(value: string): string | null {
  const v = value.trim();
  return BARE_WORD.test(v) && !SQL_KEYWORDS.has(v.toUpperCase()) ? v : null;
}

const UNQUOTED_MESSAGE = /^default value (.+) is a bare word;/;
const UNSUPPORTED_MESSAGE = /^default value (.+) is not supported by (\w+) and/;

/** DEFAULT_UNQUOTED 힌트(design.md §3.1). 값은 진단 메시지에서 읽는다(details는 기존 네 키뿐, D2) */
export function unquotedHint(message: string): string {
  const v = UNQUOTED_MESSAGE.exec(message)?.[1] ?? '<text>';
  return `Put SQL quotes inside the double quotes for text: [default: "'${v}'"]. Numbers, true/false, null and SQL keywords or function calls stay unquoted.`;
}

/** DEFAULT_UNSUPPORTED 힌트(design.md §3.2): 그 DB가 받는 값을 쓰라는 문장과 남는 기본값 표의 그 줄 */
export function unsupportedHint(message: string): string {
  const match = UNSUPPORTED_MESSAGE.exec(message);
  const v = match?.[1] ?? '';
  const db = match?.[2] ?? 'the target database';
  const accepted = DATABASES.filter((d) => !unsupportedDefault(v, d));
  const where = accepted.length === 0 ? '' : ` ${v} works only on ${accepted.join(', ')}.`;
  return `Use a default value that ${db} accepts (for the current time CURRENT_TIMESTAMP, for a UUID the UUID function of ${db}), or leave the default out.${where}`;
}

function defaultFindings(schema: Schema): LintFinding[] {
  const target: DatabaseId | null = isDatabaseId(schema.target) ? schema.target : null;
  const out: LintFinding[] = [];
  for (const table of schema.tables) {
    for (const column of table.columns) {
      const value = column.defaultValue;
      if (value === undefined) continue;
      const at = { elementKind: 'column', elementId: column.id, tableId: table.id } as const;
      const bare = bareDefault(value);
      if (bare !== null) {
        out.push({
          code: 'DEFAULT_UNQUOTED',
          severity: 'warning',
          ...at,
          relatedIds: [],
          message: `default value ${bare} is a bare word; DDL reads it as a name, not as text`,
        });
      }
      // 대상 DB가 없으면 보지 않는다(D9). 바꾸기 표가 바꾸는 값은 경고하지 않는다(REQ-AG2-005)
      if (target !== null && unsupportedDefault(value, target)) {
        out.push({
          code: 'DEFAULT_UNSUPPORTED',
          severity: 'warning',
          ...at,
          relatedIds: [],
          message: `default value ${value.trim()} is not supported by ${target} and export keeps it as written`,
        });
      }
    }
  }
  return out;
}

// ── 겹침 검사(design.md §5) ──

// 테이블 크기·물건 사각형·탭 자리는 erd layout --fix-overlaps와 같은 도우미(tabs.ts)를 쓴다

/** 테이블 사각형(공유 표 크기 모듈, 스키마 보기 설정 view = sizeViewOf(schema)) */
function tableRect(table: Table, at: Position, view: SizeView): Rect {
  const { width, height } = tableSize(table, view);
  return { x: at.x, y: at.y, w: width, h: height };
}

/** 한 탭에서 자리를 적은 테이블 하나 */
interface Placed {
  readonly table: Table;
  readonly rect: Rect;
  readonly anchor: LineAnchor;
}

/** 탭 하나: 전체(area 없음) 또는 주제 영역 */
interface Tab {
  readonly area: SubjectArea | undefined;
  readonly label: string;
  readonly placed: readonly Placed[];
}

/** 탭마다 자리를 적은 테이블(design.md §5.1). 접힌 그룹의 소속과 그 탭에서 자리가 없는 테이블은 건너뛴다 */
function tabsOf(schema: Schema): Tab[] {
  const shownIn = (area: SubjectArea | undefined): Table[] => {
    const collapsedGroups = new Set(
      schema.groups.filter((g) => foldedAs('group', g, area).collapsed === true).map((g) => g.id),
    );
    return schema.tables
      .filter((t) => t.groupId === undefined || !collapsedGroups.has(t.groupId))
      .map((t) => foldedAs('table', t, area));
  };
  const view = sizeViewOf(schema);
  const main: Placed[] = [];
  for (const table of shownIn(undefined)) {
    if (table.position === undefined) continue;
    main.push({
      table,
      rect: tableRect(table, table.position, view),
      anchor: { kind: 'pos', table: table.id },
    });
  }
  const tabs: Tab[] = [{ area: undefined, label: 'on the main canvas', placed: main }];
  for (const area of schema.subjectAreas) {
    const members = new Set(area.tableIds);
    const placed: Placed[] = [];
    // A·B 차례는 schema.tables 차례다(design.md §5.3). 탭 자리는 자기 속성만 읽는다(area-position.ts와 같은 규칙)
    for (const table of shownIn(area)) {
      if (!members.has(table.id)) continue;
      const at = tabPosition(table, area);
      if (at === undefined) continue;
      const anchor: LineAnchor =
        ownPosition(area.positions, table.id) !== undefined
          ? { kind: 'apos', area: area.id, table: table.id }
          : { kind: 'pos', table: table.id };
      placed.push({ table, rect: tableRect(table, at, view), anchor });
    }
    tabs.push({ area, label: `in subject area "${area.id}"`, placed });
  }
  return tabs;
}

/** 겹침 진단 하나(design.md §5.3): 늘 warning, elementKind table(D2) */
function overlapFinding(
  code: LintCode,
  table: Table,
  relatedIds: readonly string[],
  message: string,
  anchor: LineAnchor,
): LintFinding {
  return {
    code,
    severity: 'warning',
    elementKind: 'table',
    elementId: table.id,
    tableId: table.id,
    relatedIds,
    message,
    anchor,
  };
}

type OverlapCode = 'TABLE_OVERLAP' | 'CANVAS_OBJECT_OVER_TABLE' | 'GROUP_OVER_TABLE';

// @MX:NOTE: [AUTO] 겹침 경고 상한(SPEC-LAYOUT-001 결정 L8, design.md §7). 한 탭에서 코드마다 생성 차례 앞 20개만 내고,
// 21번째부터는 진단 객체·메시지를 만들지 않고 수만 센다. 자르기는 정렬(read.ts sortEntries) 전이다.
// 넘친 코드·탭마다 OVERLAP_LIMIT 하나: 줄·elementId는 처음 빠진(21번째) 경고의 것이다
const OVERLAP_LIMIT = 20;
const OVERLAP_CODES: readonly OverlapCode[] = [
  'TABLE_OVERLAP',
  'CANVAS_OBJECT_OVER_TABLE',
  'GROUP_OVER_TABLE',
];

/** 한 탭·코드의 셈: 만든 수와 처음 빠진 경고의 테이블·자리 줄 */
interface OverlapCount {
  count: number;
  dropped: { readonly table: Table; readonly anchor: LineAnchor } | null;
}

function overlapFindings(schema: Schema): LintFinding[] {
  const out: LintFinding[] = [];
  const firstIndex = new Map<string, number>();
  schema.groups.forEach((g, i) => {
    if (!firstIndex.has(g.id)) firstIndex.set(g.id, i);
  });
  const firstGroup = (id: string | undefined): number =>
    id === undefined ? -1 : (firstIndex.get(id) ?? -1);
  for (const tab of tabsOf(schema)) {
    const { area, placed, label } = tab;
    const counts = new Map<OverlapCode, OverlapCount>(
      OVERLAP_CODES.map((code) => [code, { count: 0, dropped: null }]),
    );
    // 상한 안이면 진단을 만들고, 넘으면 수만 센다(메시지는 상한 안에서만 만든다)
    const emit = (
      code: OverlapCode,
      table: Table,
      related: string,
      message: () => string,
      anchor: LineAnchor,
    ): void => {
      const seen = counts.get(code) as OverlapCount;
      seen.count++;
      if (seen.count <= OVERLAP_LIMIT) {
        out.push(overlapFinding(code, table, [related], message(), anchor));
      } else if (seen.dropped === null) seen.dropped = { table, anchor };
    };
    // 겹친 쌍은 core 겹침 판정 하나(forEachOverlap)가 정한 차례로 온다: 표 쌍 → 메모·도형·글자 → 그룹 상자.
    // 접힌 그룹 소속과 자리 없는 테이블은 tabsOf가 이미 뺐다. 그룹 번호는 그 ID의 첫 그룹이다(같은 ID 그룹은 아래에서 하나씩 다시 낸다)
    const objects = tabObjects(schema, tab.area);
    const groupHits = new Map<number, number[]>();
    forEachOverlap(
      Float64Array.from(placed.flatMap((p) => [p.rect.x, p.rect.y])),
      placed.map((p) => p.rect.w),
      placed.map((p) => p.rect.h),
      placed.map((p) => firstGroup(p.table.groupId)),
      obstaclesOf(objects),
      (kind, i, j) => {
        const p = placed[j] as Placed;
        if (kind === 'table') {
          // 테이블 쌍마다 하나(REQ-AG2-008). 앞이 A, 뒤가 B이고 줄은 B의 자리 줄이다
          const a = placed[i] as Placed;
          if (a.table.id === p.table.id) return;
          const message = () => `table "${p.table.id}" overlaps table "${a.table.id}" ${label}`;
          emit('TABLE_OVERLAP', p.table, a.table.id, message, p.anchor);
        } else if (kind === 'object') {
          // 메모·도형·글자(선은 보지 않음, REQ-AG2-009). 뒤 층 물건이 테이블을 통째로 감싸면 영역 바탕이라 내지 않는다(D8)
          const o = objects[i] as CanvasBoxObject;
          const message = () => `${o.kind} "${o.id}" covers table "${p.table.id}" ${label}`;
          emit('CANVAS_OBJECT_OVER_TABLE', p.table, o.id, message, { kind: 'box', object: o.id });
        } else groupHits.set(i, [...(groupHits.get(i) ?? []), j]);
      },
    );
    // 펼친 그룹 상자(그 탭에서 자리를 적은 소속으로 셈)가 소속 아닌 테이블을 덮으면(REQ-AG2-010). 그룹 차례는 schema.groups 차례다
    for (const group of schema.groups) {
      if (foldedAs('group', group, area).collapsed === true) continue;
      for (const j of groupHits.get(firstGroup(group.id)) ?? []) {
        const p = placed[j] as Placed;
        const message = () =>
          `group "${group.id}" box covers table "${p.table.id}" that is not in the group ${label}`;
        emit('GROUP_OVER_TABLE', p.table, group.id, message, p.anchor);
      }
    }
    // 넘친 코드·탭마다 요약 하나(design.md §7.2, plan.md §I 메시지 꼴). N이 1이어도 같은 꼴
    for (const code of OVERLAP_CODES) {
      const { count, dropped } = counts.get(code) as OverlapCount;
      if (dropped === null) continue;
      const message = `${count - OVERLAP_LIMIT} more ${code} warnings ${label} are not listed (limit ${OVERLAP_LIMIT} per code and tab)`;
      out.push(overlapFinding('OVERLAP_LIMIT', dropped.table, [], message, dropped.anchor));
    }
  }
  return out;
}

/** 스키마 하나에 CLI 검사를 모두 돌린다. 예외를 던지지 않는다 */
export function lint(schema: Schema): LintFinding[] {
  return [...defaultFindings(schema), ...overlapFindings(schema)];
}
