// 붙여넣기 (REQ-CORE-021, plan.md §D.2, design.md §8 1·3·5단계). 붙일 내용을 명령 하나(batch)로 만든다.
// 클립보드 모듈은 모델을 직접 바꾸지 않는다(design.md §1). pasteClipboard도 저장소의 execute 하나로만 바꾼다 → 실행 취소 한 번.
import { TABLE_SCOPED_NAMES } from '../dialects/index.js';
import { isDatabaseId } from '../model/data-types.js';
import type { ChangeEvent, Command, CommandResult, Store } from '../model/commands/types.js';
import { insertIntoAreaCommand } from '../editor/area-membership.js';
import { elementIds, isLineObject } from '../model/canvas-objects.js';
import { freeNumber } from '../model/new-names.js';
import type {
  CanvasLineEnd,
  CanvasObject,
  Index,
  Relationship,
  Schema,
  Table,
} from '../model/types.js';
import { activeArea } from '../render/area-position.js';
import { errorMessage, readClipboardFragment } from './fragment.js';
import type { ClipboardInput, FragmentContent, PasteFailure, PastePoint } from './fragment.js';

/** 같은 조각을 같은 위치에 반복해 붙일 때 비켜 놓는 거리 (design.md §8) */
const REPEAT_OFFSET = 20;

/** 직전 붙여넣기 기록. 호스트(엔진)가 들고 있다가 다음 붙여넣기의 `previous`로 넘긴다 */
export interface PasteMemo {
  /** 조각 원문 */
  readonly key: string;
  /** 요청한 붙일 위치 */
  readonly at: PastePoint;
  /** 실제로 기준점을 놓은 위치(비켜 놓은 뒤) */
  readonly placedAt: PastePoint;
}

export interface PasteOptions {
  /** 기준점을 놓을 위치(마우스 위치나 화면 가운데, SPEC-ENGINE-001이 넘김). 없으면 조각의 기준점 그대로 */
  readonly at?: PastePoint;
  /** 직전 붙여넣기 기록. 조각 원문과 붙일 위치가 모두 같으면 기준점을 (+20, +20) 옮긴다 */
  readonly previous?: PasteMemo | null;
  // @MX:NOTE: [AUTO] 더한 명령은 붙여넣기와 같은 `batch`에 든다: 되돌리기 한 번에 함께 사라지고, 하나라도 거부되면 아무것도 적용하지 않는다.
  // 던지면 붙여넣기 전체를 REJECTED로 돌려주고 저장소는 그대로다(SPEC-PLUGIN-001 REQ-PLG-014, design.md §5.3·§6.1)
  /** 붙여넣기 명령 뒤 같은 `batch`에 더할 명령(플러그인 붙여넣기 훅). 저장소에 실행하기 전 스키마로 부른다 */
  readonly extend?: (fragment: FragmentContent, plan: PastePlan) => readonly Command[];
}

export interface PastePlan {
  /** 저장소에 실행할 명령 하나(batch: addTable … + insertRelationship …) */
  readonly command: Command;
  /** 새 테이블 ID(조각 순서) */
  readonly tableIds: readonly string[];
  /** 새 캔버스 물건 ID(조각 순서) */
  readonly objectIds: readonly string[];
  readonly memo: PasteMemo;
}

export type PasteResult =
  | {
      readonly ok: true;
      /** 붙여넣기 변경 이벤트. 조각에 테이블이 없으면 null */
      readonly event: ChangeEvent | null;
      readonly tableIds: readonly string[];
      /** 새 캔버스 물건 ID(조각 순서) */
      readonly objectIds?: readonly string[];
      readonly memo: PasteMemo;
    }
  | { readonly ok: false; readonly reason: PasteFailure };

