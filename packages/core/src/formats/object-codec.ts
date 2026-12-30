// 스키마 ↔ 일반 객체 변환 (JSON·YAML 공용, 설계 문서 §4.3 "JSON과 같은 구조").
//
// - 읽기(decode): 알려진 필드는 타입을 확인해 모델 필드로, 나머지 키는 `extra`로 옮긴다(design.md §3.1).
// - 쓰기(encode): 알려진 필드는 정해진 순서로, `extra`의 키는 사전 순으로 같은 객체 안에 펼쳐 쓴다.
//   모르는 필드와 meta 안의 객체 키도 재귀적으로 사전 순으로 다시 쓴다. 같은 모델이면 같은 텍스트가 된다(REQ-CORE-006).
// - 신뢰할 수 없는 입력에서 온 키는 Object.defineProperty로 "자기 속성"으로만 만든다.
//   `__proto__` 같은 키가 프로토타입을 바꾸지 못한다.
// 필드 목록(SPECS)은 types.ts의 인터페이스와 1:1로 맞춘다. 순서가 곧 출력 순서다.
import { checkCanvasObject } from '../model/canvas-objects.js';
import { ErdError } from '../model/errors.js';
import { setOwn } from '../model/own-property.js';
import type { JsonValue, Schema, UnknownFields } from '../model/types.js';

// setOwn은 탭 자리 맵 쓰기와 함께 쓰려고 model/own-property.ts로 옮겼다. 기존 import 경로는 그대로 둔다
export { setOwn };

// 'stringRecord'는 값이 모두 문자열인 객체(재정의 묶음, SPEC-DB-001 design.md §5.2)다. 키는 쓸 때 사전 순이다
type Field =
  | {
      key: string;
      kind: 'string' | 'number' | 'boolean' | 'strings' | 'numbers' | 'record' | 'stringRecord';
      optional?: true;
    }
  | { key: string; kind: 'enum'; values: readonly string[]; optional?: true }
  | { key: string; kind: 'literal'; value: number }
  | { key: string; kind: 'object' | 'array'; spec: Spec; optional?: true }
  // 테이블 ID → 자리 맵(SPEC-AREA-001 탭 자리). 키 차례는 같은 객체의 `order` 배열(tableIds) 차례, 빈 맵은 키 없음
  | { key: string; kind: 'positions'; order: string; optional: true }
  // ID → 참·거짓 맵(영역 탭의 접힘). 빈 맵은 키 없음
  | { key: string; kind: 'flags'; optional: true };

interface Spec {
  readonly fields: readonly Field[];
  readonly known: ReadonlySet<string>;
  /** 필드 모양 검사 뒤의 객체 단위 규칙(캔버스 물건의 종류별 필드 등). 알려진 필드만 가진 객체를 받는다 */
  readonly check?: (object: PlainObject, path: string) => void;
}

function spec(fields: readonly Field[], check?: Spec['check']): Spec {
  return { fields, known: new Set(fields.map((f) => f.key)), ...(check ? { check } : {}) };
}

const POSITION = spec([
  { key: 'x', kind: 'number' },
  { key: 'y', kind: 'number' },
]);

const VIEWPORT = spec([
  { key: 'x', kind: 'number' },
  { key: 'y', kind: 'number' },
  { key: 'zoom', kind: 'number' },
]);

// SPEC-STYLE-001 컬럼 꾸밈(design.md §3.1). 색은 열거형이 아닌 문자열: 팔레트 밖 이름이 든 문서 전체를 거부하지 않는다(DS3)
const COLUMN_STYLE = spec([
  { key: 'bold', kind: 'boolean', optional: true },
  { key: 'italic', kind: 'boolean', optional: true },
  { key: 'underline', kind: 'boolean', optional: true },
  { key: 'strike', kind: 'boolean', optional: true },
  { key: 'color', kind: 'string', optional: true },
  { key: 'fill', kind: 'string', optional: true },
]);

const COLUMN = spec([
  { key: 'id', kind: 'string' },
  { key: 'logicalName', kind: 'string', optional: true },
  { key: 'physicalName', kind: 'string' },
  { key: 'dataType', kind: 'string' },
  { key: 'length', kind: 'number', optional: true },
  { key: 'precision', kind: 'number', optional: true },
  { key: 'scale', kind: 'number', optional: true },
  // DB별 물리 타입 재정의(SPEC-DB-001 REQ-DB-004·007). DB 키는 열거형이 아닌 아무 문자열이다(미래 방언 값 보존, REQ-DB-009)
  { key: 'physicalTypes', kind: 'stringRecord', optional: true },
  { key: 'nullable', kind: 'boolean' },
  { key: 'primaryKey', kind: 'boolean' },
  { key: 'unique', kind: 'boolean', optional: true },
  { key: 'autoIncrement', kind: 'boolean', optional: true },
  { key: 'defaultValue', kind: 'string', optional: true },
  { key: 'comment', kind: 'string', optional: true },
  { key: 'style', kind: 'object', spec: COLUMN_STYLE, optional: true },
]);

