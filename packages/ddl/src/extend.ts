// `@erd-js/ddl/extend` — DDL 확장(SPEC-PLUGIN-001 REQ-PLG-021·022, design.md §8). 루트 진입점은 다섯 어댑터만 내보내므로
// (SPEC-DB-001 REQ-DB-019 개정 0.1.13) 확장 어댑터 팩토리는 이 하위 경로에 둔다. 확장은 생성 전에 모두 한 번 돌려 결과를 모으고,
// 던지거나 모양이 틀린 확장은 그 출력 전체를 버린다. 생성기(generate.ts)는 모은 결과만 받는다. 오류는 던지지 않고 경고 줄로 낸다(S-18).
// 모듈 최상위에는 타입과 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import type { Column, DatabaseId, FormatAdapter, Schema, Table } from '@erd-js/core/model';
import { ddlAdapter } from './adapter.js';
import { identifier, stringLiteral } from './dialect.js';
import { generateDdl, type DdlHooks } from './generate.js';

/** 확장이 받는 context. 따옴표 도우미는 그 DB 규칙에 묶여 있다(자유 함수로 내보내지 않음) */
export interface DdlContext {
  /** 대상 데이터베이스 */
  readonly db: DatabaseId;
  /** 생성 중인 스키마 */
  readonly schema: Schema;
  /** 그 DB 규칙으로 식별자를 쓴다(루트 어댑터와 같은 규칙) */
  readonly identifier: (name: string) => string;
  /** 그 DB 규칙으로 문자열 리터럴을 쓴다(루트 어댑터와 같은 규칙) */
  readonly stringLiteral: (value: string) => string;
}

/** 문장 하나. 한 확장의 같은 목록 안에서 같은 `key`는 처음 것만 나간다 */
export interface DdlStatement {
  readonly key: string;
  readonly sql: string;
}

/** DDL 확장 하나(`@erd-js/plugin-api` `PluginDdlExtension`에 `pluginId`를 더한 모양) */
export interface DdlExtension {
  readonly pluginId: string;
  /** 첫 테이블 앞에 둘 문장 */
  readonly before?: (ctx: DdlContext) => readonly DdlStatement[];
  /** 마지막 문장 뒤에 둘 문장 */
  readonly after?: (ctx: DdlContext) => readonly DdlStatement[];
  /** 컬럼 물리 타입 글을 바꾼다. `undefined`면 그대로 */
  readonly columnType?: (ctx: DdlContext, table: Table, column: Column) => string | undefined;
  /** 컬럼 정의 끝에 덧붙일 제약 */
  readonly columnConstraints?: (ctx: DdlContext, table: Table, column: Column) => readonly string[];
}

/** createDdlAdapter 옵션. 플러그인 런타임의 `ddlOptions()` 값을 그대로 넘길 수 있다(훅 모양은 여기서 검사) */
export interface DdlAdapterOptions {
  readonly extensions?: readonly (DdlExtension | { readonly pluginId: string })[];
  /** 주면 `meta.plugins`에 적혔지만 이 목록에 없는 id마다 경고 줄 하나(REQ-PLG-022) */
  readonly loadedPluginIds?: readonly string[];
}

/** 확장 하나를 돌린 결과 */
interface Collected {
  readonly id: string;
  readonly before: string[];
  readonly after: string[];
  readonly types: Map<Column, string>;
  readonly constraints: Map<Column, readonly string[]>;
}

/** 플러그인 id 비교: UTF-16 코드 단위(로캘과 무관, design.md S-24). core plugins/data.ts compareIds와 같은 규칙 */
const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 모양이 틀린 결과. 던져서 그 확장을 실패로 돌린다(밖으로 새지 않음) */
function bad(): never {
  throw new TypeError('invalid DDL extension output');
}

/** 있는 훅을 부른다. 함수가 아닌 값이면 실패 */
function hook(ext: Readonly<Record<string, unknown>>, name: string, args: unknown[]): unknown {
  const fn = ext[name];
  if (fn === undefined) return undefined;
  return typeof fn === 'function' ? fn(...args) : bad();
}

/** 문장 목록 검사와 같은 키 거르기(처음 것만) */
function statements(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) bad();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of value) {
    if (!isRecord(s) || typeof s['key'] !== 'string' || typeof s['sql'] !== 'string') bad();
    if (seen.has(s['key'])) continue;
    seen.add(s['key']);
    out.push(s['sql']);
  }
  return out;
}

