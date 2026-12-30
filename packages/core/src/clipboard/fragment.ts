// 클립보드 조각 만들기와 읽기 (REQ-CORE-021, plan.md §D.2, design.md §8). 브라우저 API 없이 동작하는 순수 함수다.
// 시스템 클립보드 연결(copy/paste 이벤트, clipboardData)은 SPEC-ENGINE-001 M2가 맡는다.
// 주 형식은 text/plain의 erd 텍스트, 보조 형식은 application/x-erd-js+json의 봉투(envelope)다.
// 붙여 넣는 텍스트는 신뢰할 수 없는 입력이다: JSON.parse·erd 파서·object-codec만 쓰고(코드 실행 없음), 예외를 호스트로 내보내지 않는다.
import { parseErd, serializeErd } from '../formats/erd/index.js';
import type { ErdSyntaxIssue } from '../formats/erd/index.js';
import { decodeSchemaObject, encodeSchemaObject, isPlainObject } from '../formats/object-codec.js';
import { ownedColumnIds } from '../model/derived-index.js';
import { ErdError } from '../model/errors.js';
import { normalizeOwnedChildColumnIds, normalizeSchema } from '../model/normalize.js';
import { requiresNotNull } from '../model/nullability.js';
import type { CommandRejection } from '../model/commands/types.js';
import type {
  CanvasLineEnd,
  CanvasObject,
  Column,
  JsonValue,
  Relationship,
  Schema,
  Table,
} from '../model/types.js';
import { isLineObject, lineEndRef } from '../model/canvas-objects.js';
import type { LineTargetBoxes } from '../model/commands/context.js';
import { freedLineEnds, modelBox } from '../model/commands/line-ends.js';
import type { TargetBox } from '../render/canvas-geometry.js';
import { validateSchema } from '../model/validate.js';
import { foldedAs } from '../model/fold.js';
import { activeArea, visiblePosition } from '../render/area-position.js';
import type { LoadFinding } from '../model/validate.js';

/** 보조 형식의 MIME 형식 이름 (plan.md §D.2) */
export const CLIPBOARD_JSON_MIME = 'application/x-erd-js+json';
const ENVELOPE_FORMAT = 'erd-js/clipboard';
const ENVELOPE_VERSION = 1;

export interface PastePoint {
  readonly x: number;
  readonly y: number;
}

/** 복사 결과. `text`는 text/plain(erd 텍스트), `json`은 application/x-erd-js+json(봉투)에 쓴다 */
export interface ClipboardFragment {
  readonly text: string;
  readonly json: string;
}

/**
 * 붙여 넣을 입력. 문자열 하나(text/plain 내용) 또는 MIME 형식별 내용.
 * `json`(봉투)을 먼저 읽고, 없거나 읽을 수 없으면 `text`를 읽는다.
 */
export type ClipboardInput =
  string | { readonly json?: string | undefined; readonly text?: string | undefined };

/** 읽어서 붙일 준비가 된 조각 */
export interface FragmentContent {
  /** 테이블과 양 끝이 모두 조각 안에 있는 관계만 담은 스키마. 그룹·주제 영역·소속은 없다 */
  readonly schema: Schema;
  /** 위치의 기준점(선택 영역 왼쪽 위). 위치가 있는 테이블이 없으면 (0, 0) */
  readonly anchor: PastePoint;
  readonly source: 'envelope' | 'erd' | 'json';
  /** 읽은 원문. 같은 조각을 반복해 붙이는지 판단하는 비교 기준이다(design.md §8) */
  readonly key: string;
}

export type PasteFailureCode = 'PARSE_ERROR' | 'INVALID_FRAGMENT' | 'REJECTED';

/** 붙여넣기를 하지 않은 이유. 엔진이 이벤트로 호스트에 알린다 */
export interface PasteFailure {
  readonly code: PasteFailureCode;
  readonly message: string;
  /** erd 문법 오류(1부터 센 줄·열) */
  readonly errors?: readonly ErdSyntaxIssue[];
  /** 조각의 무효 항목(spec.md §2 "유효한 스키마") */
  readonly findings?: readonly LoadFinding[];
  /** 명령 계층의 거부 이유(식별 고리 등) */
  readonly rejection?: CommandRejection;
}

export type FragmentReadResult =
  | { readonly ok: true; readonly fragment: FragmentContent }
  | { readonly ok: false; readonly reason: PasteFailure };

/**
 * 선택한 테이블을 클립보드 조각으로 만든다. 테이블 순서는 모델 순서이고, 같은 선택은 같은 조각이 된다.
 * 없는 테이블 ID는 무시한다. 관계는 양 끝이 모두 선택된 것만 넣고, 그룹·주제 영역·소속·보기 설정·호스트 메타는 넣지 않는다.
 */