const INDEX = spec([
  { key: 'id', kind: 'string' },
  { key: 'name', kind: 'string' },
  { key: 'columnIds', kind: 'strings' },
  { key: 'unique', kind: 'boolean', optional: true },
]);

const TABLE = spec([
  { key: 'id', kind: 'string' },
  { key: 'logicalName', kind: 'string', optional: true },
  { key: 'physicalName', kind: 'string' },
  { key: 'comment', kind: 'string', optional: true },
  { key: 'columns', kind: 'array', spec: COLUMN },
  { key: 'indexes', kind: 'array', spec: INDEX, optional: true },
  { key: 'position', kind: 'object', spec: POSITION, optional: true },
  { key: 'color', kind: 'string', optional: true },
  { key: 'collapsed', kind: 'boolean', optional: true },
  { key: 'groupId', kind: 'string', optional: true },
]);

// SPEC-REL-001 관계 새 필드(design.md §1.1). 옆면은 열거형이 아닌 문자열: 모르는 값이 든 문서 전체를 거부하지 않는다
const PHRASE = spec([
  { key: 'parent', kind: 'string', optional: true },
  { key: 'child', kind: 'string', optional: true },
]);

const SIDE_PINS = spec([
  { key: 'parentSide', kind: 'string', optional: true },
  { key: 'parentAt', kind: 'number', optional: true },
  { key: 'childSide', kind: 'string', optional: true },
  { key: 'childAt', kind: 'number', optional: true },
  { key: 'bends', kind: 'numbers', optional: true },
]);

const ROUTE = spec([
  { key: 'parentSide', kind: 'string', optional: true },
  { key: 'childSide', kind: 'string', optional: true },
  { key: 'laneOffset', kind: 'number', optional: true },
  { key: 'crossOffset', kind: 'number', optional: true },
  { key: 'childLaneOffset', kind: 'number', optional: true },
  { key: 'sides', kind: 'object', spec: SIDE_PINS, optional: true },
]);

const RELATIONSHIP = spec([
  { key: 'id', kind: 'string' },
  { key: 'name', kind: 'string', optional: true },
  { key: 'parentTableId', kind: 'string' },
  { key: 'parentColumnIds', kind: 'strings' },
  { key: 'childTableId', kind: 'string' },
  { key: 'childColumnIds', kind: 'strings' },
  { key: 'ownedChildColumnIds', kind: 'strings', optional: true },
  { key: 'identifying', kind: 'boolean' },
  {
    key: 'parentCardinality',
    kind: 'enum',
    values: ['one', 'zeroOrOne', 'zeroOrMany', 'oneOrMany'],
  },
  {
    key: 'childCardinality',
    kind: 'enum',
    values: ['zeroOrMany', 'oneOrMany', 'one', 'zeroOrOne'],
  },
  { key: 'onDelete', kind: 'string', optional: true },
  { key: 'onUpdate', kind: 'string', optional: true },
  { key: 'constraintName', kind: 'string', optional: true },
  { key: 'phrase', kind: 'object', spec: PHRASE, optional: true },
  { key: 'route', kind: 'object', spec: ROUTE, optional: true },
]);

const GROUP = spec([
  { key: 'id', kind: 'string' },
  { key: 'name', kind: 'string' },
  { key: 'color', kind: 'string', optional: true },
  { key: 'fill', kind: 'string', optional: true },
  { key: 'collapsed', kind: 'boolean', optional: true },
]);

const SUBJECT_AREA = spec([
  { key: 'id', kind: 'string' },
  { key: 'name', kind: 'string' },
  { key: 'tableIds', kind: 'strings' },
  // 탭 자리(SPEC-AREA-001 design.md §2.1). 키가 tableIds 안인지는 명령(handlers.ts)과 검사(validate.ts)가 본다
  { key: 'positions', kind: 'positions', order: 'tableIds', optional: true },
  { key: 'collapsedTables', kind: 'flags', optional: true },
  { key: 'collapsedGroups', kind: 'flags', optional: true },
]);

