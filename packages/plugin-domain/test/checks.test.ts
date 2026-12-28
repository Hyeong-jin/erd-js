import { describe, expect, it } from 'vitest';
import { createStore } from '@erd-js/core/model';
import { loadDomain, run, sampleSchema, STATUS } from './support.js';

// AC-PLG-024 (3)(4) 점검 셋 (SPEC-PLUGIN-001 REQ-PLG-024, design.md §9.3)

const CODE = '@erd-js/plugin-domain';

async function prepared() {
  const { ops, runtime } = await loadDomain();
  const store = createStore(sampleSchema());
  const made = ops.createDomain(store.getSchema(), STATUS);
  run(store, made);
  if (!made.ok) throw new Error('unreachable');
  run(store, ops.applyDomain(store.getSchema(), made.id, ['T1.status', 'T1.note', 'T2.status']));
  return { ops, runtime, store, id: made.id };
}

describe('AC-PLG-024 점검', () => {
  it('적용 직후에는 점검 결과가 0개다', async () => {
    const { runtime, store } = await prepared();
    expect(runtime.runChecks(store.getSchema())).toEqual({ findings: [], failures: [] });
  });

  it('(3) 컬럼 하나의 타입을 손으로 바꾸면 type-mismatch 1개, 대상이 그 컬럼이다', async () => {
    const { runtime, store } = await prepared();
    store.execute({
      type: 'updateColumn',
      tableId: 'T1',
      columnId: 'T1.note',
      set: { dataType: 'TEXT' },
    });
    const { findings, failures } = runtime.runChecks(store.getSchema());
    expect(failures).toEqual([]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: `${CODE}:type-mismatch`,
      severity: 'warning',
      target: { kind: 'column', id: 'T1.note' },
    });
  });

  it('dataType 대소문자만 다른 것은 같다고 보고, 다른 칸(널·기본값·길이)이 다르면 걸린다', async () => {
    const { runtime, store } = await prepared();
    store.execute({
      type: 'updateColumn',
      tableId: 'T1',
      columnId: 'T1.note',
      set: { dataType: 'varchar' },
    });
    expect(runtime.runChecks(store.getSchema()).findings).toEqual([]);
    for (const set of [{ nullable: true }, { defaultValue: "'B'" }, { length: 11 }, { scale: 1 }]) {
      const local = await prepared();
      local.store.execute({ type: 'updateColumn', tableId: 'T2', columnId: 'T2.status', set });
      const { findings } = local.runtime.runChecks(local.store.getSchema());
      expect(
        findings.map((f) => f.code),
        JSON.stringify(set),
      ).toEqual([`${CODE}:type-mismatch`]);
    }
  });

  it('(4) 이름이 같고 ID가 다른 도메인을 만들면 name-conflict 1개', async () => {
    const { ops, runtime, store } = await prepared();
    run(store, ops.createDomain(store.getSchema(), { ...STATUS, length: 4 }));
    const { findings } = runtime.runChecks(store.getSchema());
    expect(findings.map((f) => f.code)).toEqual([`${CODE}:name-conflict`]);
    expect(findings[0]?.message).toContain('상태 코드');
  });

  it('연결 ID가 없는 도메인을 가리키면 missing-domain(지우기 뒤 연결 컬럼마다)', async () => {
    const { ops, runtime, store, id } = await prepared();
    run(store, ops.deleteDomain(store.getSchema(), id));
    const { findings } = runtime.runChecks(store.getSchema());
    expect(findings.map((f) => [f.code, f.target?.id])).toEqual([
      [`${CODE}:missing-domain`, 'T1.status'],
      [`${CODE}:missing-domain`, 'T1.note'],
      [`${CODE}:missing-domain`, 'T2.status'],
    ]);
  });

  it('연결 값 모양이 틀리면 연결 없음으로 본다', async () => {
    const { runtime } = await loadDomain();
    const schema = sampleSchema();
    const col = schema.tables[0]?.columns[1];
    if (col) col.extra = { plugins: { [CODE]: { version: 1, value: { domainId: 7 } } } };
    expect(runtime.runChecks(schema).findings).toEqual([]);
  });
});