export function createClipboardFragment(
  schema: Schema,
  tableIds: Iterable<string>,
  options: {
    readonly instanceId?: string;
    /** 함께 담을 캔버스 물건 ID(SPEC-CANVAS-001 REQ-CAN-022). 없는 ID는 무시한다 */
    readonly objectIds?: Iterable<string>;
    /** 선 끝 대상의 지금 그린 외곽(M6). 조각 밖 대상의 끝을 그 자리의 자유 끝으로 담을 때 쓴다. 없으면 모델 값으로 어림 */
    readonly lineBoxes?: LineTargetBoxes;
    /** 조각 스키마의 `meta`(SPEC-PLUGIN-001 REQ-PLG-014: 플러그인 복사 훅 값 `plugins`). 없으면 메타를 넣지 않는다 */
    readonly meta?: Record<string, JsonValue>;
  } = {},
): ClipboardFragment {
  const selected = new Set(tableIds);
  const objectIds = new Set(options.objectIds ?? []);
  // 선 끝 대상이 조각에 없으면 그 끝을 지금 그린 자리의 자유 끝으로 담는다(M6)
  const inFragment = (ref: string): boolean => selected.has(ref) || objectIds.has(ref);
  const pick = (o: CanvasObject): CanvasObject => {
    if (!isLineObject(o)) return o;
    const boxOf = (id: string): TargetBox | null =>
      options.lineBoxes?.(id, o.area) ?? modelBox(schema, id, o.area);
    const next = freedLineEnds(o, (ref) => !inFragment(ref), boxOf);
    return next === null ? o : { ...o, ...next };
  };
  // 영역 탭에서는 보이는 자리(탭 자리)로 담는다: 기준점과 붙일 때의 상대 배치가 화면과 같다(SPEC-AREA-001 design.md §3.2)
  const area = activeArea(schema);
  const fragment: Schema = isolateFragment(
    schema.tables
      .filter((t) => selected.has(t.id))
      .map((table) => {
        const t = foldedAs('table', table, area);
        const position = visiblePosition(t, area);
        return position === t.position || position === undefined ? t : { ...t, position };
      }),
    schema.relationships,
    objectIds.size === 0
      ? []
      : (schema.canvasObjects ?? []).filter((o) => objectIds.has(o.id)).map(pick),
  );
  if (options.meta) fragment.meta = options.meta;
  const anchor = topLeft(fragment.tables, fragment.canvasObjects);
  const envelope = {
    format: ENVELOPE_FORMAT,
    version: ENVELOPE_VERSION,
    ...(options.instanceId === undefined ? {} : { origin: { instanceId: options.instanceId } }),
    anchor: { x: anchor.x, y: anchor.y },
    schema: encodeSchemaObject(fragment),
  };
  return { text: serializeErd(fragment), json: JSON.stringify(envelope) };
}

// @MX:NOTE: [AUTO] 읽는 순서(design.md §8) — 봉투(json) → text/plain. text/plain은 `{`로 시작하면 JSON(봉투 또는 erd-js 스키마),
// 아니면 erd 텍스트로 읽는다(erd 블록은 `{`로 시작할 수 없으므로 "erd → JSON 순 시도"와 결과가 같다). 봉투가 있지만 읽을 수 없으면
// text/plain으로 넘어간다(보조 형식이 없어도 완전히 동작해야 하므로). 어느 경로든 같은 isolateFragment와 무효 항목 검사를 거친다.
/** 클립보드 입력을 붙일 수 있는 조각으로 읽는다. 읽을 수 없으면 이유를 돌려주고 예외를 던지지 않는다 */
export function readClipboardFragment(input: ClipboardInput): FragmentReadResult {
  try {
    if (typeof input === 'string') return readText(input);
    if (!isPlainObject(input))
      return failure('PARSE_ERROR', 'Clipboard input must be a string or { json, text }');
    const { json, text } = input as { json?: unknown; text?: unknown };
    if (typeof json === 'string') {
      const envelope = readEnvelope(json);
      if (envelope.ok || typeof text !== 'string') return envelope;
    }
    if (typeof text === 'string') return readText(text);
    return failure('PARSE_ERROR', 'Clipboard input has no json or text content');
  } catch (error) {
    // 읽기 경로의 예상하지 못한 오류(지나치게 깊은 중첩 등)도 호스트로 내보내지 않는다.
    return failure('PARSE_ERROR', `Unreadable clipboard content: ${errorMessage(error)}`);
  }
}

