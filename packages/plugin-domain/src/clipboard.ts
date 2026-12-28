// 복사 훅(SPEC-PLUGIN-001 REQ-PLG-024, design.md §5.3·§9.4). 복사: 복사한 테이블의 컬럼이 쓰는 도메인을 싣는다.
// 붙여넣기: 같은 id가 이미 있으면 건너뛰고(그쪽 값을 지킴), 없는 것만 같은 id로 더한다. 엔진 다리가 이 쓰기를 붙여넣기 batch에 합친다
import type { JsonValue } from '@erd-js/core/model';
import type { PluginClipboardHooks, PluginContext } from '@erd-js/plugin-api';
import { domainsOf, isRecord, linkOf, readDocument, writeDocument } from './model.js';

/** 복사 훅 둘을 만든다 */
export function createClipboard(context: PluginContext): PluginClipboardHooks {
  const { pluginId } = context;
  return {
    copy(schema, tableIds) {
      const used = new Set<string>();
      for (const table of schema.tables) {
        if (!tableIds.includes(table.id)) continue;
        for (const column of table.columns) {
          const id = linkOf(column, pluginId);
          if (id !== undefined) used.add(id);
        }
      }
      const domains = domainsOf(context, schema).domains.filter((d) => used.has(d.id));
      return domains.length === 0
        ? undefined
        : ({ domains: domains as unknown as JsonValue[] } as JsonValue);
    },
    paste(schema, payload) {
      const carried = readDocument(isRecord(payload) ? payload : undefined).domains;
      const doc = domainsOf(context, schema);
      const have = new Set(doc.domains.map((d) => d.id));
      const added = carried.filter((d) => !have.has(d.id));
      if (added.length === 0) return [];
      return [{ scope: 'document', value: writeDocument(doc, [...doc.domains, ...added]) }];
    },
  };
}