// @MX:NOTE: [AUTO] 새 이름·새 ID 규칙(plan.md §D.2, design.md §8) —
// 물리명: 대상 문서(와 먼저 붙인 조각 테이블)에 있으면 `_2`, `_3` … 중 비어 있는 가장 작은 번호. 논리명은 그대로.
// ID: 모든 테이블·컬럼·인덱스·관계가 새 ID를 받는다. 기본 규칙(design.md §4.3: 테이블 = 물리명, 컬럼 = 테이블ID.물리명,
// 인덱스 = 테이블ID:ix:이름, 관계 = 부모(컬럼…)-자식(컬럼…))으로 만들고, 대상 문서의 같은 종류 ID와 겹치면 `#2`, `#3` …을 붙인다.
// 그래서 대상에 없는 이름의 테이블은 원본과 같은 ID가 될 수 있다(대상 문서 기준으로 새 ID). erd 블록에 `@id` 줄이 늘지 않는다.
// 관계 제약 이름(SPEC-REL-001 REQ-REL-024): 대상 문서(와 먼저 붙인 관계)의 범위 안에 같은 이름(대소문자 무시)이 있으면 `_2`, `_3` … 중
// 비어 있는 가장 작은 번호. 범위는 대상 문서의 대상 DB로 정한다(postgresql·sqlite는 자식 테이블, 그 밖과 지정 안 함은 스키마 전체, design.md §5).
/** 조각을 대상 스키마에 붙일 명령을 만든다. 대상 스키마는 바꾸지 않는다 */
export function planPaste(
  target: Schema,
  fragment: FragmentContent,
  options: PasteOptions = {},
): PastePlan {
  const at = options.at ?? fragment.anchor;
  const previous = options.previous ?? null;
  const placedAt =
    previous !== null && previous.key === fragment.key && samePoint(previous.at, at)
      ? { x: previous.placedAt.x + REPEAT_OFFSET, y: previous.placedAt.y + REPEAT_OFFSET }
      : { x: at.x, y: at.y };

  const names = new Set(target.tables.map((t) => t.physicalName));
  const takenTables = new Set(target.tables.map((t) => t.id));
  const takenColumns = new Set(target.tables.flatMap((t) => t.columns.map((c) => c.id)));
  const takenIndexes = new Set(target.tables.flatMap((t) => (t.indexes ?? []).map((ix) => ix.id)));
  const takenRelationships = new Set(target.relationships.map((r) => r.id));
  const db = isDatabaseId(target.target) ? target.target : null;
  const scoped = db !== null && TABLE_SCOPED_NAMES.includes(db);
  const nameKey = (childTableId: string, name: string): string =>
    `${scoped ? childTableId : ''}\u0000${name.toLowerCase()}`;
  const takenNames = new Set(
    target.relationships.flatMap((r) =>
      r.constraintName === undefined ? [] : [nameKey(r.childTableId, r.constraintName)],
    ),
  );

  const tableIds = new Map<string, string>();
  const columnIds = new Map<string, string>();
  const commands: Command[] = [];
  const pastedTables: Table[] = [];

  for (const table of fragment.schema.tables) {
    const physicalName = freeName(table.physicalName, names);
    const id = claim(physicalName, takenTables);
    tableIds.set(table.id, id);
    const columns = table.columns.map((column) => {
      const columnId = claim(`${id}.${column.physicalName}`, takenColumns);
      columnIds.set(columnKey(table.id, column.id), columnId);
      return { ...column, id: columnId };
    });
    const pasted: Table = { ...table, id, physicalName, columns };
    if (table.indexes !== undefined) {
      pasted.indexes = table.indexes.map((index): Index => ({
        ...index,
        id: claim(`${id}:ix:${index.name}`, takenIndexes),
        columnIds: index.columnIds.map((c) => columnIds.get(columnKey(table.id, c)) ?? c),
      }));
    }
    if (table.position !== undefined) {
      pasted.position = {
        ...table.position,
        x: placedAt.x + (table.position.x - fragment.anchor.x),
        y: placedAt.y + (table.position.y - fragment.anchor.y),
      };
    }
    commands.push({ type: 'addTable', table: pasted });
    pastedTables.push(pasted);
  }

  for (const rel of fragment.schema.relationships) {
    const parentTableId = tableIds.get(rel.parentTableId) as string;
    const childTableId = tableIds.get(rel.childTableId) as string;
    const parentColumnIds = rel.parentColumnIds.map((c) =>
      mapColumn(columnIds, rel.parentTableId, c),
    );
    const childColumnIds = rel.childColumnIds.map((c) => mapColumn(columnIds, rel.childTableId, c));
    const relationship: Relationship = {
      ...rel,
      id: claim(
        `${parentTableId}(${parentColumnIds.join(',')})-${childTableId}(${childColumnIds.join(',')})`,
        takenRelationships,
      ),
      parentTableId,
      parentColumnIds,
      childTableId,
      childColumnIds,
    };
    if (rel.ownedChildColumnIds !== undefined) {
      relationship.ownedChildColumnIds = rel.ownedChildColumnIds.map((c) =>
        mapColumn(columnIds, rel.childTableId, c),
      );
    }
    if (rel.constraintName !== undefined) {
      let name = rel.constraintName;
      for (let n = 2; takenNames.has(nameKey(childTableId, name)); n++) {
        name = `${rel.constraintName}_${n}`;
      }
      takenNames.add(nameKey(childTableId, name));
      relationship.constraintName = name;
    }
    commands.push({ type: 'insertRelationship', relationship });
  }

  // 영역 탭에 붙이면 새 테이블은 그 영역 소속이 되고 탭 자리 = 붙인 바탕 자리(넣기 규칙, 같은 batch라 한 단계,
  // SPEC-AREA-001 REQ-AREA-009)
  const area = activeArea(target);

  // 캔버스 물건(SPEC-CANVAS-001 REQ-CAN-022): 새 ID `<종류>_N`(모든 요소 ID를 피한 가장 작은 N), 테이블과 같은 기준점 이동, 지금 탭 소속.
  // M6 선: 끝 대상 ID를 objectIds·tableIds로 바꾸고, 조각에 없던 대상의 끝은 조각 읽기에서 이미 자유 끝이다
  const objectIds = new Map<string, string>();
  const objects = fragment.schema.canvasObjects ?? [];
  // 선은 끝 대상(새 테이블의 영역 소속 포함)이 다 생긴 뒤에 넣는다
  const lineCommands: Command[] = [];
  if (objects.length > 0) {
    const used = [
      ...elementIds(target),
      ...(target.canvasObjects ?? []).map((o) => o.id),
      ...takenTables,
      ...takenColumns,
      ...takenRelationships,
    ];
    const taken = new Set(used);
    for (const object of objects) {
      const id = `${object.kind}_${freeNumber([...taken], `${object.kind}_`)}`;
      taken.add(id);
      objectIds.set(object.id, id);
    }
    const dx = placedAt.x - fragment.anchor.x;
    const dy = placedAt.y - fragment.anchor.y;
    const end = (e: CanvasLineEnd): CanvasLineEnd =>
      'ref' in e
        ? { ref: objectIds.get(e.ref) ?? tableIds.get(e.ref) ?? e.ref }
        : { x: e.x + dx, y: e.y + dy };
    for (const object of objects) {
      const id = objectIds.get(object.id) as string;
      const pasted: CanvasObject = isLineObject(object)
        ? { ...object, id, from: end(object.from), to: end(object.to) }
        : { ...object, id, x: object.x + dx, y: object.y + dy };
      if (area) pasted.area = area.id;
      else delete pasted.area;
      if (isLineObject(pasted)) lineCommands.push({ type: 'addCanvasObject', object: pasted });
      else commands.push({ type: 'addCanvasObject', object: pasted });
    }
  }
  const join =
    area &&
    insertIntoAreaCommand({ ...target, tables: [...target.tables, ...pastedTables] }, area.id, [
      ...tableIds.values(),
    ]);
  if (join) commands.push(join);
  commands.push(...lineCommands);

  return {
    command: { type: 'batch', commands },
    tableIds: [...tableIds.values()],
    objectIds: [...objectIds.values()],
    memo: { key: fragment.key, at: { x: at.x, y: at.y }, placedAt },
  };
}

