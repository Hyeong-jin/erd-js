// 도메인 플러그인 시험 도우미(SPEC-PLUGIN-001 M6). 플러그인은 코드 등록(선언 객체 + src 모듈)으로 런타임에 싣고,
// 공개 기능은 runtime.exportsOf로 받는다. 편집기 시험(복사·붙여넣기)은 core 시험과 같은 가짜 DOM 호스트를 쓴다.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, type Column, type Schema, type Table } from '@erd-js/core/model';
import { createPluginRuntime, type PluginRuntime } from '@erd-js/core/plugins';
import * as core from '../src/core.js';
import type { DomainOps } from '../src/ops.js';

export const PLUGIN_ID = '@erd-js/plugin-domain';

/**
 * 패키지의 선언 파일(dist/erd-plugin.json으로 그대로 베낀다). 경로는 문자열로 만든다: happy-dom 시험(web.test.ts)에서는 전역 URL이
 * happy-dom 것이라 readFileSync가 URL 객체를 받지 않는다
 */
export const manifest: unknown = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../erd-plugin.json'), 'utf8'),
);

/** 런타임에 도메인 플러그인을 싣고 공개 기능을 꺼낸다 */
export async function loadDomain(): Promise<{ runtime: PluginRuntime; ops: DomainOps }> {
  const runtime = await createPluginRuntime({ plugins: [{ manifest, module: core }] });
  const ops = runtime.exportsOf(PLUGIN_ID) as DomainOps | undefined;
  if (ops === undefined)
    throw new Error(`domain plugin did not load: ${JSON.stringify(runtime.rejected)}`);
  return { runtime, ops };
}

export const column = (id: string, physicalName: string, extra: Partial<Column> = {}): Column => ({
  id,
  physicalName,
  dataType: 'INTEGER',
  nullable: true,
  primaryKey: false,
  ...extra,
});

export const table = (id: string, physicalName: string, columns: Column[], x = 0): Table => ({
  id,
  physicalName,
  position: { x, y: 0 },
  columns,
});

/** 테이블 둘(orders: status·amount·note, users: status) */
export function sampleSchema(): Schema {
  return {
    version: 1,
    tables: [
      table('T1', 'orders', [
        column('T1.id', 'id', { nullable: false, primaryKey: true }),
        column('T1.status', 'status'),
        column('T1.amount', 'amount'),
        column('T1.note', 'note'),
      ]),
      table(
        'T2',
        'users',
        [column('T2.id', 'id', { primaryKey: true }), column('T2.status', 'status')],
        400,
      ),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/** 명령을 실행하고 성공을 확인한다 */
export function run(store: ReturnType<typeof createStore>, result: { ok: boolean }): void {
  if (!result.ok || !('command' in result))
    throw new Error(`operation failed: ${JSON.stringify(result)}`);
  const done = store.execute((result as { command: Parameters<typeof store.execute>[0] }).command);
  if (!done.ok) throw new Error(`execute failed: ${JSON.stringify(done)}`);
}

/** 문서의 도메인 목록(저장된 값 그대로) */
export function storedDomains(schema: Schema): Record<string, unknown>[] {
  const space = schema.meta?.['plugins'] as
    Record<string, { value?: { domains?: unknown } }> | undefined;
  return (space?.[PLUGIN_ID]?.value?.domains ?? []) as Record<string, unknown>[];
}

export const findColumn = (schema: Schema, id: string): Column => {
  for (const t of schema.tables) {
    const found = t.columns.find((c) => c.id === id);
    if (found) return found;
  }
  throw new Error(`no column ${id}`);
};

export const STATUS = {
  name: '상태 코드',
  physicalName: 'status_code',
  logicalType: 'VARCHAR',
  length: 10,
  nullable: false,
  defaultValue: "'A'",
  description: '주문·사용자 상태',
  values: [
    { code: 'A', label: '활성' },
    { code: "it's", label: '따옴표' },
  ],
} as const;
