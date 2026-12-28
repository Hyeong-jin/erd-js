// 도메인 데이터 모양(SPEC-PLUGIN-001 REQ-PLG-023, design.md §9.1). 이 파일과 src 전부는 타입만 import한다:
// 빌드된 core.mjs가 아무것도 import하지 않아야 한다(REQ-PLG-003). 논리 타입 목록은 context.logicalTypes로 받는다.
import type { Column, JsonValue } from '@erd-js/core/model';
import type { PluginContext, SchemaSnapshot } from '@erd-js/plugin-api';

/** 도메인 값 하나(code·label) */
export interface DomainValue {
  readonly code: string;
  readonly label: string;
}

/** 문서에 저장되는 도메인 사본 */
export interface Domain {
  readonly id: string;
  readonly name: string;
  readonly physicalName: string;
  readonly logicalType: string;
  readonly length?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly nullable: boolean;
  readonly defaultValue?: string;
  readonly description?: string;
  readonly values?: readonly DomainValue[];
  /** 사전에서 가져온 출처(P2b). 이 SPEC은 만들지 않고, 객체가 있으면 보존한다 */
  readonly base: JsonValue;
}

/** 만들기·고치기 입력(id·base는 플러그인이 정한다) */
export interface DomainInput {
  readonly name?: string;
  readonly physicalName?: string;
  readonly logicalType?: string;
  readonly length?: number | undefined;
  readonly precision?: number | undefined;
  readonly scale?: number | undefined;
  readonly nullable?: boolean;
  readonly defaultValue?: string | undefined;
  readonly description?: string | undefined;
  readonly values?: readonly DomainValue[] | undefined;
}

/** 문서 값: 도메인 목록과 모르는 키(보존) */
export interface DomainDocument {
  readonly domains: readonly Domain[];
  readonly rest: Readonly<Record<string, JsonValue>>;
}

type Json = Record<string, JsonValue>;

export const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const OPTIONAL_NUMBERS = ['length', 'precision', 'scale'] as const;
const OPTIONAL_TEXTS = ['defaultValue', 'description'] as const;

/** 입력을 검사해 도메인 사본을 만든다. 틀리면 이유 문장(영어)을 돌려준다 */
export function toDomain(
  id: string,
  input: unknown,
  logicalTypes: readonly string[],
  base: JsonValue = null,
): Domain | string {
  if (!isRecord(input)) return 'domain must be an object';
  const { name, physicalName, logicalType } = input;
  if (typeof name !== 'string' || name === '') return 'name must be a non-empty string';
  if (typeof physicalName !== 'string' || physicalName === '')
    return 'physicalName must be a non-empty string';
  if (typeof logicalType !== 'string' || !logicalTypes.includes(logicalType))
    return `logicalType must be one of ${logicalTypes.join(', ')}`;
  const nullable = input['nullable'] ?? true;
  if (typeof nullable !== 'boolean') return 'nullable must be a boolean';
  const out: Json = { id, name, physicalName, logicalType };
  for (const key of OPTIONAL_NUMBERS) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
      return `${key} must be a non-negative integer`;
    out[key] = value;
  }
  out['nullable'] = nullable;
  for (const key of OPTIONAL_TEXTS) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') return `${key} must be a string`;
    out[key] = value;
  }
  const values = input['values'];
  if (values !== undefined) {
    if (
      !Array.isArray(values) ||
      !values.every(
        (v) => isRecord(v) && typeof v['code'] === 'string' && typeof v['label'] === 'string',
      )
    )
      return 'values must be a list of { code, label } strings';
    out['values'] = values.map((v) => ({
      code: (v as Json)['code'] as string,
      label: (v as Json)['label'] as string,
    }));
  }
  out['base'] = isRecord(base) ? base : null;
  return out as unknown as Domain;
}