const VIEW = spec([
  { key: 'names', kind: 'enum', values: ['logical', 'physical', 'both'] },
  { key: 'notation', kind: 'enum', values: ['ie', 'idef1x'] },
  // 키 없음 = 정하지 않음(모든 항목 보임), 빈 배열 = 모두 숨김. 둘을 구분해 그대로 오간다(SPEC-ENGINE-001 M6c)
  { key: 'visibleFields', kind: 'strings', optional: true },
  { key: 'viewport', kind: 'object', spec: VIEWPORT, optional: true },
  { key: 'subjectAreaId', kind: 'string', optional: true },
  // 테이블 그림자: 참·거짓·키 없음 세 상태를 그대로 오간다(SPEC-ENGINE-001 T-080)
  { key: 'tableShadow', kind: 'boolean', optional: true },
  // 관계 라벨: 참·거짓·키 없음 세 상태를 그대로 오간다(SPEC-REL-001 REQ-REL-021). .erd는 @ext view 줄
  { key: 'relationshipLabels', kind: 'boolean', optional: true },
  // 관계선을 네 변에 나눠 붙이기: 세 상태를 그대로 오간다. .erd는 @ext view 줄
  { key: 'relationshipSides', kind: 'boolean', optional: true },
]);

// 선 끝(SPEC-CANVAS-001 M6): 자유 점 {x, y} 또는 붙은 대상 {ref}. 어느 꼴인지는 checkCanvasObject가 본다
const LINE_END = spec([
  { key: 'x', kind: 'number', optional: true },
  { key: 'y', kind: 'number', optional: true },
  { key: 'ref', kind: 'string', optional: true },
]);

// SPEC-CANVAS-001 캔버스 물건(design.md §2.1·§2.2). 필드는 모두 선택으로 두고, 종류별 필드·필수 자리·값 단계는
// checkCanvasObject(model/canvas-objects.ts)가 본다. 색은 열거형이 아닌 문자열(팔레트 이름이나 #RRGGBB)
const CANVAS_OBJECT = spec(
  [
    { key: 'id', kind: 'string' },
    { key: 'kind', kind: 'enum', values: ['note', 'shape', 'text', 'line'] },
    {
      key: 'shape',
      kind: 'enum',
      values: ['rect', 'rounded', 'ellipse', 'diamond', 'cylinder'],
      optional: true,
    },
    { key: 'area', kind: 'string', optional: true },
    { key: 'layer', kind: 'enum', values: ['back', 'front'], optional: true },
    { key: 'locked', kind: 'boolean', optional: true },
    { key: 'x', kind: 'number', optional: true },
    { key: 'y', kind: 'number', optional: true },
    { key: 'w', kind: 'number', optional: true },
    { key: 'h', kind: 'number', optional: true },
    { key: 'text', kind: 'string', optional: true },
    { key: 'fill', kind: 'string', optional: true },
    { key: 'color', kind: 'string', optional: true },
    { key: 'borderWidth', kind: 'number', optional: true },
    { key: 'dashed', kind: 'boolean', optional: true },
    { key: 'fontSize', kind: 'number', optional: true },
    { key: 'textColor', kind: 'string', optional: true },
    { key: 'bold', kind: 'boolean', optional: true },
    { key: 'italic', kind: 'boolean', optional: true },
    { key: 'align', kind: 'enum', values: ['left', 'center', 'right'], optional: true },
    // 선(M6): 끝 둘과 화살촉
    { key: 'from', kind: 'object', spec: LINE_END, optional: true },
    { key: 'to', kind: 'object', spec: LINE_END, optional: true },
    { key: 'arrow', kind: 'enum', values: ['none', 'start', 'end', 'both'], optional: true },
    // 선 모양(K30): 없으면 직선
    { key: 'route', kind: 'enum', values: ['straight', 'elbow', 'curve'], optional: true },
  ],
  checkCanvasObject,
);

const SCHEMA = spec([
  { key: 'version', kind: 'literal', value: 1 },
  // 대상 DB(SPEC-DB-001 REQ-DB-003·007). 열거형으로 두지 않는다: 미래 방언 값이 든 문서 전체를 거부하지 않게(REQ-DB-009, design.md §5.2)
  { key: 'target', kind: 'string', optional: true },
  { key: 'tables', kind: 'array', spec: TABLE },
  { key: 'relationships', kind: 'array', spec: RELATIONSHIP },
  { key: 'groups', kind: 'array', spec: GROUP },
  { key: 'subjectAreas', kind: 'array', spec: SUBJECT_AREA },
  // 0개이면 키가 없다(빈 배열은 normalizeSchema가 지운다, SPEC-CANVAS-001 design.md §2.3.2)
  { key: 'canvasObjects', kind: 'array', spec: CANVAS_OBJECT, optional: true },
  { key: 'view', kind: 'object', spec: VIEW, optional: true },
  { key: 'meta', kind: 'record', optional: true },
]);

