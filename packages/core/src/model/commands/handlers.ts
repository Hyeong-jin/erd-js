// 명령 처리기 (REQ-CORE-010, design.md §5.1). 명령마다 입력을 먼저 검사하고(거부는 적용 전), 기본 변경을 문맥에 기록한다.
// 참조 정리(테이블 삭제 → 연결된 관계·주제 영역 소속, 그룹 삭제 → 테이블 소속 등)는 명령 계층이 맡는다.
// ERwin식 일관성 규칙(design.md §6)은 cascade.ts(연쇄)와 guards.ts(거부·NULL 동기화)가 맡는다.
import { isPlainObject } from '../../formats/object-codec.js';
import { defaultRelationshipIds } from '../../formats/erd/shared.js';
import { CANVAS_OBJECT_FIELDS, elementIds, lineTargetVisible } from '../canvas-objects.js';
import { DATABASES, isDatabaseId } from '../data-types.js';
import { ownedColumnIds, relationshipIdsOfTable } from '../derived-index.js';
import { normalizeOwnedChildColumnIds } from '../normalize.js';
import {
  applyCreateRelationshipRule,
  isManyEnd,
  precheckChildColumns,
} from '../relationship-columns.js';
import type {
  CanvasObject,
  Column,
  Relationship,
  Schema,
  SubjectArea,
  Table,
  ViewSettings,
} from '../types.js';
import {
  applyRuleToChild,
  KEY_ATTRIBUTES,
  propagateKeyAdded,
  propagateKeyAttributes,
  propagateKeyRemoved,
  propagateNames,
  removeRelationshipCascade,
} from './cascade.js';
import { reject, sameValue, sanitize } from './context.js';
import { diffSchema, prepareSchema, withSubjectArea } from './diff.js';
import { detachLineEnds, requireLineTargets } from './line-ends.js';
import {
  assertIdentifyingAllowed,
  syncColumnNullability,
  syncRelationshipNullability,
} from './guards.js';
import type { CommandContext } from './context.js';
import {
  clearPairs,
  reconnectRelationship,
  remapRelationship,
  reverseRelationship,
} from './relationship-edit.js';
import type { CollectionRef, ElementRef } from './ops.js';
import type { Command, NewRelationship } from './types.js';

const TABLES: CollectionRef = { kind: 'tables' };
const RELATIONSHIPS: CollectionRef = { kind: 'relationships' };
const GROUPS: CollectionRef = { kind: 'groups' };
const SUBJECT_AREAS: CollectionRef = { kind: 'subjectAreas' };
const CANVAS_OBJECTS: CollectionRef = { kind: 'canvasObjects' };
const SCHEMA: ElementRef = { kind: 'schema' };

const TABLE_FIELDS = [
  'logicalName',
  'physicalName',
  'comment',
  'position',
  'color',
  'collapsed',
  'groupId',
  'extra',
] as const;
const COLUMN_FIELDS = [
  'logicalName',
  'physicalName',
  'dataType',
  'length',
  'precision',
  'scale',
  'physicalTypes',
  'nullable',
  'primaryKey',
  'unique',
  'autoIncrement',
  'defaultValue',
  'comment',
  // SPEC-STYLE-001 REQ-STY-002: 꾸밈은 연쇄가 없다(KEY_ATTRIBUTES에 넣지 않아 FK 자식 컬럼에 베끼지 않음). 통째로 바꾼다(병합 없음)
  'style',
  'extra',
] as const;
const INDEX_FIELDS = ['name', 'columnIds', 'unique', 'extra'] as const;
const RELATIONSHIP_FIELDS = [
  'name',
  'identifying',
  'parentCardinality',
  'childCardinality',
  'onDelete',
  'onUpdate',
  // SPEC-REL-001 REQ-REL-006: 경로 고정값 변경은 모델 기하를 바꾸지 않으므로 연쇄가 없다(design.md §4.2)
  'constraintName',
  'phrase',
  'route',
  'extra',
] as const;
const GROUP_FIELDS = ['name', 'color', 'fill', 'collapsed', 'extra'] as const;
const SUBJECT_AREA_FIELDS = [
  'name',
  'tableIds',
  'positions',
  'collapsedTables',
  'collapsedGroups',
  'extra',
] as const;
const SCHEMA_FIELDS = ['target', 'meta', 'extra'] as const;