// @MX:ANCHOR: [AUTO] 붙여넣기 진입점 — 엔진의 키보드 붙여넣기(SPEC-ENGINE-001 M2), 내장 UI 메뉴, 호스트 API가 이 함수로 조각을 넣는다.
// @MX:REASON: "전부 아니면 전무 + 실행 취소 한 번 + 예외 없음" 계약이 여기 모여 있다. 읽기 실패·무효 조각·명령 거부·만들기/적용 중 예외 어느 경우든 저장소를 바꾸지 않고 이유를 돌려준다(반영 뒤 호스트 구독자가 던진 예외만 그대로 나간다).
/** 클립보드 입력을 읽어 저장소에 붙인다. 읽을 수 없거나 거부되면 아무것도 바꾸지 않고 이유를 돌려준다 */
export function pasteClipboard(
  store: Store,
  input: ClipboardInput,
  options: PasteOptions = {},
): PasteResult {
  const read = readClipboardFragment(input);
  if (!read.ok) return read;
  const before = store.getSchema();
  let plan: PastePlan;
  let result: CommandResult;
  try {
    plan = planPaste(before, read.fragment, options);
    const extra = options.extend?.(read.fragment, plan);
    result = store.execute(
      extra?.length ? { type: 'batch', commands: [plan.command, ...extra] } : plan.command,
    );
  } catch (error) {
    // 저장소가 바뀌었으면 붙여넣기는 이미 반영됐고 예외는 호스트 구독자에서 왔다 → 저장소의 구독자 오류 규칙대로 그대로 내보낸다.
    // 바뀌지 않았으면 만들기·적용 단계의 예상하지 못한 오류(지나치게 깊은 중첩 등)이므로 거부로 보고한다.
    if (store.getSchema() !== before) throw error;
    return {
      ok: false,
      reason: { code: 'REJECTED', message: `Paste was rejected: ${errorMessage(error)}` },
    };
  }
  if (!result.ok) {
    return {
      ok: false,
      reason: {
        code: 'REJECTED',
        message: `Paste was rejected: ${result.reason.message}`,
        rejection: result.reason,
      },
    };
  }
  return {
    ok: true,
    event: result.event,
    tableIds: plan.tableIds,
    ...(plan.objectIds.length > 0 ? { objectIds: plan.objectIds } : {}),
    memo: plan.memo,
  };
}

function freeName(name: string, names: Set<string>): string {
  let next = name;
  for (let n = 2; names.has(next); n++) next = `${name}_${n}`;
  names.add(next);
  return next;
}

function claim(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}#${n}`;
  taken.add(id);
  return id;
}

function mapColumn(columnIds: ReadonlyMap<string, string>, tableId: string, id: string): string {
  return columnIds.get(columnKey(tableId, id)) ?? id;
}

function samePoint(a: PastePoint, b: PastePoint): boolean {
  return a.x === b.x && a.y === b.y;
}

function columnKey(tableId: string, columnId: string): string {
  return `${tableId}\u0000${columnId}`;
}
