import { describe, expect, it } from 'vitest';
import { createStore, type Command } from '@erd-js/core/model';
import {
  findColumn,
  loadDomain,
  PLUGIN_ID,
  run,
  sampleSchema,
  STATUS,
  storedDomains,
} from './support.js';

// AC-PLG-024 (1)(2) 연산 — 만들기·고치기·지우기·적용은 batch 하나, 되돌리기 한 번 (SPEC-PLUGIN-001 REQ-PLG-024, design.md §9.2)

const LINKED = ['T1.status', 'T1.note', 'T2.status'];

async function prepared() {
  const { ops, runtime } = await loadDomain();
  const store = createStore(sampleSchema());
  const made = ops.createDomain(store.getSchema(), STATUS);
  run(store, made);
  if (!made.ok) throw new Error('unreachable');
  run(store, ops.applyDomain(store.getSchema(), made.id, LINKED));
  return { ops, runtime, store, id: made.id };
}

describe('AC-PLG-024 연산', () => {
  it('(1)(2) 도메인 길이를 고치면 batch 하나로 컬럼 셋이 바뀌고, 되돌리기 한 번에 모두 돌아간다', async () => {
    const { ops, store, id } = await prepared();
    const updated = ops.updateDomain(store.getSchema(), id, { length: 20 });
    if (!updated.ok) throw new Error(JSON.stringify(updated));
    expect(updated.command.type).toBe('batch');
    const inner = (updated.command as Extract<Command, { type: 'batch' }>).commands;
    expect(inner.filter((c) => c.type === 'updateSchema')).toHaveLength(1);
    expect(inner.filter((c) => c.type === 'updateColumn')).toHaveLength(3);
    run(store, updated);

    const after = store.getSchema();
    expect(storedDomains(after)[0]?.['length']).toBe(20);
    for (const col of LINKED) expect(findColumn(after, col).length).toBe(20);
    expect(findColumn(after, 'T1.amount').length).toBeUndefined();

    expect(store.undo()).not.toBeNull();
    const undone = store.getSchema();
    expect(storedDomains(undone)[0]?.['length']).toBe(10);
    for (const col of LINKED) expect(findColumn(undone, col).length).toBe(10);
  });

  it('고칠 때 값을 undefined로 주면 그 칸을 지우고, 연결 컬럼에서도 지운다', async () => {
    const { ops, store, id } = await prepared();
    run(
      store,
      ops.updateDomain(store.getSchema(), id, { length: undefined, defaultValue: undefined }),
    );
    const schema = store.getSchema();
    expect(storedDomains(schema)[0]).not.toHaveProperty('length');
    for (const col of LINKED) {
      expect(findColumn(schema, col)).not.toHaveProperty('length');
      expect(findColumn(schema, col)).not.toHaveProperty('defaultValue');
    }
  });

  it('고치기는 id를 바꾸지 않고, 틀린 값이면 거절한다', async () => {
    const { ops, store, id } = await prepared();
    const renamed = ops.updateDomain(store.getSchema(), id, {
      id: 'd-ffffffffffffffff',
      name: 'n',
    } as never);
    run(store, renamed);
    expect(storedDomains(store.getSchema())[0]).toMatchObject({ id, name: 'n' });
    const bad = ops.updateDomain(store.getSchema(), id, { logicalType: 'MONEY' });
    expect(bad).toMatchObject({ ok: false, reason: { code: 'domain-invalid' } });
  });

  it('지우기는 사본만 지우고 연결은 남긴다(되돌리기 한 번에 돌아옴)', async () => {
    const { ops, store, id } = await prepared();
    const removed = ops.deleteDomain(store.getSchema(), id);
    if (!removed.ok) throw new Error(JSON.stringify(removed));
    expect(removed.command.type).toBe('batch');
    run(store, removed);
    const schema = store.getSchema();
    expect(storedDomains(schema)).toEqual([]);
    expect(findColumn(schema, 'T1.status').extra?.['plugins']).toEqual({
      [PLUGIN_ID]: { version: 1, value: { domainId: id } },
    });
    store.undo();
    expect(storedDomains(store.getSchema())).toHaveLength(1);
  });

  it('없는 도메인·없는 컬럼·새 판 데이터는 명령 없이 거절한다', async () => {
    const { ops, store, id } = await prepared();
    const schema = store.getSchema();
    expect(ops.updateDomain(schema, 'd-nope', { length: 1 })).toMatchObject({
      ok: false,
      reason: { code: 'domain-missing' },
    });
    expect(ops.deleteDomain(schema, 'd-nope')).toMatchObject({
      ok: false,
      reason: { code: 'domain-missing' },
    });
    expect(ops.applyDomain(schema, 'd-nope', ['T1.amount'])).toMatchObject({
      ok: false,
      reason: { code: 'domain-missing' },
    });
    expect(ops.applyDomain(schema, id, ['nope'])).toMatchObject({
      ok: false,
      reason: { code: 'data-target-missing' },
    });

    const newer = sampleSchema();
    newer.meta = { plugins: { [PLUGIN_ID]: { version: 9, value: { domains: [] } } } };
    expect(ops.createDomain(newer, STATUS)).toMatchObject({
      ok: false,
      reason: { code: 'data-newer' },
    });
  });
});