// @MX:ANCHOR: [AUTO] 명령 분기 — 저장소의 execute·열린 트랜잭션·batch가 모두 이 함수로 들어온다(엔진 편집, UI 속성 패널, M6 붙여넣기).
// @MX:REASON: 모든 상태 변경이 지나는 단일 지점이다(design.md §1). 입력 검사·거부·참조 정리 순서를 바꾸면 모든 편집 경로의 결과와 실행 취소 기록이 함께 바뀐다.
// SPEC-DB-001: 허용 목록에 대상(target)·재정의(physicalTypes)가 있고, 다섯 DB 검사는 명령이 새로 넣거나 바꾸는 값에만 건다(REQ-DB-011, design.md §5.3).
export function runCommand(ctx: CommandContext, command: Command): void {
  if (!isPlainObject(command)) reject('INVALID_VALUE', 'Command must be an object');
  switch (command.type) {
    case 'addTable':
      return addTable(ctx, command.table, command.index);
    case 'removeTable':
      return removeTable(ctx, command.tableId);
    case 'updateTable':
      return updateTable(ctx, command.tableId, command.set);
    case 'addColumn':
      return addColumn(ctx, command.tableId, command.column, command.index);
    case 'removeColumn':
      return removeColumn(ctx, command.tableId, command.columnId);
    case 'updateColumn':
      return updateColumn(ctx, command.tableId, command.columnId, command.set);
    case 'moveColumn': {
      const table = requireTable(ctx, command.tableId);
      requireIn(ctx, { kind: 'columns', tableId: table.id }, command.columnId, 'column');
      const to = position(command.index, table.columns.length - 1, 'column index');
      return ctx.move({ kind: 'columns', tableId: table.id }, command.columnId, to);
    }
    case 'addIndex':
      return addIndex(ctx, command.tableId, command.index, command.at);
    case 'removeIndex': {
      const ref: CollectionRef = {
        kind: 'indexes',
        tableId: requireTable(ctx, command.tableId).id,
      };
      requireIn(ctx, ref, command.indexId, 'index');
      return ctx.remove(ref, command.indexId);
    }
    case 'updateIndex':
      return updateIndex(ctx, command.tableId, command.indexId, command.set);
    case 'addRelationship':
      return addRelationship(ctx, command.relationship, command.index);
    case 'insertRelationship':
      return insertRelationship(ctx, command.relationship, command.index);
    case 'removeRelationship':
      requireIn(ctx, RELATIONSHIPS, command.relationshipId, 'relationship');
      return removeRelationshipCascade(ctx, command.relationshipId, null);
    case 'updateRelationship':
      return updateRelationship(ctx, command.relationshipId, command.set);
    case 'reconnectRelationship':
      return reconnectRelationship(
        ctx,
        command.id,
        command.end,
        command.tableId,
        command.columnIds,
      );
    case 'remapRelationship':
      return remapRelationship(ctx, command.id, command.pairs);
    case 'reverseRelationship':
      return reverseRelationship(ctx, command.id);
    case 'addGroup': {
      const group = sanitize.group(command.group);
      requireAbsent(ctx, GROUPS, group.id, 'group');
      return ctx.add(GROUPS, position(command.index, ctx.schema.groups.length, 'index'), group);
    }
    case 'removeGroup':
      return removeGroup(ctx, command.groupId);
    case 'updateGroup': {
      const group = requireIn(ctx, GROUPS, command.groupId, 'group');
      return patch(
        ctx,
        { kind: 'group', id: group.id },
        group,
        command.set,
        GROUP_FIELDS,
        sanitize.group,
      );
    }
    case 'addSubjectArea': {
      const area = sanitize.subjectArea(command.subjectArea);
      requireAbsent(ctx, SUBJECT_AREAS, area.id, 'subject area');
      area.tableIds.forEach((id) => requireTable(ctx, id));
      requireMemberPositions(area);
      const at = position(command.index, ctx.schema.subjectAreas.length, 'index');
      ctx.add(SUBJECT_AREAS, at, area);
      return keepAreaKeys(ctx, area, new Set(area.tableIds));
    }
    case 'removeSubjectArea':
      return removeSubjectArea(ctx, command.subjectAreaId);
    case 'updateSubjectArea': {
      const area = requireIn(
        ctx,
        SUBJECT_AREAS,
        command.subjectAreaId,
        'subject area',
      ) as SubjectArea;
      const target: ElementRef = { kind: 'subjectArea', id: area.id };
      const before = new Set(area.tableIds);
      patch(ctx, target, area, command.set, SUBJECT_AREA_FIELDS, sanitize.subjectArea);
      const next = ctx.element(target) as unknown as SubjectArea;
      next.tableIds.forEach((id) => requireTable(ctx, id));
      // 영역에서 빠진 테이블에 붙은 그 탭 선 끝은 자유 끝으로(design.md §3, D5). 테이블 외곽은 그 탭에서 마지막으로 그린 값이다
      const kept = new Set(next.tableIds);
      const left = [...before].filter((id) => !kept.has(id));
      if (left.length > 0) {
        detachLineEnds(ctx, (line, ref) => line.area === area.id && left.includes(ref));
      }
      // 탭 자리를 준 명령은 합친 결과 전체를 검사하고, 소속만 바꾼 명령은 빠진 테이블의 자리를 같은 단계에서 지운다(design.md §2.1)
      if (Object.hasOwn(command.set, 'positions')) requireMemberPositions(next);
      return keepAreaKeys(ctx, next, kept);
    }
    case 'moveSubjectArea': {
      requireIn(ctx, SUBJECT_AREAS, command.subjectAreaId, 'subject area');
      const to = position(command.index, ctx.schema.subjectAreas.length - 1, 'index');
      return ctx.move(SUBJECT_AREAS, command.subjectAreaId, to);
    }
    case 'addCanvasObject':
      return addCanvasObject(ctx, command.object, command.index);
    case 'updateCanvasObject':
      return updateCanvasObject(ctx, command.objectId, command.set);
    case 'removeCanvasObject':
      requireIn(ctx, CANVAS_OBJECTS, command.objectId, 'canvas object');
      return removeCanvasObjects(ctx, [command.objectId]);
    case 'setView':
      return setView(ctx, command.view);
    case 'updateSchema': {
      // 검사는 대상·meta·모르는 필드만 담은 빈 스키마로 한다(테이블 전체를 다시 검사하지 않음).
      const { target, meta, extra } = ctx.schema;
      // 다섯 DB 검사는 set에 든 대상이 지우기(undefined)가 아니고 지금 값과 다를 때만 한다. 파일에서 온 모르는 대상은 그대로 두면 통과한다
      const next = isPlainObject(command.set) ? command.set['target'] : undefined;
      if (next !== undefined && next !== target && !isDatabaseId(next)) {
        reject(
          'INVALID_VALUE',
          `Target ${JSON.stringify(next)} is not one of ${DATABASES.join(', ')}`,
        );
      }
      const current = {
        ...(target === undefined ? {} : { target }),
        ...(meta === undefined ? {} : { meta }),
        ...(extra === undefined ? {} : { extra }),
      };
      return patch(ctx, SCHEMA, current, command.set, SCHEMA_FIELDS, (merged) =>
        sanitize.schemaFields(merged as Partial<Schema>),
      );
    }
    case 'replaceSchema':
      return replaceSchema(ctx, command.schema);
    case 'batch':
      if (!Array.isArray(command.commands))
        reject('INVALID_VALUE', 'batch.commands must be an array');
      for (const inner of command.commands) runCommand(ctx, inner);
      return;
    default:
      reject(
        'INVALID_VALUE',
        `Unknown command type ${JSON.stringify((command as { type?: unknown }).type)}`,
      );
  }
}