/** 던져진 값의 메시지. Error가 아닌 값이 던져져도 문자열로 바꾼다(erd 파서의 attempt()와 같은 규칙) */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readText(text: string): FragmentReadResult {
  if (text.trimStart().startsWith('{')) {
    const value = parseJson(text);
    if (!value.ok) return value;
    if (isPlainObject(value.value) && value.value['format'] === ENVELOPE_FORMAT) {
      return fromEnvelope(value.value, text);
    }
    return fromSchemaValue(value.value, null, 'json', text);
  }
  const parsed = parseErd(text);
  if (parsed.errors.length > 0) {
    const shown = parsed.errors
      .slice(0, 3)
      .map((e) => `line ${e.line}, column ${e.column}: ${e.message}`)
      .join('; ');
    return {
      ok: false,
      reason: { code: 'PARSE_ERROR', message: `Invalid erd text: ${shown}`, errors: parsed.errors },
    };
  }
  return prepare(parsed.schema, null, 'erd', text);
}

function readEnvelope(json: string): FragmentReadResult {
  const value = parseJson(json);
  if (!value.ok) return value;
  return fromEnvelope(value.value, json);
}

function fromEnvelope(value: unknown, key: string): FragmentReadResult {
  if (!isPlainObject(value) || value['format'] !== ENVELOPE_FORMAT) {
    return failure('PARSE_ERROR', `Clipboard JSON is not an ${ENVELOPE_FORMAT} envelope`);
  }
  if (value['version'] !== ENVELOPE_VERSION) {
    return failure(
      'PARSE_ERROR',
      `Unsupported clipboard fragment version ${JSON.stringify(value['version'])}`,
    );
  }
  const anchor = value['anchor'];
  if (!isPlainObject(anchor) || !isFiniteNumber(anchor['x']) || !isFiniteNumber(anchor['y'])) {
    return failure('PARSE_ERROR', 'Clipboard envelope anchor must have finite x and y');
  }
  return fromSchemaValue(value['schema'], { x: anchor['x'], y: anchor['y'] }, 'envelope', key);
}

function fromSchemaValue(
  value: unknown,
  anchor: PastePoint | null,
  source: FragmentContent['source'],
  key: string,
): FragmentReadResult {
  let schema: Schema;
  try {
    schema = normalizeSchema(decodeSchemaObject(value));
  } catch (error) {
    if (error instanceof ErdError) return failure('PARSE_ERROR', error.message);
    throw error;
  }
  return prepare(schema, anchor, source, key);
}

function prepare(
  schema: Schema,
  anchor: PastePoint | null,
  source: FragmentContent['source'],
  key: string,
): FragmentReadResult {
  const fragment = isolateFragment(schema.tables, schema.relationships, schema.canvasObjects ?? []);
  // 조각의 메타는 붙일 문서에 넣지 않고 붙여넣기 훅(옵션 extend)에만 넘긴다(SPEC-PLUGIN-001 REQ-PLG-014)
  if (schema.meta) fragment.meta = schema.meta;
  const invalid = validateSchema(fragment).filter((f) => f.severity === 'invalid');
  if (invalid.length > 0) {
    return {
      ok: false,
      reason: {
        code: 'INVALID_FRAGMENT',
        message: `Clipboard fragment is not a valid schema: ${invalid
          .map((f) => f.message)
          .slice(0, 3)
          .join('; ')}`,
        findings: invalid,
      },
    };
  }
  return {
    ok: true,
    fragment: {
      schema: fragment,
      anchor: anchor ?? topLeft(fragment.tables, fragment.canvasObjects),
      source,
      key,
    },
  };
}

