// 캔버스 물건 규칙(SPEC-CANVAS-001 design.md §2.1·§2.3.2): 종류별 필드, 값 범위, 바른 꼴, 다른 요소와의 참조.
// 코덱(object-codec.ts)·명령(commands/handlers.ts)·.erd 파서(formats/erd/parse.ts)·렌더가 같은 표를 쓴다.
// 이 파일은 코덱을 가져오지 않는다(코덱이 이 파일을 가져온다).
import { CANVAS_MIN_HEIGHT } from './canvas-layer.js';
import { ErdError } from './errors.js';
import type {
  CanvasAlign,
  CanvasArrow,
  CanvasBorderWidth,
  CanvasBoxObject,
  CanvasFontSize,
  CanvasLayer,
  CanvasLineEnd,
  CanvasLineObject,
  CanvasLineRoute,
  CanvasObject,
  CanvasObjectKind,
  Schema,
  ShapeKind,
} from './types.js';

export const CANVAS_OBJECT_KINDS: readonly CanvasObjectKind[] = ['note', 'shape', 'text', 'line'];
export const CANVAS_ARROWS: readonly CanvasArrow[] = ['none', 'start', 'end', 'both'];

/** 상자 물건(메모·도형·글자)인가 */
export const isBoxObject = (o: CanvasObject): o is CanvasBoxObject => o.kind !== 'line';
/** 선 물건인가 */
export const isLineObject = (o: CanvasObject): o is CanvasLineObject => o.kind === 'line';
/** 붙은 끝의 대상 ID(자유 끝이면 null) */
export const lineEndRef = (end: CanvasLineEnd): string | null => ('ref' in end ? end.ref : null);
/** 선의 실제 화살촉(없으면 'end') */
export const canvasArrowOf = (o: CanvasLineObject): CanvasArrow => o.arrow ?? 'end';
export const CANVAS_ROUTES: readonly CanvasLineRoute[] = ['straight', 'elbow', 'curve'];
/** 선의 실제 모양(없으면 'straight', K30) */
export const canvasRouteOf = (o: { route?: CanvasLineRoute | undefined }): CanvasLineRoute =>
  o.route ?? 'straight';
export const SHAPE_KINDS: readonly ShapeKind[] = [
  'rect',
  'rounded',
  'ellipse',
  'diamond',
  'cylinder',
];
export const CANVAS_LAYERS: readonly CanvasLayer[] = ['back', 'front'];
export const CANVAS_FONT_SIZES: readonly CanvasFontSize[] = [12, 14, 16, 20, 24, 32];
export const CANVAS_BORDER_WIDTHS: readonly CanvasBorderWidth[] = [1, 2, 4];
export const CANVAS_ALIGNS: readonly CanvasAlign[] = ['left', 'center', 'right'];
/** 상자 물건의 최소 크기(design.md §4.3). 최소 높이·층 규칙은 가벼운 모듈(canvas-layer.ts)에 두고 다시 내보낸다 */
export const CANVAS_MIN_WIDTH = 40;
export { CANVAS_MIN_HEIGHT, canvasLayerOf, defaultCanvasLayer } from './canvas-layer.js';
/** 글 크기 기본값 */
export const CANVAS_DEFAULT_FONT_SIZE: CanvasFontSize = 14;

/** 예약 색 값(SPEC-CANVAS-001 K27): 칠하지 않음. 메모 fill이면 투명 메모, color면 테두리 없음, textColor면 자동 */
export const CANVAS_COLOR_NONE = 'none';

// @MX:NOTE: [AUTO] 글 맞춤 기본값(2026-12-09 사용자 요청): 도형은 가운데, 메모·글자는 왼쪽. 바른 꼴은 정한 align을 지우지 않으므로
// (기본값과 같아도 키를 둔다) 도형의 명시적 left도 읽기·쓰기를 오간다
/** 물건의 실제 글 맞춤(없으면 종류 기본값) */
export function canvasAlignOf(object: Pick<CanvasBoxObject, 'kind' | 'align'>): CanvasAlign {
  return object.align ?? (object.kind === 'shape' ? 'center' : 'left');
}

const COMMON = ['id', 'kind', 'area', 'layer', 'locked', 'extra'] as const;
const TEXT_STYLE = ['text', 'fontSize', 'textColor', 'bold', 'italic', 'align'] as const;
const BOX = ['x', 'y', 'w', 'h', 'fill', 'color', 'borderWidth', 'dashed', ...TEXT_STYLE] as const;

// @MX:NOTE: [AUTO] 종류별 필드 표(design.md §2.3.2) — 받지 않는 필드가 있는 물건은 모델 규칙 위반이다(JSON·YAML은 INVALID_SCHEMA,
// 명령은 거부, .erd는 속성 표가 종류마다 달라 코드 33)
/** 종류마다 받는 필드 */
export const KIND_FIELDS: Readonly<Record<CanvasObjectKind, ReadonlySet<string>>> = {
  note: new Set([...COMMON, ...BOX]),
  shape: new Set([...COMMON, ...BOX, 'shape']),
  text: new Set([...COMMON, 'x', 'y', 'w', ...TEXT_STYLE]),
  line: new Set([...COMMON, 'from', 'to', 'color', 'borderWidth', 'dashed', 'arrow', 'route']),
};

