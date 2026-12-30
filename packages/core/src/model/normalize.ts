// `ownedChildColumnIds` 정규화 (design.md §3.3), 관계 새 필드의 빈 값 정리와 `extra` 승격(SPEC-REL-001 design.md §1.1·§7.2).
import {
  decodePromotedField,
  isPlainObject,
  PROMOTED_FIELDS,
  setOwn,
} from '../formats/object-codec.js';
import type { ObjectKind } from '../formats/object-codec.js';
import { canonicalCanvasObjects } from './canvas-objects.js';
import { canonicalColumnStyles } from './column-style.js';
import { dropEmptyPhysicalTypes } from './data-types.js';
import type { Relationship, Schema } from './types.js';

// @MX:NOTE: [AUTO] 정규화 규칙 — 같은 뜻의 두 모양("필드 없음" = "자식 컬럼 전부를 담은 목록")이 왕복 비교에서 어긋나지 않게 한 모양으로만 보관한다.
// (1) 소유 목록은 childColumnIds 순서를 따른다. (2) 자식 컬럼 전부와 같으면 필드를 생략한다. (3) 비어 있으면(전부 연결) 빈 배열로 둔다.
// (4) 자식 컬럼에 없는 ID는 지우지 않고 원래 순서대로 뒤에 남긴다(불러오기 검사 OWNED_NOT_CHILD가 경고한다).
// 바뀐 것이 없으면 입력 객체를 그대로 돌려준다(객체 식별 유지).
export function normalizeOwnedChildColumnIds(relationship: Relationship): Relationship {
  const owned = relationship.ownedChildColumnIds;
  if (owned === undefined) return relationship;

  const ownedSet = new Set(owned);
  const childSet = new Set(relationship.childColumnIds);
  const inChildOrder = relationship.childColumnIds.filter((id) => ownedSet.has(id));
  const notChild = owned.filter((id) => !childSet.has(id));

  if (notChild.length === 0 && inChildOrder.length === relationship.childColumnIds.length) {
    // 자식 컬럼 전부를 소유 — 필드를 생략한 모양으로 바꾼다.
    const rest = { ...relationship };
    delete rest.ownedChildColumnIds;
    return rest;
  }

  const normalized = [...inChildOrder, ...notChild];
  if (sameIds(normalized, owned)) return relationship;
  return { ...relationship, ownedChildColumnIds: normalized };
}

/**
 * 스키마의 모든 관계에 정규화를 적용하고, 빈 재정의 묶음(`physicalTypes: {}`)을 키 없음으로 바꾼다(SPEC-DB-001 REQ-DB-007).
 * 관계 새 필드의 빈 값도 정리하고(SPEC-REL-001 design.md §1.1), 컬럼 꾸밈을 정규형으로 바꾼다(SPEC-STYLE-001 design.md §3.2).
 * 바뀐 것이 없으면 같은 스키마 객체를 돌려준다.
 */
export function normalizeSchema(schema: Schema): Schema {
  let changed = false;
  const relationships = schema.relationships.map((rel) => {
    const next = cleanRelationshipFields(normalizeOwnedChildColumnIds(rel));
    if (next !== rel) changed = true;
    return next;
  });
  // 캔버스 물건의 바른 꼴(SPEC-CANVAS-001 design.md §2.3.2): 빈 배열은 키 없음, 빈 글·거짓 깃발 키 없음, 도형 모양 채움
  return canonicalCanvasObjects(
    canonicalColumnStyles(dropEmptyPhysicalTypes(changed ? { ...schema, relationships } : schema)),
  );
}

/** 모든 관계의 새 필드 빈 값을 정리한다. 명령 경로(sanitize)가 normalizeSchema 대신 쓴다. 바뀐 것이 없으면 같은 객체 */
export function cleanRelationships(schema: Schema): Schema {
  let changed = false;
  const relationships = schema.relationships.map((rel) => {
    const next = cleanRelationshipFields(rel);
    if (next !== rel) changed = true;
    return next;
  });
  return changed ? { ...schema, relationships } : schema;
}

// @MX:NOTE: [AUTO] 빈 값 정리(SPEC-REL-001 design.md §1.1) — 빈 문자열 constraintName은 키 없음, phrase는 빈 문자열 칸만 지우고
// 남은 칸이 없으면 키를 지운다, route는 값 없는 칸을 지우고 남은 칸이 없으면 키를 지운다. 뜻이 틀린 값('top', -3)은 정리하지 않는다
// (검증 경고 REL_ROUTE_INVALID 몫). 읽기·저장소 생성·외부 교체(normalizeSchema)와 명령(sanitize)의 두 경로가 같은 함수를 쓴다.
/** 관계 하나의 새 필드 빈 값을 정리한다. 바뀐 것이 없으면 같은 객체 */
export function cleanRelationshipFields(rel: Relationship): Relationship {
  let next: Relationship | null = null;
  const edit = (): Relationship => (next ??= { ...rel });
  if (rel.constraintName === '') delete edit().constraintName;
  const phrase = withoutKeys(rel.phrase, (value) => value === '');
  if (phrase === null) delete edit().phrase;
  else if (phrase !== undefined && phrase !== rel.phrase) edit().phrase = phrase;
  const route = withoutKeys(rel.route, (value) => value === undefined);
  if (route === null) delete edit().route;
  else if (route !== undefined && route !== rel.route) edit().route = route;
  return next ?? rel;
}