// @MX:NOTE: [AUTO] 조각 잘라 내기 규칙(plan.md §D.2, design.md §8 2·4단계) — 복사와 붙여넣기가 함께 쓴다(같은 입력이면 같은 결과, 두 번 해도 같음).
// (1) 양 끝 테이블이 모두 조각 안에 있는 관계만 남긴다. 바깥 부모를 가리키던 FK 컬럼은 관계가 없어지므로 일반 컬럼이 된다(FK 여부는 관계에서 계산).
//     일반 컬럼이 된 컬럼의 NULL·PK 여부는 그대로 둔다.
// (2) 빠진 관계가 소유하던 컬럼을 남은 관계가 여전히 쓰면 모델 순서가 가장 앞인 그 관계로 소유권을 옮긴다(REQ-CORE-016과 같은 규칙, 컬럼은 지우지 않음).
// (3) 빠진 필수·식별 관계 때문에만 NOT NULL이던 컬럼을 남은 선택 관계가 쓰면 NULL 허용으로 바꾼다(REQ-CORE-018 통합 컬럼 예외가 사라진 경우).
//     원래부터 규칙과 맞지 않던 컬럼(경고 대상)은 바꾸지 않는다.
// (4) 테이블의 groupId를 지운다. 그룹·주제 영역·보기 설정·메타·스키마의 모르는 필드는 조각에 넣지 않는다.
// (5) 캔버스 물건(SPEC-CANVAS-001 REQ-CAN-022)은 영역(area)을 지우고 담는다(붙일 때 지금 탭으로). 물건이 없으면 키를 두지 않는다.
//     M6 선: 끝 대상이 조각에 없으면 그 끝을 자유 끝으로 바꾸는 규칙이 여기 들어간다.
function isolateFragment(
  tables: readonly Table[],
  relationships: readonly Relationship[],
  objects: readonly CanvasObject[] = [],
): Schema {
  const ids = new Set(tables.map((t) => t.id));
  const kept: Relationship[] = [];
  const dropped: Relationship[] = [];
  const keptByChild = new Map<string, Relationship[]>();
  for (const r of relationships) {
    if (ids.has(r.parentTableId) && ids.has(r.childTableId)) {
      kept.push(r);
      keptByChild.set(r.childTableId, [...(keptByChild.get(r.childTableId) ?? []), r]);
    } else if (ids.has(r.childTableId)) {
      dropped.push(r);
    }
  }

  const added = new Map<Relationship, string[]>();
  const released = new Set<string>();
  for (const gone of dropped) {
    for (const columnId of gone.childColumnIds)
      released.add(columnKey(gone.childTableId, columnId));
    for (const columnId of ownedColumnIds(gone)) {
      const users = (keptByChild.get(gone.childTableId) ?? []).filter((r) =>
        r.childColumnIds.includes(columnId),
      );
      const heir = users[0];
      if (heir === undefined) continue;
      if (
        users.some((r) => ownedColumnIds(r).includes(columnId) || added.get(r)?.includes(columnId))
      )
        continue;
      added.set(heir, [...(added.get(heir) ?? []), columnId]);
    }
  }
  const nextRelationships = kept.map((r) => {
    const extra = added.get(r);
    if (extra === undefined) return r;
    return normalizeOwnedChildColumnIds({
      ...r,
      ownedChildColumnIds: [...ownedColumnIds(r), ...extra],
    });
  });

  const release = (column: Column, tableId: string): Column => {
    if (column.nullable || !released.has(columnKey(tableId, column.id))) return column;
    const remaining = nextRelationships.filter((r) => r.childTableId === tableId);
    if (!remaining.some((r) => r.childColumnIds.includes(column.id))) return column;
    if (!requiresNotNull(column, tableId, relationships, null)) return column;
    if (requiresNotNull(column, tableId, remaining, null)) return column;
    return { ...column, nullable: true };
  };
  const nextTables = tables.map((table) => {
    const rest: Table = { ...table, columns: table.columns.map((c) => release(c, table.id)) };
    delete rest.groupId;
    return rest;
  });

  // 선 끝 대상이 조각에 없는 선(손으로 쓴 조각)은 그릴 자리를 알 수 없어 뺀다. 복사는 미리 자유 끝으로 바꿔 담는다
  const objectIdSet = new Set(objects.map((o) => o.id));
  const present = (end: CanvasLineEnd): boolean => {
    const ref = lineEndRef(end);
    return ref === null || ids.has(ref) || objectIdSet.has(ref);
  };
  const nextObjects = objects
    .filter((o) => !isLineObject(o) || (present(o.from) && present(o.to)))
    .map((o) => {
      if (o.area === undefined) return o;
      const rest: CanvasObject = { ...o };
      delete rest.area;
      return rest;
    });

  return {
    version: 1,
    tables: nextTables,
    relationships: nextRelationships,
    groups: [],
    subjectAreas: [],
    ...(nextObjects.length > 0 ? { canvasObjects: nextObjects } : {}),
  };
}

/** 기준점: 위치가 있는 테이블과 물건의 왼쪽 위. 없으면 (0, 0) */
function topLeft(tables: readonly Table[], objects: readonly CanvasObject[] = []): PastePoint {
  let x = Infinity;
  let y = Infinity;
  for (const t of tables) {
    if (t.position === undefined) continue;
    x = Math.min(x, t.position.x);
    y = Math.min(y, t.position.y);
  }
  for (const o of objects) {
    if (isLineObject(o)) {
      // 선은 자유 끝만 본다(붙은 끝은 대상 상자가 기준점에 든다)
      for (const end of [o.from, o.to]) {
        if (!('x' in end)) continue;
        x = Math.min(x, end.x);
        y = Math.min(y, end.y);
      }
      continue;
    }
    x = Math.min(x, o.x);
    y = Math.min(y, o.y);
  }
  return x === Infinity ? { x: 0, y: 0 } : { x, y };
}

function parseJson(
  text: string,
): { ok: true; value: unknown } | { ok: false; reason: PasteFailure } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return failure('PARSE_ERROR', `Invalid JSON: ${(error as Error).message}`);
  }
}

function failure(code: PasteFailureCode, message: string): { ok: false; reason: PasteFailure } {
  return { ok: false, reason: { code, message } };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function columnKey(tableId: string, columnId: string): string {
  return `${tableId}\u0000${columnId}`;
}
