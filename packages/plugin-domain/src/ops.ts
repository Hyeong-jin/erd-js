// 도메인 연산(SPEC-PLUGIN-001 REQ-PLG-024, design.md §9.2). 모두 순수 함수이고 명령(batch 하나)을 돌려줄 뿐 실행하지 않는다.
// 쓰기는 context.data.commands 하나로 모아 대상마다 명령 하나로 합친다(design.md S-21). 실패는 결과 객체(S-18)
import type { Command, JsonValue } from '@erd-js/core/model';
import type { PluginContext, PluginDataWrite, SchemaSnapshot } from '@erd-js/plugin-api';
import {
  columnFields,
  domainsOf,
  linkOf,
  newDomainId,
  toDomain,
  writeDocument,
  type Domain,
  type DomainInput,
} from './model.js';

/** 연산 실패 이유. 도메인 고유 코드와 엔진 데이터 거절 코드(`data-target-missing`, `data-newer` 등) */
export interface DomainFailure {
  readonly code: string;
  readonly message: string;
}

export type DomainResult =
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly reason: DomainFailure };

/** 공개 기능(runtime.exportsOf('@erd-js/plugin-domain')). 기여 exports(Record)에 들어가도록 interface가 아닌 type */
export type DomainOps = {
  createDomain(
    schema: SchemaSnapshot,
    input: DomainInput,
  ):
    | { readonly ok: true; readonly command: Command; readonly id: string }
    | Extract<DomainResult, { ok: false }>;
  updateDomain(schema: SchemaSnapshot, id: string, patch: DomainInput): DomainResult;
  deleteDomain(schema: SchemaSnapshot, id: string): DomainResult;
  applyDomain(schema: SchemaSnapshot, id: string, columnIds: readonly string[]): DomainResult;
};

const fail = (code: string, message: string) => ({ ok: false as const, reason: { code, message } });

/** 그 도메인을 가리키는 컬럼(테이블 차례) */
function linkedColumns(schema: SchemaSnapshot, pluginId: string, id: string): string[] {
  return schema.tables.flatMap((t) =>
    t.columns.filter((c) => linkOf(c, pluginId) === id).map((c) => c.id),
  );
}

// @MX:ANCHOR: [AUTO] 도메인 공개 연산 묶음 — 편집 UI(P2a)·시험·exportsOf 호출자가 부른다
// @MX:REASON: 연산마다 batch 하나(되돌리기 한 번)와 연결 컬럼 갱신 규칙(고치기 = 사본 + 연결 컬럼, 지우기 = 사본만)이 여기서 정해진다
/** context에 묶인 연산 네 개를 만든다 */
export function createOps(context: PluginContext): DomainOps {
  const { pluginId } = context;
  const commands = (schema: SchemaSnapshot, writes: PluginDataWrite[]): DomainResult => {
    const made = context.data.commands(schema, writes);
    return made.ok ? { ok: true, command: made.command } : made;
  };
  const docWrite = (schema: SchemaSnapshot, domains: readonly Domain[]): PluginDataWrite => ({
    scope: 'document',
    value: writeDocument(domainsOf(context, schema), domains),
  });
  const find = (schema: SchemaSnapshot, id: string): Domain | undefined =>
    domainsOf(context, schema).domains.find((d) => d.id === id);

  return {
    createDomain(schema, input) {
      const { domains } = domainsOf(context, schema);
      const id = newDomainId(domains);
      const domain = toDomain(id, input, context.logicalTypes);
      if (typeof domain === 'string') return fail('domain-invalid', domain);
      const made = commands(schema, [docWrite(schema, [...domains, domain])]);
      return made.ok ? { ...made, id } : made;
    },
    updateDomain(schema, id, patch) {
      const current = find(schema, id);
      if (current === undefined) return fail('domain-missing', `domain ${id} does not exist`);
      const merged: Record<string, unknown> = { ...current };
      for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
        if (key === 'id' || key === 'base') continue;
        if (value === undefined) Reflect.deleteProperty(merged, key);
        else merged[key] = value;
      }
      const domain = toDomain(id, merged, context.logicalTypes, current.base);
      if (typeof domain === 'string') return fail('domain-invalid', domain);
      const { domains } = domainsOf(context, schema);
      const writes: PluginDataWrite[] = [
        docWrite(
          schema,
          domains.map((d) => (d.id === id ? domain : d)),
        ),
        ...linkedColumns(schema, pluginId, id).map((columnId): PluginDataWrite => ({
          scope: 'column',
          id: columnId,
          set: columnFields(domain),
        })),
      ];
      return commands(schema, writes);
    },
    deleteDomain(schema, id) {
      if (find(schema, id) === undefined)
        return fail('domain-missing', `domain ${id} does not exist`);
      const { domains } = domainsOf(context, schema);
      return commands(schema, [
        docWrite(
          schema,
          domains.filter((d) => d.id !== id),
        ),
      ]);
    },
    applyDomain(schema, id, columnIds) {
      const domain = find(schema, id);
      if (domain === undefined) return fail('domain-missing', `domain ${id} does not exist`);
      const value: JsonValue = { domainId: id };
      return commands(
        schema,
        columnIds.map((columnId) => ({
          scope: 'column',
          id: columnId,
          value,
          set: columnFields(domain),
        })),
      );
    },
  };
}