function replaceSchema(ctx: CommandContext, input: Schema): void {
  let next: Schema;
  try {
    next = prepareSchema(input);
  } catch (error) {
    reject('INVALID_VALUE', error instanceof Error ? error.message : String(error));
  }
  // 활성 탭은 문서의 내용이 아니라 보는 자리다(실행 취소에도 남지 않는다). 지금 탭을 지키고, 새 스키마에 없으면 "전체"로 간다
  const area = ctx.schema.view?.subjectAreaId;
  const kept = next.subjectAreas.some((a) => a.id === area) ? area : undefined;
  diffSchema(ctx, withSubjectArea(next, kept), () => false);
}

// ── 테이블 ─────────────────────────────────────────────────────────────

function addTable(ctx: CommandContext, input: Table, index: number | undefined): void {
  const table = sanitize.table(input);
  requireAbsent(ctx, TABLES, table.id, 'table');
  requireUnique(
    table.columns.map((c) => c.id),
    'column',
  );
  requireUnique(
    (table.indexes ?? []).map((i) => i.id),
    'index',
  );
  const columnIds = new Set(table.columns.map((c) => c.id));
  for (const ix of table.indexes ?? []) requireColumns(ix.columnIds, columnIds);
  if (table.groupId !== undefined) requireIn(ctx, GROUPS, table.groupId, 'group');
  ctx.add(TABLES, position(index, ctx.schema.tables.length, 'index'), table);
}

function removeTable(ctx: CommandContext, tableId: string): void {
  const table = requireTable(ctx, tableId);
  const { incoming, outgoing } = relationshipIdsOfTable(ctx.derivedIndex(), table.id);
  // 연결된 관계를 먼저 관계 삭제 규칙으로 지운다(design.md §6.1 테이블 삭제, REQ-CORE-016). 자기 참조 관계는 두 목록에 모두 있다.
  // 지우는 테이블이 자식인 관계는 소유 컬럼을 따로 정리하지 않는다(테이블과 함께 사라짐).
  for (const id of new Set([...incoming, ...outgoing]))
    removeRelationshipCascade(ctx, id, table.id);
  // 그 테이블에 붙은 선 끝은 자유 끝으로(SPEC-CANVAS-001 D5)
  detachLineEnds(ctx, (_line, ref) => ref === table.id);
  for (const area of ctx.schema.subjectAreas) {
    if (!area.tableIds.includes(table.id)) continue;
    const tableIds = area.tableIds.filter((id) => id !== table.id);
    ctx.set({ kind: 'subjectArea', id: area.id }, 'tableIds', tableIds);
    // 탭 자리와 탭의 접힘도 같은 단계에서 지운다(SPEC-AREA-001 design.md §2.1)
    keepAreaKeys(ctx, area, new Set(tableIds));
  }
  ctx.remove(TABLES, table.id);
}

function updateTable(ctx: CommandContext, tableId: string, set: unknown): void {
  const table = requireTable(ctx, tableId);
  let input = set;
  // 위치만 넘기면(드래그) 기존 위치의 모르는 필드를 지킨다(REQ-CORE-003).
  if (
    isPlainObject(set) &&
    isPlainObject(set['position']) &&
    !Object.hasOwn(set['position'], 'extra')
  ) {
    const extra = table.position?.extra;
    if (extra !== undefined) input = { ...set, position: { ...set['position'], extra } };
  }
  patch(ctx, { kind: 'table', id: table.id }, table, input, TABLE_FIELDS, sanitize.table);
  const after = ctx.findTable(table.id) as Table;
  if (after.groupId !== undefined) requireIn(ctx, GROUPS, after.groupId, 'group');
  // 물리명·논리명을 바꾸면 나가는 관계의 FK 이름이 따라간다(REQ-CORE-017 개정). 컬럼 이름은 그대로이므로 옛 테이블 이름만 넘긴다
  if (after.physicalName !== table.physicalName || after.logicalName !== table.logicalName) {
    propagateNames(
      ctx,
      table.columns.map((c) => ({
        tableId: table.id,
        columnId: c.id,
        physicalName: c.physicalName,
        logicalName: c.logicalName,
        comment: c.comment,
        table,
      })),
    );
  }
}

// ── 컬럼 ──────────────────────────────────────────────────────────────

