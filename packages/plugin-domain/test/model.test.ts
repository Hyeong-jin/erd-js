import { describe, expect, it } from 'vitest';
import { createStore, LOGICAL_TYPES, type Command } from '@erd-js/core/model';
import { migrate } from '../src/migrate.js';
import {
  findColumn,
  loadDomain,
  PLUGIN_ID,
  run,
  sampleSchema,
  STATUS,
  storedDomains,
} from './support.js';

// AC-PLG-023 (SPEC-PLUGIN-001 REQ-PLG-023, design.md §9.1)

const ID_PATTERN = /^d-[0-9a-f]{16}$/;

describe('AC-PLG-023 도메인 데이터 모양', () => {
  it('ENUM 도메인과 DECIMAL 도메인을 만들어 적용하면 문서·컬럼 데이터 모양이 설계와 같다', async () => {
    const { ops } = await loadDomain();
    const store = createStore(sampleSchema());

    const made = ops.createDomain(store.getSchema(), STATUS);
    run(store, made);
    if (!made.ok) throw new Error('unreachable');
    const money = ops.createDomain(store.getSchema(), {
      name: '금액',
      physicalName: 'money',
      logicalType: 'DECIMAL',
      precision: 10,
      scale: 2,
      nullable: true,
    });
    run(store, money);
    if (!money.ok) throw new Error('unreachable');

    const domains = storedDomains(store.getSchema());
    expect(domains).toHaveLength(2);
    const first = domains[0] as Record<string, unknown>;
    expect(first['id']).toMatch(ID_PATTERN);
    expect(first['id']).toBe(made.id);
    expect(first).toMatchObject({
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
      base: null,
    });
    expect(LOGICAL_TYPES).toContain(first['logicalType']);
    expect(domains[1]).toMatchObject({ id: money.id, logicalType: 'DECIMAL', base: null });
    expect(domains[1]).not.toHaveProperty('length');
    expect(store.getSchema().meta?.['plugins']).toMatchObject({ [PLUGIN_ID]: { version: 1 } });

    const applied = ops.applyDomain(store.getSchema(), made.id, ['T1.status', 'T2.status']);
    if (!applied.ok) throw new Error(JSON.stringify(applied));
    const commands = (applied.command as Extract<Command, { type: 'batch' }>).commands;
    expect(applied.command.type).toBe('batch');
    const updates = commands.filter((c) => c.type === 'updateColumn');
    expect(updates).toHaveLength(2);
    for (const update of updates) {
      expect(Object.keys(update.set).sort()).toEqual(
        ['dataType', 'defaultValue', 'extra', 'length', 'nullable', 'precision', 'scale'].sort(),
      );
    }
    run(store, applied);
    run(store, ops.applyDomain(store.getSchema(), money.id, ['T1.amount']));

    const schema = store.getSchema();
    for (const id of ['T1.status', 'T2.status']) {
      const col = findColumn(schema, id);
      expect(col.extra?.['plugins']).toEqual({
        [PLUGIN_ID]: { version: 1, value: { domainId: made.id } },
      });
      expect(col).toMatchObject({
        dataType: 'VARCHAR',
        length: 10,
        nullable: false,
        defaultValue: "'A'",
      });
    }
    const amount = findColumn(schema, 'T1.amount');
    expect(amount).toMatchObject({ dataType: 'DECIMAL', precision: 10, scale: 2, nullable: true });
    expect(amount).not.toHaveProperty('length');
    expect(amount.extra?.['plugins']).toEqual({
      [PLUGIN_ID]: { version: 1, value: { domainId: money.id } },
    });
  });

  it('17개 밖 논리 타입과 틀린 입력은 명령 없이 거절된다', async () => {
    const { ops } = await loadDomain();
    const schema = sampleSchema();
    const base = { name: 'x', physicalName: 'x', logicalType: 'INTEGER', nullable: true };
    const bad: unknown[] = [
      { ...base, logicalType: 'MONEY' },
      { ...base, logicalType: 'varchar' },
      { ...base, name: '' },
      { ...base, physicalName: 3 },
      { ...base, nullable: 'yes' },
      { ...base, length: -1 },
      { ...base, precision: 1.5 },
      { ...base, defaultValue: 0 },
      { ...base, description: false },
      { ...base, values: 'A' },
      { ...base, values: [{ code: 'A' }] },
      null,
      'domain',
    ];
    for (const input of bad) {
      const result = ops.createDomain(schema, input as never);
      expect(result.ok, JSON.stringify(input)).toBe(false);
      if (!result.ok) expect(result.reason.code).toBe('domain-invalid');
    }
    // nullable을 빼면 true로 둔다
    const loose = ops.createDomain(schema, { name: 'n', physicalName: 'n', logicalType: 'TEXT' });
    expect(loose.ok).toBe(true);
  });

  it('새 ID는 문서에 있는 ID와 겹치지 않고, crypto가 없으면 Math.random으로 만든다', async () => {
    const { ops } = await loadDomain();
    const store = createStore(sampleSchema());
    const saved = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      for (let i = 0; i < 3; i += 1) {
        const made = ops.createDomain(store.getSchema(), { ...STATUS, name: `d${i}` });
        expect(made.ok && made.id).toMatch(ID_PATTERN);
        run(store, made);
      }
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: saved, configurable: true });
    }
    const ids = storedDomains(store.getSchema()).map((d) => d['id']);
    expect(new Set(ids).size).toBe(3);
  });

  it('이관 v1: 첫 판이라 값을 그대로 돌려준다(v0 가짜 판으로 경로를 본다)', () => {
    const value = { domains: [{ id: 'd-0000000000000001', name: 'x' }], other: 1 };
    expect(migrate(value, 0)).toBe(value);
  });

  it('도메인 값에 모르는 키·base 객체가 있으면 고쳐 쓸 때 보존한다', async () => {
    const { ops } = await loadDomain();
    const schema = sampleSchema();
    schema.meta = {
      plugins: {
        [PLUGIN_ID]: {
          version: 1,
          value: {
            future: true,
            domains: [
              {
                id: 'd-00000000000000aa',
                name: 'kept',
                physicalName: 'kept',
                logicalType: 'INTEGER',
                nullable: true,
                base: { rev: 3 },
              },
              'not a domain',
            ],
          },
        },
      },
    };
    const store = createStore(schema);
    run(store, ops.updateDomain(store.getSchema(), 'd-00000000000000aa', { description: 'd' }));
    const value = (store.getSchema().meta?.['plugins'] as Record<string, { value: unknown }>)[
      PLUGIN_ID
    ]?.value as Record<string, unknown>;
    expect(value['future']).toBe(true);
    expect(value['domains']).toEqual([
      {
        id: 'd-00000000000000aa',
        name: 'kept',
        physicalName: 'kept',
        logicalType: 'INTEGER',
        nullable: true,
        description: 'd',
        base: { rev: 3 },
      },
    ]);
  });
});