/** 바뀔 수 있는 필드(updateCanvasObject 허용 목록). id·kind는 바꾸지 않는다 */
export const CANVAS_OBJECT_FIELDS = [
  'shape',
  'area',
  'layer',
  'locked',
  'x',
  'y',
  'w',
  'h',
  'text',
  'fill',
  'color',
  'borderWidth',
  'dashed',
  'fontSize',
  'textColor',
  'bold',
  'italic',
  'align',
  'from',
  'to',
  'arrow',
  'route',
  'extra',
] as const;

const FLAGS = ['locked', 'dashed', 'bold', 'italic'] as const;
const NUMBERS = ['x', 'y', 'w', 'h'] as const;

/**
 * 물건 하나의 모델 규칙(필드 모양은 코덱이 이미 봤다): 종류별 필드, 자리·크기, 글 크기·테두리 단계.
 * 틀리면 그 필드 경로를 담은 INVALID_SCHEMA를 던진다. `object`는 코덱이 읽은 알려진 필드만 가진 객체다
 */
export function checkCanvasObject(object: Readonly<Record<string, unknown>>, path: string): void {
  const kind = object['kind'] as CanvasObjectKind;
  const allowed = KIND_FIELDS[kind];
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) invalid(`${path}.${key}`, `a ${kind} has no "${key}"`);
  }
  oneOf(object, 'borderWidth', CANVAS_BORDER_WIDTHS, path);
  if (kind === 'line') return checkLine(object, path);
  const box = kind !== 'text';
  for (const key of box ? NUMBERS : NUMBERS.slice(0, 3)) {
    if (object[key] === undefined) invalid(`${path}.${key}`, 'expected number');
  }
  if ((object['w'] as number) < CANVAS_MIN_WIDTH) {
    invalid(`${path}.w`, `expected a number >= ${CANVAS_MIN_WIDTH}`);
  }
  if (box && (object['h'] as number) < CANVAS_MIN_HEIGHT) {
    invalid(`${path}.h`, `expected a number >= ${CANVAS_MIN_HEIGHT}`);
  }
  oneOf(object, 'fontSize', CANVAS_FONT_SIZES, path);
}

/** 선 끝 모양: 자유 점(x·y 둘 다 수, ref 없음) 또는 붙은 끝(ref 하나). 틀리면 null */
export function lineEndShape(value: unknown): CanvasLineEnd | null {
  if (typeof value !== 'object' || value === null) return null;
  const end = value as Record<string, unknown>;
  const keys = Object.keys(end);
  if (keys.length === 1 && typeof end['ref'] === 'string' && end['ref'] !== '')
    return { ref: end['ref'] };
  if (
    keys.length === 2 &&
    typeof end['x'] === 'number' &&
    typeof end['y'] === 'number' &&
    Number.isFinite(end['x']) &&
    Number.isFinite(end['y'])
  )
    return { x: end['x'], y: end['y'] };
  return null;
}

/** 두 끝이 같은가(같은 점이거나 같은 대상) */
export function sameLineEnds(a: CanvasLineEnd, b: CanvasLineEnd): boolean {
  if ('ref' in a || 'ref' in b) return 'ref' in a && 'ref' in b && a.ref === b.ref;
  return a.x === b.x && a.y === b.y;
}

/** 선 하나의 모양 규칙: 끝 둘이 있고 모양이 맞으며 서로 다르다 */
function checkLine(object: Readonly<Record<string, unknown>>, path: string): void {
  const ends: CanvasLineEnd[] = [];
  for (const key of ['from', 'to'] as const) {
    const end = lineEndShape(object[key]);
    if (end === null)
      invalid(`${path}.${key}`, 'expected {"x": number, "y": number} or {"ref": string}');
    ends.push(end);
  }
  if (sameLineEnds(ends[0] as CanvasLineEnd, ends[1] as CanvasLineEnd))
    invalid(`${path}.to`, 'line ends are the same');
}

function oneOf(
  object: Readonly<Record<string, unknown>>,
  key: string,
  values: readonly number[],
  path: string,
): void {
  const value = object[key];
  if (value !== undefined && !values.includes(value as number)) {
    invalid(`${path}.${key}`, `expected one of ${values.join(', ')}`);
  }
}

function invalid(path: string, message: string): never {
  throw new ErdError('INVALID_SCHEMA', `Invalid schema at ${path}: ${message}`);
}

