// 플러그인 문서 데이터 규약(SPEC-PLUGIN-001 REQ-PLG-005~007, design.md §4, S-4·S-21).
// 읽기(이관·읽기 전용), 쓰기 명령 만들기(대상마다 명령 하나로 합침), 문서 의존 표시. 순수 함수이고 저장소를 건드리지 않는다.
// 오류는 던지지 않고 결과 객체로 낸다(S-18).
import type {
  ColumnPatch,
  Command,
  RelationshipPatch,
  TablePatch,
} from '../model/commands/types.js';
import type { Column, JsonValue, Relationship, Schema, Table } from '../model/types.js';
import { isPlainObject, type PluginReasonCode } from './manifest.js';
import type { SchemaSnapshot } from './snapshot.js';

// @MX:NOTE: [AUTO] 예약 키 `plugins` — 문서는 `meta.plugins[id] = { version, value? }`, 요소는 `extra.plugins[id] = { version, value }`.
// 엔진의 알려진 필드·승격 필드가 아니므로(object-codec.ts KNOWN_FIELDS·PROMOTED_FIELDS) `@meta`·`@ext` 줄의 모르는 키로 쓰이고,
// 옛 빌드도 그 줄을 그대로 보존한다(오류 53·54·55 없음, design.md S-5). 새 `.erd` 줄 종류를 만들지 않는 근거다
/** 플러그인 데이터를 담는 예약 키 */
export const PLUGINS_KEY = 'plugins';

/** 플러그인 데이터가 붙는 곳(design.md §3.4). `document`는 `id`가 없다 */
export type DataScope = 'document' | 'table' | 'column' | 'relationship';

/** 실패 이유: 이유 코드와 사람이 읽는 영어 문장 */
export interface PluginFailureReason {
  readonly code: PluginReasonCode;
  readonly message: string;
}

/** 쓰기 항목 하나(design.md §3.5 `pluginDataCommands`) */
export interface PluginDataEntry {
  readonly pluginId: string;
  readonly scope: DataScope;
  /** 대상 요소 id(`document`면 없음) */
  readonly id?: string;
  /** 새 값. 없으면 플러그인 키는 그대로 두고 `set`만 보탠다 */
  readonly value?: JsonValue;
  /** 같은 대상의 엔진 필드 묶음. `meta`·`extra`는 넣을 수 없다(`data-engine-key`) */
  readonly set?: Readonly<Record<string, unknown>>;
}

/** 플러그인 붙여넣기 훅이 돌려주는 쓰기 하나(plugin-api `PluginDataWrite`와 같은 모양: 쓰기 항목에서 `pluginId`를 뺀 것) */
export type PluginClipboardWrite = Omit<PluginDataEntry, 'pluginId'>;

/** 플러그인 하나의 복사·붙여넣기 훅(plugin-api `PluginClipboardHooks`와 같은 모양, REQ-PLG-014) */
export interface PluginClipboardHooks {
  /** 복사할 때 함께 실을 자기 문서 데이터. undefined면 싣지 않는다 */
  readonly copy?: (schema: SchemaSnapshot, tableIds: readonly string[]) => JsonValue | undefined;
  /** 붙여넣기 전 스키마와 실린 자기 값을 받아 쓰기 목록을 낸다 */
  readonly paste?: (schema: SchemaSnapshot, payload: JsonValue) => readonly PluginClipboardWrite[];
}

/** 쓰기 명령 만들기 결과 */
export type PluginDataCommandsResult =
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly reason: PluginFailureReason };

/** 읽기에 필요한 플러그인 정보: id, 선언 파일 `data.version`, 기여한 `migrate` */
export interface PluginDataSource {
  readonly id: string;
  readonly version: number;
  readonly migrate?: ((value: JsonValue, fromVersion: number) => JsonValue) | undefined;
}

/** 읽기 결과. 저장 판이 선언 판보다 새것이면 `readOnly` */
export type PluginDataReadResult =
  | { readonly ok: true; readonly value: JsonValue | undefined; readonly readOnly: boolean }
  | { readonly ok: false; readonly reason: PluginFailureReason };

type JsonRecord = Record<string, JsonValue>;

/** 플러그인 id 비교: UTF-16 코드 단위(로캘과 무관, design.md S-24) */
export const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const fail = (
  code: PluginReasonCode,
  message: string,
): { ok: false; reason: PluginFailureReason } => ({
  ok: false,
  reason: { code, message },
});