/** 확장 하나를 모든 훅·모든 컬럼에 대해 돌린다. 던지면 호출한 쪽이 그 확장 전체를 버린다 */
function collect(
  ext: Readonly<Record<string, unknown>>,
  id: string,
  ctx: DdlContext,
  schema: Schema,
): Collected {
  const result: Collected = {
    id,
    before: statements(hook(ext, 'before', [ctx])),
    after: statements(hook(ext, 'after', [ctx])),
    types: new Map(),
    constraints: new Map(),
  };
  for (const table of schema.tables) {
    for (const column of table.columns) {
      const type = hook(ext, 'columnType', [ctx, table, column]);
      if (typeof type === 'string') result.types.set(column, type);
      else if (type !== undefined) bad();
      const extra = hook(ext, 'columnConstraints', [ctx, table, column]);
      if (extra === undefined) continue;
      if (!Array.isArray(extra) || !extra.every((c) => typeof c === 'string')) bad();
      if (extra.length > 0) result.constraints.set(column, extra);
    }
  }
  return result;
}

/** 문서 표시 `meta.plugins`에 적혔지만 실리지 않은 id(id 차례). core `missingPlugins`와 같은 규칙 */
function missing(schema: Schema, loaded: readonly string[]): string[] {
  const space = schema.meta?.['plugins'];
  return isRecord(space)
    ? Object.keys(space)
        .filter((id) => !loaded.includes(id))
        .sort()
    : [];
}

/** 확장을 모두 돌려 생성기 배관 값으로 바꾼다 */
function hooksFor(schema: Schema, db: DatabaseId, options: DdlAdapterOptions): DdlHooks {
  const ctx: DdlContext = {
    db,
    schema,
    identifier: (name) => identifier(name, db),
    stringLiteral: (value) => stringLiteral(value, db),
  };
  const entries = (options.extensions ?? []).flatMap((ext: unknown) =>
    isRecord(ext) && typeof ext['pluginId'] === 'string' && ext['pluginId'] !== ''
      ? [{ ext, id: ext['pluginId'] }]
      : [],
  );
  const done: Collected[] = [];
  const notes: string[] = [];
  // sort는 안정 정렬이라 같은 id는 받은 차례를 지킨다
  for (const { ext, id } of entries.sort(byId)) {
    try {
      done.push(collect(ext, id, ctx, schema));
    } catch {
      notes.push(`plugin ${id} failed; its DDL is not included`);
    }
  }
  if (options.loadedPluginIds !== undefined) {
    for (const id of missing(schema, options.loadedPluginIds)) {
      notes.push(`plugin ${id} is not loaded; its DDL is not included`);
    }
  }
  return {
    before: done.flatMap((c) => c.before),
    after: done.flatMap((c) => c.after),
    notes,
    columnType(_table, column) {
      const by = done.filter((c) => c.types.has(column));
      const first = by[0];
      return first === undefined
        ? undefined
        : { text: first.types.get(column) as string, by: by.map((c) => c.id) };
    },
    columnConstraints: (_table, column) => done.flatMap((c) => c.constraints.get(column) ?? []),
  };
}

// @MX:ANCHOR: [AUTO] DDL 확장 계약의 입구 — 플러그인 런타임의 ddlOptions(), 도메인 플러그인 ENUM DDL(M6), 호스트가 부른다.
// @MX:REASON: 출력 차례(플러그인 id의 UTF-16 코드 단위 순)·같은 키 한 번·충돌 시 작은 id·실패 시 출력 전체 버림·빠진 플러그인 경고 규칙이
// 여기서만 정해진다. 옵션이 없으면 루트 어댑터와 같은 경로(골든 41개 바이트)여야 한다
/** DB 하나의 형식 어댑터. 옵션이 없으면 루트 어댑터(`postgresqlDdl` 등)와 같은 글을 쓴다 */
export function createDdlAdapter(db: DatabaseId, options: DdlAdapterOptions = {}): FormatAdapter {
  if (options.extensions === undefined && options.loadedPluginIds === undefined) {
    return ddlAdapter(db);
  }
  return ddlAdapter(db, (schema) => generateDdl(schema, db, hooksFor(schema, db, options)));
}