type PlainObject = Record<string, unknown>;

/** 객체 종류별 알려진 필드 이름. 다른 형식(erd)이 모르는 필드와 알려진 필드의 충돌을 같은 기준으로 가린다. */
export const KNOWN_FIELDS = {
  schema: SCHEMA.known,
  table: TABLE.known,
  column: COLUMN.known,
  index: INDEX.known,
  relationship: RELATIONSHIP.known,
  group: GROUP.known,
  subjectArea: SUBJECT_AREA.known,
  view: VIEW.known,
  position: POSITION.known,
  viewport: VIEWPORT.known,
  canvasObject: CANVAS_OBJECT.known,
  lineEnd: LINE_END.known,
} as const;

export type ObjectKind = keyof typeof KNOWN_FIELDS;

// @MX:NOTE: [AUTO] 승격 대상 표 — 관계 새 필드(SPEC-REL-001 결정 D1), 보기 설정 relationshipLabels, 컬럼 꾸밈 `style`
// (SPEC-STYLE-001 결정 9: 컬럼 줄 속성으로 쓰면 옛 빌드가 컬럼 전체를 잃으므로 `@ext <테이블>.<컬럼>` 줄로 쓴다).
// 여기 넣은 키는 .erd 읽기(parse.ts promoteExt)·쓰기(serialize.ts writeExtras)·호스트 객체 승격(normalize.ts)이 함께 따른다.
/**
 * 옛 빌드가 모르는 필드(`extra`)로 보관했을 수 있는 알려진 필드(SPEC-REL-001 결정 D1, design.md §7.2).
 * 읽는 쪽이 `extra`에서 찾으면 코덱 규칙으로 검사해 필드로 올리고, `.erd` 쓰기는 이 필드를 `@ext` 줄에 함께 쓴다.
 * 보기 설정은 `relationshipLabels`(M4)와 `relationshipSides`, 컬럼은 꾸밈 `style`(SPEC-STYLE-001),
 * 주제 영역은 탭의 접힘이다
 */
export const PROMOTED_FIELDS: Readonly<Partial<Record<ObjectKind, readonly string[]>>> = {
  relationship: ['constraintName', 'phrase', 'route'],
  view: ['relationshipLabels', 'relationshipSides'],
  column: ['style'],
  // 영역 줄의 속성으로 쓰면 옛 빌드가 영역 줄 전체를 잃는다
  subjectArea: ['collapsedTables', 'collapsedGroups'],
};

const SPEC_OF: Readonly<Partial<Record<ObjectKind, Spec>>> = {
  relationship: RELATIONSHIP,
  view: VIEW,
  column: COLUMN,
  subjectArea: SUBJECT_AREA,
};

function promotedField(kind: ObjectKind, key: string): Field {
  const field = SPEC_OF[kind]?.fields.find((f) => f.key === key);
  if (field === undefined) throw new Error(`erd-js internal error: no promoted field ${key}`);
  return field;
}

/**
 * 승격 대상 필드 하나의 값을 코덱 규칙으로 읽는다(모양 검사). 틀리면 `path`를 담은 `INVALID_SCHEMA` 오류를 던진다.
 * 돌려준 값은 자기 속성만 가진 새 값이다
 */
export function decodePromotedField(
  kind: ObjectKind,
  key: string,
  value: unknown,
  path: string,
): unknown {
  return decodeField(value, promotedField(kind, key), path);
}

/** 요소의 승격 대상 필드를 코덱 규칙으로 쓴 일반 객체(값이 있는 필드만). `.erd`의 `@ext` 줄이 `extra`와 합쳐 쓴다 */
export function encodePromotedFields(
  kind: ObjectKind,
  element: Readonly<Record<string, unknown>>,
  path: string,
): PlainObject {
  const out: PlainObject = {};
  for (const key of PROMOTED_FIELDS[kind] ?? []) {
    const value = element[key];
    if (value === undefined) continue;
    setOwn(out, key, encodeField(value, promotedField(kind, key), path + '.' + key));
  }
  return out;
}