// @MX:NOTE: [AUTO] model/own-property.ts setOwn과 같은 일을 한다. 그것을 import하면 공유 청크 내보내기 목록이 바뀌어
// createErd +7 B, /model +11 B가 된다(M2에서 재어 확인, M1 isPlainObject와 같은 까닭). 그래서 여기 따로 둔다
/** `__proto__` 같은 키도 프로토타입을 건드리지 않는 자기 속성으로 둔다 */
function put(target: JsonRecord, key: string, value: JsonValue): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** `meta`·`extra`의 `plugins` 이름 공간. 객체가 아니면 빈 것으로 본다(쓰면 새 이름 공간으로 바뀐다) */
export function pluginNamespace(record: JsonRecord | undefined): JsonRecord {
  const value = record?.[PLUGINS_KEY];
  return isPlainObject(value) ? (value as JsonRecord) : {};
}

/** 저장된 항목. 객체가 아니거나 판이 양의 정수가 아니면 없는 것으로 본다 */
function entryOf(
  record: JsonRecord | undefined,
  pluginId: string,
): { version: number; value: JsonValue | undefined } | undefined {
  const space = pluginNamespace(record);
  const entry = Object.hasOwn(space, pluginId) ? space[pluginId] : undefined;
  if (!isPlainObject(entry)) return undefined;
  const { version } = entry;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return undefined;
  return { version, value: entry['value'] as JsonValue | undefined };
}

type Located =
  | { readonly kind: 'document' }
  | { readonly kind: 'table'; readonly table: Table }
  | { readonly kind: 'column'; readonly table: Table; readonly column: Column }
  | { readonly kind: 'relationship'; readonly relationship: Relationship };

function locate(schema: Schema, scope: DataScope, id: string | undefined): Located | undefined {
  if (scope === 'document') return { kind: 'document' };
  if (id === undefined) return undefined;
  if (scope === 'relationship') {
    const relationship = schema.relationships.find((r) => r.id === id);
    return relationship && { kind: 'relationship', relationship };
  }
  for (const table of schema.tables) {
    if (scope === 'table') {
      if (table.id === id) return { kind: 'table', table };
      continue;
    }
    const column = table.columns.find((c) => c.id === id);
    if (column) return { kind: 'column', table, column };
  }
  return undefined;
}

/** 대상의 데이터 보관함: 문서는 `meta`, 요소는 `extra` */
function holderOf(schema: Schema, at: Located): JsonRecord | undefined {
  switch (at.kind) {
    case 'document':
      return schema.meta;
    case 'table':
      return at.table.extra;
    case 'column':
      return at.column.extra;
    default:
      return at.relationship.extra;
  }
}

const missing = (
  scope: DataScope,
  id: string | undefined,
): { ok: false; reason: PluginFailureReason } =>
  fail('data-target-missing', `no ${scope} with id ${JSON.stringify(id ?? null)}`);

/**
 * 플러그인 데이터 하나를 읽는다. 저장 판이 선언 판보다 낮으면 `migrate` 결과를 돌려주고 문서는 쓰지 않는다.
 * 높으면 값을 그대로 `readOnly: true`로 돌려준다(REQ-PLG-006). `migrate`가 던지면 그 읽기만 `migrate-threw`
 */