// @MX:NOTE: [AUTO] 바른 꼴(design.md §2.3.2) — 빈 글은 `text` 키 없음, 거짓 깃발은 키 없음, shape는 `shape` 없으면 'rect', `-0`은 0, 선 route 'straight'는 키 없음(K30).
// 읽기(normalizeSchema)와 명령(sanitize)이 같은 함수를 써서 "아무 글 → 읽기 → 쓰기 → 읽기"가 첫 읽기와 같은 모델이 된다
/** 물건 하나를 바른 꼴로. 바뀐 것이 없으면 같은 객체 */
export function canonicalCanvasObject(object: CanvasObject): CanvasObject {
  let next: Record<string, unknown> | null = null;
  const own = object as unknown as Readonly<Record<string, unknown>>;
  const edit = (): Record<string, unknown> => (next ??= { ...object });
  if (own['text'] === '') delete edit()['text'];
  for (const flag of FLAGS) if (own[flag] === false) Reflect.deleteProperty(edit(), flag);
  if (object.kind === 'shape' && object.shape === undefined) edit()['shape'] = 'rect';
  for (const key of NUMBERS) if (Object.is(own[key], -0)) edit()[key] = 0;
  if (object.kind === 'line') {
    // 직선은 키 없음이 바른 꼴(K30)
    if (object.route === 'straight') delete edit()['route'];
    for (const key of ['from', 'to'] as const) {
      const end = object[key];
      if ('ref' in end || (!Object.is(end.x, -0) && !Object.is(end.y, -0))) continue;
      edit()[key] = { x: end.x === 0 ? 0 : end.x, y: end.y === 0 ? 0 : end.y };
    }
  }
  return (next ?? object) as CanvasObject;
}

/** 모든 물건을 바른 꼴로. 물건이 0개이면 `canvasObjects` 키를 지운다. 바뀐 것이 없으면 같은 스키마 */
export function canonicalCanvasObjects(schema: Schema): Schema {
  const list = schema.canvasObjects;
  if (list === undefined) return schema;
  if (list.length === 0) {
    const rest = { ...schema };
    delete rest.canvasObjects;
    return rest;
  }
  let changed = false;
  const objects = list.map((object) => {
    const next = canonicalCanvasObject(object);
    if (next !== object) changed = true;
    return next;
  });
  return changed ? { ...schema, canvasObjects: objects } : schema;
}

// @MX:NOTE: [AUTO] ID 공간 — 물건 ID는 테이블·컬럼·관계·그룹·주제 영역 ID와도, 다른 물건 ID와도 달라야 한다(design.md §2.1).
// 엔진의 선택·포커스 ID 공간이 하나이기 때문이다. 인덱스 ID는 엔진 ID 공간 밖이라 보지 않는다
/** 물건이 아닌 요소의 ID 집합(테이블·컬럼·관계·그룹·주제 영역) */
export function elementIds(schema: Schema): Set<string> {
  const ids = new Set<string>();
  for (const table of schema.tables) {
    ids.add(table.id);
    for (const column of table.columns) ids.add(column.id);
  }
  for (const rel of schema.relationships) ids.add(rel.id);
  for (const group of schema.groups) ids.add(group.id);
  for (const area of schema.subjectAreas) ids.add(area.id);
  return ids;
}

/**
 * 물건의 참조 규칙(ID 겹침, 없는 영역)을 확인한다. 어기면 그 필드 경로를 담은 INVALID_SCHEMA를 던진다.
 * JSON·YAML 읽기와 저장소 교체가 부른다(.erd 파서는 줄마다 진단으로 걸러 낸다)
 */
export function checkCanvasReferences(schema: Schema): void {
  const objects = schema.canvasObjects;
  if (objects === undefined) return;
  const taken = elementIds(schema);
  const areas = new Set(schema.subjectAreas.map((a) => a.id));
  objects.forEach((object, i) => {
    const path = `$.canvasObjects[${i}]`;
    if (taken.has(object.id)) invalid(`${path}.id`, `id "${object.id}" is already used`);
    taken.add(object.id);
    if (object.area !== undefined && !areas.has(object.area)) {
      invalid(`${path}.area`, `unknown subject area "${object.area}"`);
    }
  });
  objects.forEach((object, i) => {
    if (object.kind !== 'line') return;
    for (const key of ['from', 'to'] as const) {
      const ref = lineEndRef(object[key]);
      if (ref !== null && !lineTargetVisible(schema, object.area, ref)) {
        invalid(
          `$.canvasObjects[${i}].${key}.ref`,
          `line end "${ref}" is not a visible table, note, or shape`,
        );
      }
    }
  });
}

// @MX:NOTE: [AUTO] 선 끝 대상 규칙(design.md D5) — 테이블·메모·도형만, 선의 탭에서 보이는 것만. "전체" 탭(area 없음)은 모든 테이블과
// area 없는 물건이, 영역 탭은 그 영역 tableIds의 테이블과 같은 area 물건이 보인다. 명령·JSON 읽기·.erd 읽기(68)가 같은 규칙을 쓴다
/** 선 끝 대상 ID가 선의 탭(area)에서 보이는 테이블·메모·도형인가 */
export function lineTargetVisible(schema: Schema, area: string | undefined, ref: string): boolean {
  const table = schema.tables.find((t) => t.id === ref);
  if (table) {
    if (area === undefined) return true;
    return schema.subjectAreas.find((a) => a.id === area)?.tableIds.includes(ref) ?? false;
  }
  const target = schema.canvasObjects?.find((o) => o.id === ref);
  if (!target || (target.kind !== 'note' && target.kind !== 'shape')) return false;
  return target.area === area;
}
