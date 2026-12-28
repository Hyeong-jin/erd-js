// 도메인 점검 셋(SPEC-PLUGIN-001 REQ-PLG-024, design.md §9.3): type-mismatch, missing-domain, name-conflict.
// 결과 차례: 컬럼 점검(테이블·컬럼 차례) 다음 이름 충돌(이름이 처음 나온 차례)
import type { Finding, PluginCheck, PluginContext } from '@erd-js/plugin-api';
import { domainsOf, linkOf, type Domain } from './model.js';

/** 컬럼과 도메인의 타입 칸이 같은가(dataType은 대소문자를 가리지 않는다) */
function sameType(
  column: {
    readonly dataType: string;
    readonly length?: number;
    readonly precision?: number;
    readonly scale?: number;
    readonly nullable: boolean;
    readonly defaultValue?: string;
  },
  domain: Domain,
): boolean {
  return (
    column.dataType.toUpperCase() === domain.logicalType.toUpperCase() &&
    column.length === domain.length &&
    column.precision === domain.precision &&
    column.scale === domain.scale &&
    column.nullable === domain.nullable &&
    column.defaultValue === domain.defaultValue
  );
}

/** 점검 함수를 만든다 */
export function createChecks(context: PluginContext): PluginCheck {
  const { pluginId } = context;
  return (schema) => {
    const { domains } = domainsOf(context, schema);
    const byId = new Map(domains.map((d) => [d.id, d]));
    const findings: Finding[] = [];
    for (const table of schema.tables) {
      for (const column of table.columns) {
        const id = linkOf(column, pluginId);
        if (id === undefined) continue;
        const target = { kind: 'column' as const, id: column.id };
        const domain = byId.get(id);
        if (domain === undefined) {
          findings.push({
            code: `${pluginId}:missing-domain`,
            severity: 'warning',
            target,
            message: `Column ${table.physicalName}.${column.physicalName} links to domain ${id}, which does not exist`,
          });
        } else if (!sameType(column, domain)) {
          findings.push({
            code: `${pluginId}:type-mismatch`,
            severity: 'warning',
            target,
            message: `Column ${table.physicalName}.${column.physicalName} differs from domain ${domain.name}`,
          });
        }
      }
    }
    const idsByName = new Map<string, Set<string>>();
    for (const d of domains) idsByName.set(d.name, (idsByName.get(d.name) ?? new Set()).add(d.id));
    for (const [name, ids] of idsByName) {
      if (ids.size < 2) continue;
      findings.push({
        code: `${pluginId}:name-conflict`,
        severity: 'warning',
        message: `${ids.size} domains share the name ${name}`,
      });
    }
    return findings;
  };
}
