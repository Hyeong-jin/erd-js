// ENUM DDL 확장(SPEC-PLUGIN-001 REQ-PLG-025, design.md §8·§9.5). 값이 있는 도메인을 가리키는 컬럼만 바꾼다:
// PostgreSQL은 첫 테이블 앞에 CREATE TYPE … AS ENUM(도메인마다 한 번, 키 = 도메인 id)과 컬럼 타입 = 그 이름,
// MySQL은 컬럼 타입 ENUM(…), Oracle·SQLite·SQL Server는 컬럼 끝에 CHECK (<컬럼> IN (…)).
// 식별자·문자열은 ctx의 DB 규칙으로 쓴다(SQL Server N'…', 작은따옴표 겹치기)
import type { Schema } from '@erd-js/core/model';
import type { DdlContext, PluginContext, PluginDdlExtension } from '@erd-js/plugin-api';
import { domainsOf, enumValues, linkOf, type Domain } from './model.js';

const CHECK_DBS = ['oracle', 'sqlite', 'mssql'];

/** 확장을 만든다 */
export function createDdl(context: PluginContext): PluginDdlExtension {
  const { pluginId } = context;
  /** 값이 있는 도메인(id → 도메인) */
  const enums = (schema: Schema): Map<string, Domain> =>
    new Map(
      domainsOf(context, schema)
        .domains.filter((d) => enumValues(d))
        .map((d) => [d.id, d]),
    );
  const list = (ctx: DdlContext, domain: Domain): string =>
    (enumValues(domain) ?? []).map((v) => ctx.stringLiteral(v.code)).join(', ');
  const domainOf = (ctx: DdlContext, column: { readonly extra?: unknown }): Domain | undefined => {
    const id = linkOf(column, pluginId);
    return id === undefined ? undefined : enums(ctx.schema).get(id);
  };

  return {
    before(ctx) {
      if (ctx.db !== 'postgresql') return [];
      const found = enums(ctx.schema);
      const used = new Set(
        ctx.schema.tables.flatMap((t) =>
          t.columns.map((c) => linkOf(c, pluginId)).filter((id) => id !== undefined),
        ),
      );
      return [...found.values()]
        .filter((d) => used.has(d.id))
        .map((d) => ({
          key: d.id,
          sql: `CREATE TYPE ${ctx.identifier(d.physicalName)} AS ENUM (${list(ctx, d)});`,
        }));
    },
    columnType(ctx, _table, column) {
      const domain = domainOf(ctx, column);
      if (domain === undefined) return undefined;
      if (ctx.db === 'postgresql') return ctx.identifier(domain.physicalName);
      if (ctx.db === 'mysql') return `ENUM(${list(ctx, domain)})`;
      return undefined;
    },
    columnConstraints(ctx, _table, column) {
      const domain = CHECK_DBS.includes(ctx.db) ? domainOf(ctx, column) : undefined;
      return domain === undefined
        ? []
        : [`CHECK (${ctx.identifier(column.physicalName)} IN (${list(ctx, domain)}))`];
    },
  };
}
