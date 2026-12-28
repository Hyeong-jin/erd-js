// 외부 스키마 교체의 차이 계산 (REQ-CORE-011, design.md §5.3, D-3).
// ID를 기준으로 이전·새 모델을 비교해 기본 변경을 만든다. 같은 ID의 객체는 필드 단위로 비교해 바뀐 필드만 설정하므로,
// 바뀌지 않은 객체는 그대로 남는다(객체 식별 유지 → 엔진이 바뀐 부분만 다시 그림).
import {
  KNOWN_FIELDS,
  decodeSchemaObject,
  encodeSchemaObject,
} from '../../formats/object-codec.js';
import { checkCanvasReferences } from '../canvas-objects.js';
import { normalizeSchema, promoteKnownExtras } from '../normalize.js';
import type { Schema, Table, ViewSettings } from '../types.js';
import { sameValue } from './context.js';
import type { CommandContext } from './context.js';
import type { CollectionRef, ElementRef, Identified } from './ops.js';

const SCHEMA: ElementRef = { kind: 'schema' };

/** 객체 종류의 필드 중 필드 단위로 비교할 것(ID와 요소 배열 제외, 모르는 필드 보관함 포함) */
function scalarFields(known: ReadonlySet<string>, exclude: readonly string[]): string[] {
  return [...known, 'extra'].filter((f) => f !== 'id' && !exclude.includes(f));
}

const FIELDS = {
  schema: scalarFields(KNOWN_FIELDS.schema, [
    'tables',
    'relationships',
    'groups',
    'subjectAreas',
    'canvasObjects',
  ]),
  table: scalarFields(KNOWN_FIELDS.table, ['columns', 'indexes']),
  column: scalarFields(KNOWN_FIELDS.column, []),
  index: scalarFields(KNOWN_FIELDS.index, []),
  relationship: scalarFields(KNOWN_FIELDS.relationship, []),
  group: scalarFields(KNOWN_FIELDS.group, []),
  subjectArea: scalarFields(KNOWN_FIELDS.subjectArea, []),
  canvasObject: scalarFields(KNOWN_FIELDS.canvasObject, []),
};

/** 보기 설정의 subjectAreaId만 바꾼 스키마. 같으면 그 스키마 그대로. 보기 설정이 없으면 기본값(논리명·IE)으로 만든다 */
export function withSubjectArea(schema: Schema, areaId: string | undefined): Schema {
  if (schema.view?.subjectAreaId === areaId) return schema;
  const view: ViewSettings = { ...(schema.view ?? { names: 'logical', notation: 'ie' }) };
  if (areaId === undefined) delete view.subjectAreaId;
  else view.subjectAreaId = areaId;
  return { ...schema, view };
}

/**
 * 호스트가 넘긴 스키마를 검사·복사·정규화한다. 구조가 틀리면 INVALID_SCHEMA 오류를 던진다.
 * `extra`에 든 알려진 필드는 인코드 전에 올린다(SPEC-REL-001 REQ-REL-023, design.md §7.2)
 */
export function prepareSchema(schema: Schema): Schema {
  const next = normalizeSchema(decodeSchemaObject(encodeSchemaObject(promoteKnownExtras(schema))));
  // 캔버스 물건의 ID 겹침·없는 영역은 구조 오류처럼 거부한다(SPEC-CANVAS-001 design.md §2.1)
  checkCanvasReferences(next);
  return next;
}

/**
 * `next`(검사·정규화를 마친 새 스키마)와 같아지도록 문맥에 기본 변경을 기록한다.
 * `keepAutoPosition(tableId)`가 참인 테이블은 새 스키마에 위치가 없을 때 지금의 자동 위치를 지킨다(REQ-CORE-012).
 */