/** 일반 객체(JSON.parse·YAML 결과)를 스키마로 읽는다. 구조가 틀리면 위치를 담은 `INVALID_SCHEMA` 오류를 던진다. */
export function decodeSchemaObject(value: unknown): Schema {
  return decodeObject(value, SCHEMA, '$') as unknown as Schema;
}

/** 스키마를 결정적 키 순서의 일반 객체로 쓴다. 값이 모델 타입과 맞지 않으면 `INVALID_SCHEMA` 오류를 던진다. */
export function encodeSchemaObject(schema: Schema): PlainObject {
  return encodeObject(schema, SCHEMA, '$');
}

function decodeObject(value: unknown, s: Spec, path: string): PlainObject {
  const input = expectPlainObject(value, path);
  const out: PlainObject = {};
  for (const field of s.fields) {
    const raw = input[field.key];
    if (raw === undefined) {
      if (field.kind === 'literal' || field.optional !== true) {
        fail(`${path}.${field.key}`, describeExpected(field));
      }
      continue;
    }
    const decoded = decodeField(raw, field, `${path}.${field.key}`, input);
    // 빈 탭 자리 맵만 undefined가 된다(키 없음으로 정규화)
    if (decoded !== undefined) setOwn(out, field.key, decoded);
  }
  s.check?.(out, path);
  let extra: UnknownFields | undefined;
  for (const key of Object.keys(input)) {
    if (s.known.has(key)) continue;
    extra ??= {};
    setOwn(extra, key, input[key]);
  }
  if (extra !== undefined) setOwn(out, 'extra', extra);
  return out;
}

function decodeField(raw: unknown, field: Field, path: string, owner?: PlainObject): unknown {
  switch (field.kind) {
    case 'object':
      return decodeObject(raw, field.spec, path);
    case 'positions':
      return positionMap(raw, owner?.[field.order], path, decodeObject);
    case 'array':
      return expectArray(raw, path).map((item, i) =>
        decodeObject(item, field.spec, `${path}[${i}]`),
      );
    case 'record':
      // meta는 값을 해석하지 않고 그대로 보존한다(JSON.parse 결과는 이미 자기 속성만 가진다).
      return expectPlainObject(raw, path);
    case 'stringRecord':
      return typedRecord(raw, path, false, 'string');
    case 'flags':
      return nonEmpty(typedRecord(raw, path, false, 'boolean'));
    default:
      return checkScalar(raw, field, path);
  }
}

/**
 * 테이블 ID → 자리 맵을 자기 속성만 가진 새 객체로 옮긴다(SPEC-AREA-001 design.md §2.1). 키 차례는 `order`(tableIds)
 * 차례이고, 그 밖의 키는 원래 차례로 뒤에 둔다(소속 검사는 명령·validate가 한다). 빈 맵이면 undefined(키 없음)
 */
function positionMap(
  raw: unknown,
  order: unknown,
  path: string,
  convert: (value: unknown, s: Spec, path: string) => PlainObject,
): PlainObject | undefined {
  const input = expectPlainObject(raw, path);
  const keys = Object.keys(input);
  // 키 찾기는 Set으로 한다(배열 includes면 테이블 수의 제곱, SPEC-AREA-001 감사 F2)
  const own = new Set(keys);
  const first = Array.isArray(order) ? order.filter((id) => own.has(id as string)) : [];
  const sorted = [...new Set([...(first as string[]), ...keys])];
  if (sorted.length === 0) return undefined;
  const out: PlainObject = {};
  for (const key of sorted)
    setOwn(out, key, convert(input[key], POSITION, `${path}[${JSON.stringify(key)}]`));
  return out;
}

/** 값이 모두 문자열인 객체를 자기 속성만 가진 새 객체로 복사한다. sorted면 키를 사전 순으로 쓴다 */
function typedRecord(
  raw: unknown,
  path: string,
  sorted: boolean,
  type: 'string' | 'boolean',
): PlainObject {
  const input = expectPlainObject(raw, path);
  const out: PlainObject = {};
  const keys = Object.keys(input);
  for (const key of sorted ? keys.sort() : keys) {
    const value = input[key];
    if (typeof value !== type) fail(`${path}[${JSON.stringify(key)}]`, type);
    setOwn(out, key, value);
  }
  return out;
}

const nonEmpty = (map: PlainObject): PlainObject | undefined =>
  Object.keys(map).length === 0 ? undefined : map;