export function readPluginData(
  schema: Schema,
  plugin: PluginDataSource,
  scope: DataScope,
  id?: string,
): PluginDataReadResult {
  const at = locate(schema, scope, id);
  if (at === undefined) return missing(scope, id);
  const entry = entryOf(holderOf(schema, at), plugin.id);
  if (entry === undefined) return { ok: true, value: undefined, readOnly: false };
  if (entry.version > plugin.version) return { ok: true, value: entry.value, readOnly: true };
  if (entry.version < plugin.version && entry.value !== undefined && plugin.migrate) {
    try {
      return { ok: true, value: plugin.migrate(entry.value, entry.version), readOnly: false };
    } catch (error) {
      return fail(
        'migrate-threw',
        `migrate threw: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { ok: true, value: entry.value, readOnly: false };
}

/** 대상 하나에 모인 쓰기: 엔진 필드 묶음과 바뀐 이름 공간(바뀌지 않았으면 null) */
interface Target {
  readonly at: Located;
  readonly set: Record<string, unknown>;
  space: JsonRecord | null;
}

const targetKey = (at: Located): string =>
  at.kind === 'document'
    ? 'document'
    : at.kind === 'relationship'
      ? `relationship:${at.relationship.id}`
      : at.kind === 'table'
        ? `table:${at.table.id}`
        : `column:${at.table.id}:${at.column.id}`;

function toCommand(schema: Schema, target: Target): Command {
  const holder = holderOf(schema, target.at);
  const set: Record<string, unknown> = { ...target.set };
  if (target.space !== null) {
    const next: JsonRecord = { ...holder };
    put(next, PLUGINS_KEY, target.space);
    set[target.at.kind === 'document' ? 'meta' : 'extra'] = next;
  }
  const { at } = target;
  switch (at.kind) {
    case 'document':
      return { type: 'updateSchema', set };
    case 'table':
      return { type: 'updateTable', tableId: at.table.id, set: set as TablePatch };
    case 'column':
      return {
        type: 'updateColumn',
        tableId: at.table.id,
        columnId: at.column.id,
        set: set as ColumnPatch,
      };
    default:
      return {
        type: 'updateRelationship',
        relationshipId: at.relationship.id,
        set: set as RelationshipPatch,
      };
  }
}

// @MX:ANCHOR: [AUTO] 플러그인 데이터 쓰기의 단일 합치기 함수 — 공개 `pluginDataCommands`, 기여 context `data.commands`(M4), 붙여넣기 훅 결과(M3)가 모두 이것을 거친다
// @MX:REASON: `updateSchema`·`update*`는 `meta`·`extra`를 통째로 바꾸므로 같은 대상 명령이 둘이면 뒤 것이 앞 것의 키를 지운다(design.md S-21). 대상마다 명령 하나여야 한다
/**
 * 쓰기 목록을 `batch` 하나로 만든다(design.md §4, S-21). 같은 대상(문서 하나, 요소 하나)의 쓰기는 받은 `schema`에서 시작해
 * 플러그인 id 차례(같은 플러그인은 들어온 차례)로 겹쳐 명령 하나로 만든다. 값을 쓴 플러그인은 문서 표시
 * `meta.plugins[id].version`이 없으면 같은 `updateSchema`에 더한다(REQ-PLG-007).
 * `versions`는 플러그인 id → 선언 파일 `data.version`이다(없으면 1). 받은 `schema`가 실행 때의 스키마와 같을 때만 안전하다.
 * 거절: `set`에 `meta`·`extra`(`data-engine-key`), 없는 대상(`data-target-missing`), 저장 판이 더 새것(`data-newer`). 거절하면 명령이 없다
 */
export function pluginDataCommands(
  schema: Schema,
  writes: readonly PluginDataEntry[],
  versions: Readonly<Record<string, number>> = {},
): PluginDataCommandsResult {
  const ordered = [...writes].sort((a, b) => compareIds(a.pluginId, b.pluginId));
  const targets = new Map<string, Target>();
  const target = (at: Located): Target => {
    const key = targetKey(at);
    let found = targets.get(key);
    if (found === undefined) {
      found = { at, set: {}, space: null };
      targets.set(key, found);
    }
    return found;
  };
  const written = new Set<string>();
  for (const write of ordered) {
    const set = write.set ?? {};
    if (Object.hasOwn(set, 'meta') || Object.hasOwn(set, 'extra')) {
      return fail(
        'data-engine-key',
        `plugin ${write.pluginId} cannot set meta or extra through set`,
      );
    }
    const at = locate(schema, write.scope, write.id);
    if (at === undefined) return missing(write.scope, write.id);
    const version = Object.hasOwn(versions, write.pluginId)
      ? (versions[write.pluginId] as number)
      : 1;
    const into = target(at);
    Object.assign(into.set, set);
    if (write.value === undefined) continue;
    const stored = entryOf(holderOf(schema, at), write.pluginId);
    if (stored !== undefined && stored.version > version) {
      return fail(
        'data-newer',
        `stored data of plugin ${write.pluginId} has version ${stored.version}, newer than ${version}`,
      );
    }
    into.space ??= { ...pluginNamespace(holderOf(schema, at)) };
    put(into.space, write.pluginId, { version, value: write.value });
    written.add(write.pluginId);
  }
  for (const pluginId of written) {
    if (entryOf(schema.meta, pluginId) !== undefined) continue;
    const doc = target({ kind: 'document' });
    doc.space ??= { ...pluginNamespace(schema.meta) };
    if (Object.hasOwn(doc.space, pluginId)) continue;
    const version = Object.hasOwn(versions, pluginId) ? (versions[pluginId] as number) : 1;
    put(doc.space, pluginId, { version });
  }
  // 문서 명령을 맨 앞에, 나머지는 처음 나온 차례로. 바꿀 것이 없는 대상은 명령을 만들지 않는다
  const all = [...targets.values()].sort(
    (a, b) => Number(b.at.kind === 'document') - Number(a.at.kind === 'document'),
  );
  const commands = all
    .filter((t) => t.space !== null || Object.keys(t.set).length > 0)
    .map((t) => toCommand(schema, t));
  return { ok: true, command: { type: 'batch', commands } };
}