/** 조건에 맞는 칸을 뺀 사본. 바뀐 칸이 없으면 같은 객체, 남은 칸이 없으면 null, 원래 없으면 undefined */
function withoutKeys<T extends object>(
  value: T | undefined,
  drop: (item: unknown) => boolean,
): T | null | undefined {
  if (value === undefined) return undefined;
  const keys = Object.keys(value);
  const kept = keys.filter((key) => !drop((value as Record<string, unknown>)[key]));
  if (kept.length === 0) return null;
  if (kept.length === keys.length) return value;
  const out = {} as T;
  for (const key of kept) setOwn(out, key, (value as Record<string, unknown>)[key]);
  return out;
}

// @MX:NOTE: [AUTO] 호스트 객체 승격(SPEC-REL-001 REQ-REL-023, design.md §7.2) — 인코드가 `extra`의 알려진 키에서 던지므로
// 저장소 생성·외부 교체(store.ts prepare)는 인코드 전에 이 함수를 부른다. 값은 코덱 규칙으로 검사하고, 틀리면 그 요소 경로를 담은
// INVALID_SCHEMA를 던져 문서 전체를 거부한다(호스트 경로의 구조 오류 처리와 같음). 최상위에 같은 필드가 있으면 최상위 값을 쓴다.
// 대상은 보기 설정, 관계, 주제 영역(탭의 접힘), 테이블마다 컬럼(SPEC-STYLE-001 `style`)이다.
/** 호스트가 넘긴 스키마 객체의 `extra`에서 알려진 필드를 올린다. 모양을 믿지 않으며, 바뀐 것이 없으면 같은 객체 */
export function promoteKnownExtras(schema: Schema): Schema {
  const view: unknown = (schema as { view?: unknown }).view;
  const nextView = promoteElement('view', view, '$.view');
  let out = nextView === view ? schema : ({ ...schema, view: nextView } as Schema);
  const relationships = promoteList(
    (schema as { relationships?: unknown }).relationships,
    '$.relationships',
    (rel, path) => promoteElement('relationship', rel, path),
  );
  if (relationships !== undefined) out = { ...out, relationships } as Schema;
  const subjectAreas = promoteList(
    (schema as { subjectAreas?: unknown }).subjectAreas,
    '$.subjectAreas',
    (area, path) => promoteElement('subjectArea', area, path),
  );
  if (subjectAreas !== undefined) out = { ...out, subjectAreas } as Schema;
  const tables = promoteList((schema as { tables?: unknown }).tables, '$.tables', (table, path) => {
    if (!isPlainObject(table)) return table;
    const columns = promoteList(table['columns'], path + '.columns', (column, columnPath) =>
      promoteElement('column', column, columnPath),
    );
    return columns === undefined ? table : { ...table, columns };
  });
  if (tables !== undefined) out = { ...out, tables } as Schema;
  return out;
}

/** 배열의 항목마다 승격을 적용한다. 배열이 아니거나 바뀐 항목이 없으면 undefined */
function promoteList(
  list: unknown,
  path: string,
  promote: (item: unknown, path: string) => unknown,
): unknown[] | undefined {
  if (!Array.isArray(list)) return undefined;
  let changed = false;
  const next = list.map((item: unknown, i) => {
    const promoted = promote(item, path + '[' + String(i) + ']');
    if (promoted !== item) changed = true;
    return promoted;
  });
  return changed ? next : undefined;
}

function promoteElement(kind: ObjectKind, element: unknown, path: string): unknown {
  if (!isPlainObject(element)) return element;
  const extra = element['extra'];
  if (!isPlainObject(extra)) return element;
  const keys = (PROMOTED_FIELDS[kind] ?? []).filter((key) => Object.hasOwn(extra, key));
  if (keys.length === 0) return element;
  const out: Record<string, unknown> = { ...element };
  const rest: Record<string, unknown> = { ...extra };
  for (const key of keys) {
    const value = rest[key];
    Reflect.deleteProperty(rest, key);
    if (element[key] !== undefined) continue;
    setOwn(out, key, decodePromotedField(kind, key, value, path + '.extra.' + key));
  }
  if (Object.keys(rest).length === 0) Reflect.deleteProperty(out, 'extra');
  else out['extra'] = rest;
  return out;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