/** 저장된 문서 값을 읽는다. 모양이 틀린 도메인 항목은 건너뛴다 */
export function readDocument(value: JsonValue | undefined): DomainDocument {
  if (!isRecord(value)) return { domains: [], rest: {} };
  const { domains, ...rest } = value;
  const list = Array.isArray(domains)
    ? domains.filter((d): d is Json => isRecord(d) && typeof d['id'] === 'string')
    : [];
  return { domains: list as unknown as Domain[], rest };
}

/** 문서 값으로 되돌린다(모르는 키를 보존) */
export const writeDocument = (doc: DomainDocument, domains: readonly Domain[]): JsonValue =>
  ({ ...doc.rest, domains: domains as unknown as JsonValue[] }) as JsonValue;

// @MX:ANCHOR: [AUTO] 도메인 목록 읽기의 단일 입구 — 연산(ops)·점검(checks)·복사(clipboard)·DDL(ddl)이 모두 이것으로 문서 데이터를 읽는다
// @MX:REASON: context.data.read를 거쳐야 이관(migrate)과 판 검사가 적용된다. 따로 meta를 읽으면 옛 판 데이터를 그대로 쓰게 된다
/** 스키마의 문서 데이터를 context로 읽는다(이관을 거친다). 읽기 실패면 빈 값 */
export function domainsOf(context: PluginContext, schema: SchemaSnapshot): DomainDocument {
  const read = context.data.read(schema, 'document');
  return readDocument(read.ok ? read.value : undefined);
}

// @MX:ANCHOR: [AUTO] 컬럼→도메인 연결 읽기의 단일 입구 — 연산·점검·복사·DDL이 같은 경로(`extra.plugins[id].value.domainId`)로 읽는다
// @MX:REASON: 연결 데이터 모양을 바꾸면 네 곳이 함께 바뀌어야 한다. 모양이 틀린 값은 연결 없음으로 본다(점검 missing-domain과 맞물림)
/** 컬럼이 가리키는 도메인 id(`extra.plugins[id].value.domainId`). 없거나 모양이 틀리면 undefined */
export function linkOf(
  column: Pick<Column, 'extra'> | { readonly extra?: unknown },
  pluginId: string,
): string | undefined {
  const space = isRecord(column.extra) ? column.extra['plugins'] : undefined;
  const entry = isRecord(space) ? space[pluginId] : undefined;
  const value = isRecord(entry) ? entry['value'] : undefined;
  const id = isRecord(value) ? value['domainId'] : undefined;
  return typeof id === 'string' ? id : undefined;
}

/** 도메인이 컬럼에 주는 엔진 필드. 없는 칸은 undefined로 둬서 컬럼에서도 지운다 */
export const columnFields = (domain: Domain): Record<string, unknown> => ({
  dataType: domain.logicalType,
  length: domain.length,
  precision: domain.precision,
  scale: domain.scale,
  nullable: domain.nullable,
  defaultValue: domain.defaultValue,
});

/** ENUM 값 목록(값이 하나 이상일 때만) */
export const enumValues = (domain: Domain | undefined): readonly DomainValue[] | undefined =>
  domain?.values !== undefined && domain.values.length > 0 ? domain.values : undefined;

// @MX:NOTE: [AUTO] 도메인 ID = 'd-' + 16진수 16자(plan.md §I). crypto.randomUUID를 쓸 수 있으면 그 앞부분, 없으면 Math.random.
// 전역은 부를 때 읽는다(모듈 최상위에서 읽지 않음, REQ-CORE-024). 문서에 이미 있는 id와 겹치면 다시 만든다
/** 문서에 없는 새 도메인 id */
export function newDomainId(taken: readonly Domain[]): string {
  const used = new Set(taken.map((d) => d.id));
  for (;;) {
    const id = `d-${randomHex()}`;
    if (!used.has(id)) return id;
  }
}

function randomHex(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof crypto?.randomUUID === 'function')
    return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  let hex = '';
  while (hex.length < 16)
    hex += Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, '0');
  return hex.slice(0, 16);
}