function addColumn(
  ctx: CommandContext,
  tableId: string,
  input: Column,
  index: number | undefined,
): void {
  const table = requireTable(ctx, tableId);
  const column = sanitize.column(input);
  const ref: CollectionRef = { kind: 'columns', tableId: table.id };
  requireAbsent(ctx, ref, column.id, 'column');
  ctx.add(ref, position(index, table.columns.length, 'index'), column);
  // PK 컬럼을 더하면 그 PK를 참조하는 관계마다 관계 만들기 규칙을 적용한다(REQ-CORE-015, design.md §6.1).
  if (column.primaryKey) propagateKeyAdded(ctx, table.id, column.id);
}

function removeColumn(ctx: CommandContext, tableId: string, columnId: string): void {
  const table = requireTable(ctx, tableId);
  const ref: CollectionRef = { kind: 'columns', tableId: table.id };
  requireIn(ctx, ref, columnId, 'column');
  // FK 컬럼(관계의 자식 컬럼)은 지우지 않는다(참조 누락을 만들지 않음). 관계를 먼저 지우면 삭제 규칙이 정리한다.
  const fk = ctx.schema.relationships.find(
    (r) => r.childTableId === table.id && r.childColumnIds.includes(columnId),
  );
  if (fk !== undefined) {
    reject('IN_USE', `Column "${columnId}" is an FK column of relationship "${fk.id}"`);
  }
  // 부모 컬럼이면 그 컬럼을 참조하는 관계의 쌍을 빼고 이어진 FK 컬럼을 정리한 뒤 지운다(design.md §6.1 부모 PK 컬럼 제거).
  propagateKeyRemoved(ctx, table.id, columnId, true);
}

function updateColumn(ctx: CommandContext, tableId: string, columnId: string, set: unknown): void {
  const table = requireTable(ctx, tableId);
  const column = requireIn(
    ctx,
    { kind: 'columns', tableId: table.id },
    columnId,
    'column',
  ) as Column;
  if (isPlainObject(set)) checkNewOverrides(column.physicalTypes, set['physicalTypes']);
  patch(
    ctx,
    { kind: 'column', tableId: table.id, id: column.id },
    column,
    set,
    COLUMN_FIELDS,
    sanitize.column,
  );
  const after = ctx.findColumn(table.id, column.id) as Column;
  // 물리명·논리명·설명을 바꾸면 이 컬럼을 부모 컬럼으로 쓰는 관계의 FK가 따라간다(REQ-CORE-017 개정)
  if (
    after.physicalName !== column.physicalName ||
    after.logicalName !== column.logicalName ||
    after.comment !== column.comment
  ) {
    propagateNames(ctx, [
      {
        tableId: table.id,
        columnId: column.id,
        physicalName: column.physicalName,
        logicalName: column.logicalName,
        comment: column.comment,
      },
    ]);
  }
  // NULL 변경: 식별 FK면 거부, 비식별 FK면 관계 카디널리티와 같은 관계의 다른 FK를 맞춘다(REQ-CORE-018·019).
  if (after.nullable !== column.nullable) {
    syncColumnNullability(ctx, table.id, column.id, after.nullable);
  }
  // @MX:WARN: [AUTO] 연쇄 시작 판정 — 저장 필드 변화로 본다. dataType·length·precision·scale은 `!==`, physicalTypes만 키 순서와 무관한 값 비교다.
  // @MX:REASON: 객체 필드를 `!==`로 보면 같은 값에도 참이 되어 연쇄가 돈다(AC-DB-012 (3)). 공용 타입 같음(sameColumnType)을 쓰면 INT → INTEGER가 연쇄되지 않아 REQ-CORE-015를 어긴다(SPEC-DB-001 design.md §2.4)
  const changed = KEY_ATTRIBUTES.some((field) =>
    field === 'physicalTypes'
      ? !sameValue(after.physicalTypes, column.physicalTypes)
      : after[field] !== column[field],
  );
  if (changed) propagateKeyAttributes(ctx, table.id, column.id);
  if (after.primaryKey && !column.primaryKey) propagateKeyAdded(ctx, table.id, column.id);
  if (!after.primaryKey && column.primaryKey) {
    // 식별 관계의 FK는 자식 PK에 있어야 한다(REQ-CORE-014). 관계를 먼저 비식별로 바꾸게 한다.
    const owner = ctx.schema.relationships.find(
      (r) => r.identifying && r.childTableId === table.id && r.childColumnIds.includes(column.id),
    );
    if (owner !== undefined) {
      reject(
        'IN_USE',
        `Column "${column.id}" is an FK of identifying relationship "${owner.id}" and must stay in the primary key`,
      );
    }
    propagateKeyRemoved(ctx, table.id, column.id, false);
  }
}

// ── 인덱스 ─────────────────────────────────────────────────────────────

function addIndex(
  ctx: CommandContext,
  tableId: string,
  input: unknown,
  at: number | undefined,
): void {
  const table = requireTable(ctx, tableId);
  const index = sanitize.index(input);
  const ref: CollectionRef = { kind: 'indexes', tableId: table.id };
  requireAbsent(ctx, ref, index.id, 'index');
  requireColumns(index.columnIds, new Set(table.columns.map((c) => c.id)));
  const existing = table.indexes;
  const to = position(at, existing?.length ?? 0, 'index');
  // 인덱스 목록 필드가 없던 테이블은 필드를 새로 만든다. 그래야 실행 취소가 "필드 없음"으로 돌아간다.
  if (existing === undefined) ctx.set({ kind: 'table', id: table.id }, 'indexes', [index]);
  else ctx.add(ref, to, index);
}