function encodeObject(value: unknown, s: Spec, path: string): PlainObject {
  const input = expectPlainObject(value, path);
  const out: PlainObject = {};
  for (const field of s.fields) {
    const raw = input[field.key];
    if (raw === undefined) {
      if (field.kind === 'literal' || field.optional !== true) {
        fail(`${path}.${field.key}`, describeExpected(field));
      }
      continue;
    }
    const encoded = encodeField(raw, field, `${path}.${field.key}`, input);
    if (encoded !== undefined) setOwn(out, field.key, encoded);
  }
  s.check?.(out, path);
  const extra = input['extra'];
  if (extra !== undefined) {
    const extraObject = expectPlainObject(extra, `${path}.extra`);
    for (const key of Object.keys(extraObject).sort()) {
      if (s.known.has(key)) {
        throw new ErdError(
          'INVALID_SCHEMA',
          `${path}: unknown field "${key}" collides with a known field`,
        );
      }
      setOwn(out, key, canonicalJson(extraObject[key], `${path}.extra[${JSON.stringify(key)}]`));
    }
  }
  return out;
}

function encodeField(raw: unknown, field: Field, path: string, owner?: PlainObject): unknown {
  switch (field.kind) {
    case 'object':
      return encodeObject(raw, field.spec, path);
    case 'positions':
      return positionMap(raw, owner?.[field.order], path, encodeObject);
    case 'array':
      return expectArray(raw, path).map((item, i) =>
        encodeObject(item, field.spec, `${path}[${i}]`),
      );
    case 'record':
      return canonicalJson(expectPlainObject(raw, path), path);
    case 'stringRecord':
      return typedRecord(raw, path, true, 'string');
    case 'flags':
      return nonEmpty(typedRecord(raw, path, true, 'boolean'));
    case 'strings':
    case 'numbers':
      return [...(checkScalar(raw, field, path) as unknown[])];
    default:
      return checkScalar(raw, field, path);
  }
}

/** 문자열·숫자·불리언·문자열 배열·열거값·상수를 확인하고 그대로 돌려준다. */
function checkScalar(raw: unknown, field: Field, path: string): unknown {
  switch (field.kind) {
    case 'string':
    case 'boolean':
      if (typeof raw !== field.kind) fail(path, field.kind);
      return raw;
    case 'number':
      if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(path, 'number');
      return raw;
    case 'strings':
    case 'numbers': {
      const kind = field.kind === 'strings' ? 'string' : 'number';
      expectArray(raw, path).forEach((item, i) => {
        if (typeof item !== kind || (kind === 'number' && !Number.isFinite(item))) {
          fail(`${path}[${i}]`, kind);
        }
      });
      return raw;
    }
    case 'enum':
      if (typeof raw !== 'string' || !field.values.includes(raw)) {
        fail(path, describeExpected(field));
      }
      return raw;
    case 'literal':
      if (raw !== field.value) fail(path, describeExpected(field));
      return raw;
    default:
      throw new Error(`unreachable field kind at ${path}`);
  }
}

/**
 * JSON 값을 키가 사전 순인 새 값으로 다시 만든다.
 * JSON으로 표현할 수 없는 값(undefined, 함수, NaN·Infinity 등)은 조용히 잃지 않도록 거부한다.
 * erd 직렬화기도 `@meta`·`@ext` 줄을 쓸 때 같은 규칙을 쓴다.
 */
export function canonicalJson(value: unknown, path: string): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(path, 'finite number');
    return value;
  }
  if (Array.isArray(value)) return value.map((item, i) => canonicalJson(item, `${path}[${i}]`));
  if (isPlainObject(value)) {
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(value).sort()) {
      setOwn(out, key, canonicalJson(value[key], `${path}[${JSON.stringify(key)}]`));
    }
    return out;
  }
  return fail(path, 'JSON value');
}

export function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function expectPlainObject(value: unknown, path: string): PlainObject {
  if (!isPlainObject(value)) fail(path, 'object');
  return value;
}

function expectArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, 'array');
  return value;
}

function describeExpected(field: Field): string {
  switch (field.kind) {
    case 'enum':
      return `one of ${field.values.join(', ')}`;
    case 'literal':
      return String(field.value);
    case 'strings':
    case 'array':
      return 'array';
    case 'record':
    case 'stringRecord':
    case 'positions':
    case 'flags':
      return 'object';
    default:
      return field.kind;
  }
}

function fail(path: string, expected: string): never {
  throw new ErdError('INVALID_SCHEMA', `Invalid schema at ${path}: expected ${expected}`);
}