export function diffSchema(
  ctx: CommandContext,
  next: Schema,
  keepAutoPosition: (tableId: string) => boolean,
): void {
  const record = next as unknown as Record<string, unknown>;
  for (const field of FIELDS.schema) ctx.set(SCHEMA, field, record[field]);

  diffCollection(ctx, { kind: 'tables' }, SCHEMA, 'tables', next.tables, (item) =>
    diffTable(ctx, item as Table, keepAutoPosition),
  );
  const simple = [
    ['relationships', 'relationship'],
    ['groups', 'group'],
    ['subjectAreas', 'subjectArea'],
  ] as const;
  for (const [collection, kind] of simple) {
    diffCollection(ctx, { kind: collection }, SCHEMA, collection, next[collection], (item) =>
      diffFields(ctx, { kind, id: item.id }, item, FIELDS[kind]),
    );
  }
  // 캔버스 물건 배열은 선택 필드다(0개이면 키 없음). 한쪽이 없으면 필드를 통째로 둔다·지운다
  const objects = next.canvasObjects;
  if (ctx.schema.canvasObjects === undefined || objects === undefined) {
    ctx.set(SCHEMA, 'canvasObjects', objects);
  } else {
    diffCollection(ctx, { kind: 'canvasObjects' }, SCHEMA, 'canvasObjects', objects, (item) =>
      diffFields(ctx, { kind: 'canvasObject', id: item.id }, item, FIELDS.canvasObject),
    );
  }
}

function diffTable(
  ctx: CommandContext,
  next: Table,
  keepAutoPosition: (id: string) => boolean,
): void {
  const target: ElementRef = { kind: 'table', id: next.id };
  const fields =
    next.position === undefined && keepAutoPosition(next.id)
      ? FIELDS.table.filter((f) => f !== 'position')
      : FIELDS.table;
  diffFields(ctx, target, next, fields);
  diffCollection(
    ctx,
    { kind: 'columns', tableId: next.id },
    target,
    'columns',
    next.columns,
    (item) =>
      diffFields(ctx, { kind: 'column', tableId: next.id, id: item.id }, item, FIELDS.column),
  );
  const currentIndexes = ctx.findTable(next.id)?.indexes;
  if (currentIndexes === undefined || next.indexes === undefined) {
    ctx.set(target, 'indexes', next.indexes);
    return;
  }
  diffCollection(
    ctx,
    { kind: 'indexes', tableId: next.id },
    target,
    'indexes',
    next.indexes,
    (item) => diffFields(ctx, { kind: 'index', tableId: next.id, id: item.id }, item, FIELDS.index),
  );
}

function diffFields(
  ctx: CommandContext,
  target: ElementRef,
  next: object,
  fields: readonly string[],
): void {
  const record = next as Record<string, unknown>;
  for (const field of fields) ctx.set(target, field, record[field]);
}

// @MX:NOTE: [AUTO] 배열 차이 순서 — (1) 새 목록에 없는 요소를 뒤에서부터 삭제 (2) 앞에서부터 위치를 맞추며 새 요소는 추가, 있던 요소는 이동
// (3) 남은 요소마다 필드 비교. 단계 (2)에서 i 앞부분은 이미 새 목록과 같으므로 이동은 항상 뒤에서 앞으로 온다.
// ID가 겹친 배열(불러온 데이터)은 ID로 짝지을 수 없으므로 배열을 통째로 바꾸되, 값이 같은 기존 객체는 다시 쓴다.
function diffCollection(
  ctx: CommandContext,
  ref: CollectionRef,
  container: ElementRef,
  field: string,
  next: readonly Identified[],
  diffItem: (item: Identified) => void,
): void {
  const current = ctx.collection(ref);
  if (hasDuplicateIds(current) || hasDuplicateIds(next)) {
    const pool: (Identified | null)[] = current.slice();
    const value = next.map((item) => {
      const i = pool.findIndex((old) => old !== null && old.id === item.id && sameValue(old, item));
      if (i < 0) return item;
      const reused = pool[i] as Identified;
      pool[i] = null;
      return reused;
    });
    ctx.set(container, field, value);
    return;
  }

  const nextIds = new Set(next.map((item) => item.id));
  for (let i = current.length - 1; i >= 0; i--) {
    const id = (current[i] as Identified).id;
    if (!nextIds.has(id)) ctx.remove(ref, id);
  }
  const currentIds = new Set(current.map((item) => item.id));
  next.forEach((item, i) => {
    if (ctx.collection(ref)[i]?.id === item.id) return;
    if (currentIds.has(item.id)) ctx.move(ref, item.id, i);
    else ctx.add(ref, i, item);
  });
  for (const item of next) if (currentIds.has(item.id)) diffItem(item);
}

function hasDuplicateIds(items: readonly Identified[]): boolean {
  return new Set(items.map((item) => item.id)).size !== items.length;
}