function updateIndex(ctx: CommandContext, tableId: string, indexId: string, set: unknown): void {
  const table = requireTable(ctx, tableId);
  const index = requireIn(ctx, { kind: 'indexes', tableId: table.id }, indexId, 'index');
  const target: ElementRef = { kind: 'index', tableId: table.id, id: index.id };
  patch(ctx, target, index, set, INDEX_FIELDS, sanitize.index);
  requireColumns(
    ctx.element(target)?.['columnIds'] as string[],
    new Set(table.columns.map((c) => c.id)),
  );
}

// ── 관계 ──────────────────────────────────────────────────────────────

// @MX:NOTE: [AUTO] 관계 만들기 — 식별이면 고리·자기 참조를 먼저 검사하고(REQ-CORE-019), 관계 값과 ID를 자식 테이블 사본으로 미리 만들어
// 검사한 뒤, 관계 만들기 규칙(REQ-CORE-013의 유일한 구현)을 applyRuleToChild로 기록한다. 이어서 FK NULL 여부를 맞추고(선택 관계의
// 연결 컬럼, REQ-CORE-018), 식별 관계로 자식 PK가 된 컬럼은 PK 추가 연쇄로 자식의 자식에게 넘긴다(REQ-CORE-015).
// 자식 컬럼 선택(childColumnIds, SPEC-REL-001 REQ-REL-005)이 있으면 사전 검사(precheckChildColumns)를 먼저 통과해야 하고, 규칙 대신 그 선택을 쓴다.
function addRelationship(
  ctx: CommandContext,
  input: NewRelationship,
  index: number | undefined,
): void {
  if (!isPlainObject(input)) reject('INVALID_VALUE', 'relationship must be an object');
  const parent = requireTable(ctx, input.parentTableId);
  const child = requireTable(ctx, input.childTableId);
  // 컬럼 쌍 없는 관계: 다대다이거나, 부모에 PK가 없거나, parentColumnIds에 빈 목록을 주었다
  const many = isManyEnd(input.parentCardinality);
  if (many && (input.parentColumnIds?.length || input.childColumnIds?.length))
    reject('INVALID_VALUE', 'A many-to-many relationship has no column pairs');
  const parentColumns = many
    ? []
    : input.parentColumnIds === undefined
      ? parent.columns.filter((c) => c.primaryKey)
      : stringList(input.parentColumnIds, 'parentColumnIds').map(
          (id) => requireIn(ctx, { kind: 'columns', tableId: parent.id }, id, 'column') as Column,
        );
  const bare = parentColumns.length === 0;
  const at = position(index, ctx.schema.relationships.length, 'index');
  const selfReference = parent.id === child.id;
  if (input.identifying === true && !bare) assertIdentifyingAllowed(ctx, parent.id, child.id, null);
  const choices = childColumnChoices(input.childColumnIds);
  if (choices !== undefined) {
    const rejection = precheckChildColumns({
      parentColumns,
      child,
      choices,
      selfReference,
      identifying: input.identifying,
    });
    if (rejection !== null) reject('INVALID_VALUE', rejection.message);
  }

  // 통합 판정 문맥: 지금 모델의 모든 관계(만드는 관계는 아직 없음, SPEC-REL-001 design.md §2.3)
  const context = { relationships: ctx.schema.relationships, parentTableId: parent.id };
  const scratch = { id: child.id, columns: child.columns.map((c) => ({ ...c })) };
  const result = applyCreateRelationshipRule({
    parentColumns,
    child: scratch,
    selfReference,
    parentTableName: parent.physicalName,
    parentTableLogicalName: parent.logicalName,
    identifying: input.identifying,
    parentCardinality: input.parentCardinality,
    context,
    ...(choices === undefined ? {} : { choices }),
  });

  const draft: Relationship = {
    id: '',
    ...(input.name === undefined ? {} : { name: input.name }),
    parentTableId: parent.id,
    parentColumnIds: parentColumns.map((c) => c.id),
    childTableId: child.id,
    childColumnIds: result.childColumnIds,
    ownedChildColumnIds: result.ownedChildColumnIds,
    identifying: input.identifying,
    parentCardinality: input.parentCardinality,
    childCardinality: input.childCardinality,
    ...(input.onDelete === undefined ? {} : { onDelete: input.onDelete }),
    ...(input.onUpdate === undefined ? {} : { onUpdate: input.onUpdate }),
    ...(input.constraintName === undefined ? {} : { constraintName: input.constraintName }),
    ...(input.phrase === undefined ? {} : { phrase: input.phrase }),
    ...(input.route === undefined ? {} : { route: input.route }),
    ...(input.extra === undefined ? {} : { extra: input.extra }),
  };
  draft.id = input.id ?? defaultRelationshipId(ctx.schema.relationships, draft);
  const relationship = sanitize.relationship(normalizeOwnedChildColumnIds(draft));
  requireAbsent(ctx, RELATIONSHIPS, relationship.id, 'relationship');

  const applied = applyRuleToChild(ctx, child.id, parentColumns, {
    selfReference,
    identifying: relationship.identifying,
    parentCardinality: relationship.parentCardinality,
    context,
    ...(choices === undefined ? {} : { choices }),
  });
  ctx.add(RELATIONSHIPS, at, relationship);
  syncRelationshipNullability(ctx, relationship.id);
  for (const id of applied.becameKey) propagateKeyAdded(ctx, child.id, id);
}

// @MX:NOTE: [AUTO] 적힌 그대로 넣기(붙여넣기, plan.md §D.2) — 조각의 관계는 원본에서 이미 일관성 규칙을 거쳤으므로 자식 컬럼·소유 목록을
// 다시 계산하지 않는다. 입력 모양·참조(테이블, 자기 테이블의 컬럼, 쌍 수, 소유 ⊆ 자식)는 확인하고, 일관성 규칙은 식별 고리·자기 참조만 본다.
function insertRelationship(ctx: CommandContext, input: unknown, index: number | undefined): void {
  const relationship = normalizeOwnedChildColumnIds(sanitize.relationship(input));
  requireAbsent(ctx, RELATIONSHIPS, relationship.id, 'relationship');
  const at = position(index, ctx.schema.relationships.length, 'index');
  const parent = requireTable(ctx, relationship.parentTableId);
  const child = requireTable(ctx, relationship.childTableId);
  const { parentColumnIds, childColumnIds } = relationship;
  if (parentColumnIds.length !== childColumnIds.length) {
    reject('INVALID_VALUE', 'parentColumnIds and childColumnIds must be of equal length');
  }
  const childSet = new Set(childColumnIds);
  if (childSet.size !== childColumnIds.length) {
    reject('INVALID_VALUE', 'childColumnIds must not repeat a column');
  }
  requireColumns(parentColumnIds, new Set(parent.columns.map((c) => c.id)));
  requireColumns(childColumnIds, new Set(child.columns.map((c) => c.id)));
  const stray = relationship.ownedChildColumnIds?.find((id) => !childSet.has(id));
  if (stray !== undefined) reject('INVALID_VALUE', `Owned column "${stray}" is not a child column`);
  if (relationship.identifying && parentColumnIds.length > 0)
    assertIdentifyingAllowed(ctx, parent.id, child.id, null);
  ctx.add(RELATIONSHIPS, at, relationship);
}

/** `childColumnIds` 입력(REQ-REL-005): 없으면 undefined(규칙 적용), 있으면 문자열·null 배열이어야 한다 */
function childColumnChoices(value: unknown): (string | null)[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => v !== null && typeof v !== 'string')) {
    reject('INVALID_VALUE', 'childColumnIds must be an array of column IDs or null');
  }
  return [...(value as (string | null)[])];
}

/** 기본 규칙(design.md §4.3)의 ID. 이미 쓰인 ID면 비어 있는 `#N`을 붙인다 */
function defaultRelationshipId(existing: readonly Relationship[], rel: Relationship): string {
  const id = defaultRelationshipIds([...existing, rel]).at(-1) as string;
  const taken = new Set(existing.map((r) => r.id));
  if (!taken.has(id)) return id;
  const base = id.replace(/#\d+$/, '');
  for (let n = 2; ; n++) if (!taken.has(`${base}#${n}`)) return `${base}#${n}`;
}

// @MX:NOTE: [AUTO] 식별 전환과 카디널리티 변경(REQ-CORE-014·018·019) — 필드를 먼저 설정한 뒤(거부되면 문맥째 버려짐)
// (1) 비식별 → 식별: 고리·자기 참조 검사, FK 컬럼을 자식 PK에 넣고 PK 추가 연쇄
// (2) 식별 → 비식별: 같은 자식의 다른 식별 관계가 FK로 쓰지 않는 컬럼만 PK에서 빼고 PK 제거 연쇄
// (3) 식별 여부나 부모 쪽 카디널리티가 바뀌었으면 FK 컬럼 NULL 여부를 맞춘다. 컬럼 위치는 옮기지 않는다.
function updateRelationship(ctx: CommandContext, relationshipId: string, set: unknown): void {
  const before = requireIn(ctx, RELATIONSHIPS, relationshipId, 'relationship') as Relationship;
  patch(
    ctx,
    { kind: 'relationship', id: before.id },
    before,
    set,
    RELATIONSHIP_FIELDS,
    sanitize.relationship,
  );
  // 부모 끝을 여럿으로 바꾸면 다대다다: 컬럼 쌍을 비우고 이 관계가 만든 FK 컬럼을 정리한다
  if (
    before.parentColumnIds.length > 0 &&
    isManyEnd((ctx.findRelationship(before.id) as Relationship).parentCardinality)
  )
    clearPairs(ctx, before);
  const rel = ctx.findRelationship(before.id) as Relationship;
  const childId = rel.childTableId;

  if (rel.identifying && !before.identifying && rel.parentColumnIds.length > 0) {
    assertIdentifyingAllowed(ctx, rel.parentTableId, childId, rel);
    for (const columnId of rel.childColumnIds) {
      const column = ctx.findColumn(childId, columnId);
      if (column === undefined || column.primaryKey) continue;
      ctx.set({ kind: 'column', tableId: childId, id: columnId }, 'primaryKey', true);
      propagateKeyAdded(ctx, childId, columnId);
    }
  } else if (!rel.identifying && before.identifying) {
    // @MX:NOTE: [AUTO] 어느 관계도 소유하지 않은 컬럼(자식 테이블의 원래 컬럼, 예: 같은 이름이라 연결된 c.id)은 PK를 지키고,
    // 관계가 만든(소유한) FK 컬럼만 PK에서 뺀다(2026-11-17 사용자 결정, P0 E1). 알려진 비대칭: 원래 PK가 아니던 연결 컬럼이
    // 식별 전환으로 PK가 됐다면 비식별로 되돌려도 PK로 남는다(되돌리기 명령으로는 복구된다)
    const owned = new Set(
      ctx.schema.relationships
        .filter((other) => other.childTableId === childId)
        .flatMap((other) => ownedColumnIds(other)),
    );
    for (const columnId of rel.childColumnIds) {
      if (!owned.has(columnId)) continue;
      const shared = ctx.schema.relationships.some(
        (other) =>
          other !== rel &&
          other.identifying &&
          other.childTableId === childId &&
          other.childColumnIds.includes(columnId),
      );
      if (shared || ctx.findColumn(childId, columnId)?.primaryKey !== true) continue;
      ctx.set({ kind: 'column', tableId: childId, id: columnId }, 'primaryKey', false);
      propagateKeyRemoved(ctx, childId, columnId, false);
    }
  }
  if (
    rel.identifying !== before.identifying ||
    rel.parentCardinality !== before.parentCardinality
  ) {
    syncRelationshipNullability(ctx, rel.id);
  }
}

// ── 그룹·주제 영역·보기 설정 ─────────────────────────────────────────

function removeGroup(ctx: CommandContext, groupId: string): void {
  requireIn(ctx, GROUPS, groupId, 'group');
  for (const table of ctx.schema.tables) {
    if (table.groupId === groupId) ctx.set({ kind: 'table', id: table.id }, 'groupId', undefined);
  }
  ctx.remove(GROUPS, groupId);
  for (const area of ctx.schema.subjectAreas) keepAreaKeys(ctx, area, new Set(area.tableIds));
}

function removeSubjectArea(ctx: CommandContext, areaId: string): void {
  requireIn(ctx, SUBJECT_AREAS, areaId, 'subject area');
  const view = ctx.schema.view;
  if (view?.subjectAreaId === areaId) {
    const rest = { ...view };
    delete rest.subjectAreaId;
    ctx.set(SCHEMA, 'view', rest);
  }
  // @MX:NOTE: [AUTO] 영역 지우기 연쇄(SPEC-CANVAS-001 K7, design.md §3) — 그 영역 탭의 캔버스 물건도 같은 명령 단계에서 지운다.
  // 그래서 실행 취소 한 번이 영역과 물건을 배열 차례 그대로 함께 되살린다
  const doomed = (ctx.schema.canvasObjects ?? []).filter((o) => o.area === areaId);
  removeCanvasObjects(
    ctx,
    doomed.map((o) => o.id),
  );
  ctx.remove(SUBJECT_AREAS, areaId);
}

// ── 캔버스 물건 (SPEC-CANVAS-001 design.md §3) ─────────────────────────

function addCanvasObject(ctx: CommandContext, input: unknown, index: number | undefined): void {
  const object = sanitize.canvasObject(input);
  if (elementIds(ctx.schema).has(object.id) || ctx.find(CANVAS_OBJECTS, object.id) !== undefined) {
    reject('DUPLICATE_ID', `Id "${object.id}" is already used`);
  }
  if (object.area !== undefined) requireIn(ctx, SUBJECT_AREAS, object.area, 'subject area');
  if (object.kind === 'line') requireLineTargets(ctx, object);
  const existing = ctx.schema.canvasObjects;
  const at = position(index, existing?.length ?? 0, 'index');
  // 물건 배열이 없던 문서는 필드를 새로 만든다. 그래야 실행 취소가 "필드 없음"으로 돌아간다(물건 0개 = 키 없음)
  if (existing === undefined) ctx.set(SCHEMA, 'canvasObjects', [object]);
  else ctx.add(CANVAS_OBJECTS, at, object);
}

function updateCanvasObject(ctx: CommandContext, objectId: string, set: unknown): void {
  const object = requireIn(ctx, CANVAS_OBJECTS, objectId, 'canvas object') as CanvasObject;
  const target: ElementRef = { kind: 'canvasObject', id: object.id };
  // 탭을 옮기면(design.md §3): 옮긴 물건에 붙은 선 끝, 옮긴 선의 끝 가운데 새 탭에서 안 보이는 것을 자유 끝으로(바꾸기 전 그린 점)
  if (isPlainObject(set) && Object.hasOwn(set, 'area') && set['area'] !== object.area) {
    const area = set['area'] as string | undefined;
    if (object.kind === 'line') {
      detachLineEnds(
        ctx,
        (line, ref) => line.id === object.id && !lineTargetVisible(ctx.schema, area, ref),
      );
    } else detachLineEnds(ctx, (_line, ref) => ref === object.id);
  }
  patch(ctx, target, object, set, CANVAS_OBJECT_FIELDS, sanitize.canvasObject);
  const next = ctx.element(target) as unknown as CanvasObject;
  if (next.area !== undefined) requireIn(ctx, SUBJECT_AREAS, next.area, 'subject area');
  if (next.kind === 'line') requireLineTargets(ctx, next);
}

/** 물건 여러 개를 지운다. 남는 물건이 없으면 배열 필드를 지운다(물건 0개 = 키 없음) */
function removeCanvasObjects(ctx: CommandContext, ids: readonly string[]): void {
  if (ids.length === 0) return;
  // 지우는 물건에 붙은 (남는) 선 끝은 자유 끝으로(design.md §3)
  const doomed = new Set(ids);
  detachLineEnds(ctx, (line, ref) => doomed.has(ref) && !doomed.has(line.id));
  if (ids.length >= (ctx.schema.canvasObjects?.length ?? 0)) {
    ctx.set(SCHEMA, 'canvasObjects', undefined);
    return;
  }
  for (const id of ids) ctx.remove(CANVAS_OBJECTS, id);
}

function setView(ctx: CommandContext, input: unknown): void {
  if (input === undefined) return ctx.set(SCHEMA, 'view', undefined);
  const view = sanitize.schemaFields({ view: input as ViewSettings }).view;
  if (view?.subjectAreaId !== undefined)
    requireIn(ctx, SUBJECT_AREAS, view.subjectAreaId, 'subject area');
  ctx.set(SCHEMA, 'view', view);
}

// ── 공통 ──────────────────────────────────────────────────────────────

/**
 * 부분 변경 적용. 허용 필드만 받고, 합친 결과 전체를 모델 규칙으로 검사한 뒤 바뀐 필드만 기록한다.
 * 키는 허용 목록에서만 쓰므로 입력의 키(`__proto__` 등)가 객체 구조에 닿지 않는다.
 */
function patch<T extends object>(
  ctx: CommandContext,
  target: ElementRef,
  current: T,
  set: unknown,
  allowed: readonly string[],
  check: (merged: unknown) => T,
): void {
  if (!isPlainObject(set)) reject('INVALID_VALUE', 'set must be an object');
  const keys = Object.keys(set);
  const unknown = keys.find((key) => !allowed.includes(key));
  if (unknown !== undefined) reject('INVALID_VALUE', `Field "${unknown}" cannot be set`);
  const merged: Record<string, unknown> = { ...(current as Record<string, unknown>) };
  for (const key of allowed) {
    if (!Object.hasOwn(set, key)) continue;
    if (set[key] === undefined) Reflect.deleteProperty(merged, key);
    else merged[key] = set[key];
  }
  const clean = check(merged) as Record<string, unknown>;
  for (const key of allowed) if (Object.hasOwn(set, key)) ctx.set(target, key, clean[key]);
}

/**
 * 재정의 묶음의 엄격 검사(SPEC-DB-001 REQ-DB-011, design.md §5.3). 새로 생기거나 값이 바뀐 키만 본다:
 * 다섯 DB 밖의 키, 빈 글자 값이면 거부한다. 지금 있던 키를 그대로 두거나 지우는 것(파일에서 온 `duckdb` 등)은 검사하지 않는다.
 * 묶음 모양(객체, 문자열 값)은 이어지는 코덱 검사(sanitize.column)가 본다.
 */
function checkNewOverrides(current: Readonly<Record<string, string>> = {}, next: unknown): void {
  if (!isPlainObject(next)) return;
  for (const key of Object.keys(next)) {
    const value = next[key];
    if (Object.hasOwn(current, key) && current[key] === value) continue;
    if (!isDatabaseId(key)) {
      reject(
        'INVALID_VALUE',
        `Override database ${JSON.stringify(key)} is not one of ${DATABASES.join(', ')}`,
      );
    }
    if (value === '') reject('INVALID_VALUE', `Override for ${key} must not be empty`);
  }
}

function stringList(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    reject('INVALID_VALUE', `${what} must be an array of strings`);
  }
  return value as string[];
}

function position(value: unknown, max: number, what: string): number {
  if (value === undefined) return max;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    reject('INVALID_VALUE', `${what} ${String(value)} is outside 0..${max}`);
  }
  return value;
}

/** 탭 자리의 키는 영역 소속(tableIds) 안이어야 한다(SPEC-AREA-001 design.md §2.1) */
function requireMemberPositions(area: SubjectArea): void {
  const outside = Object.keys(area.positions ?? {}).find((id) => !area.tableIds.includes(id));
  if (outside !== undefined)
    reject('INVALID_VALUE', `Table "${outside}" has a position but is not in the subject area`);
}

/** 영역의 탭 자리·접힘에서 소속에 남은 테이블과 있는 그룹의 것만 남긴다. 남는 것이 없으면 키를 지운다 */
function keepAreaKeys(ctx: CommandContext, area: SubjectArea, tableIds: ReadonlySet<string>): void {
  const groupIds = new Set(ctx.schema.groups.map((g) => g.id));
  for (const [field, ids] of [
    ['positions', tableIds],
    ['collapsedTables', tableIds],
    ['collapsedGroups', groupIds],
  ] as const) {
    const map = area[field];
    if (map === undefined) continue;
    const kept = Object.entries(map).filter(([id]) => ids.has(id));
    ctx.set(
      { kind: 'subjectArea', id: area.id },
      field,
      kept.length === 0 ? undefined : Object.fromEntries(kept),
    );
  }
}

function requireTable(ctx: CommandContext, id: string): Table {
  const table = ctx.findTable(id);
  if (table === undefined) reject('NOT_FOUND', `Table "${String(id)}" does not exist`);
  return table;
}

function requireIn(
  ctx: CommandContext,
  ref: CollectionRef,
  id: string,
  what: string,
): { id: string } {
  const item = ctx.find(ref, id);
  if (item === undefined) reject('NOT_FOUND', `${capitalize(what)} "${String(id)}" does not exist`);
  return item;
}

function requireAbsent(ctx: CommandContext, ref: CollectionRef, id: string, what: string): void {
  if (ctx.find(ref, id) !== undefined)
    reject('DUPLICATE_ID', `${capitalize(what)} "${id}" already exists`);
}

function requireUnique(ids: readonly string[], what: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) reject('DUPLICATE_ID', `${capitalize(what)} "${id}" appears twice`);
    seen.add(id);
  }
}

function requireColumns(ids: readonly string[], available: ReadonlySet<string>): void {
  const missing = ids.find((id) => !available.has(id));
  if (missing !== undefined) reject('NOT_FOUND', `Column "${missing}" does not exist`);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
