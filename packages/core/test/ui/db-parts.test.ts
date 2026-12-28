// @vitest-environment happy-dom
// SPEC-DB-001 M3 UI 부품 (REQ-DB-017, design.md §6.4·§6.5 U-40~U-42, plan.md B-13, acceptance.md AC-DB-011 (나)·AC-DB-017).
// 툴바 대상 선택기, 속성 패널 논리 타입 선택기와 DB별 재정의 입력칸. 부품은 공개 API(execute·serialize)만 부른다.
import { afterEach, describe, expect, it } from 'vitest';
import { physicalTypeText } from '../../src/dialects/index.js';
import { LOGICAL_TYPES } from '../../src/model/data-types.js';
import type { Column, Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, s0Schema, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const targetSelect = (k: Kit): HTMLSelectElement => {
  const found = k
    .part('toolbar')
    .querySelector<HTMLSelectElement>(`select[aria-label="${LABELS.targetDb}"]`);
  if (!found) throw new Error('no target selector');
  return found;
};
const field = <T extends HTMLElement = HTMLInputElement>(k: Kit, name: string): T => {
  const found = k.part('inspector').querySelector<T>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const pick = (select: HTMLSelectElement, value: string): void => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
async function selectNow(k: Kit, ids: string[]): Promise<void> {
  k.select(ids);
  await k.frame();
}
const options = (select: HTMLSelectElement) =>
  [...select.options].map((o) => [o.value, o.textContent]);
const withTarget = (target: string | undefined, columns?: Column[]): Schema => {
  const s = s0Schema();
  const tables = columns
    ? s.tables.map((t) => (t.id === 'orders' ? { ...t, columns: [...t.columns, ...columns] } : t))
    : s.tables;
  return { ...s, tables, ...(target === undefined ? {} : { target }) };
};
const memo = (k: Kit) =>
  modelOf(k.editor)
    .tables.find((t) => t.id === 'orders')
    ?.columns.find((c) => c.id === 'orders.memo');

describe('툴바 대상 선택기 (U-40, F-31, design.md §6.4)', () => {
  it('목록은 지정 안 함과 다섯 DB(영어 고유명사)다. 대상 없는 모델이면 지정 안 함', () => {
    const k = kit();
    expect(options(targetSelect(k))).toEqual([
      ['', LABELS.targetNone],
      ['oracle', 'Oracle'],
      ['mssql', 'SQL Server'],
      ['postgresql', 'PostgreSQL'],
      ['mysql', 'MySQL'],
      ['sqlite', 'SQLite'],
    ]);
    expect(targetSelect(k).value).toBe('');
  });

  it('PostgreSQL을 고르면 updateSchema 명령 하나, 직렬화에 @target postgresql, 지정 안 함은 대상 지우기', async () => {
    const k = kit();
    pick(targetSelect(k), 'postgresql');
    expect(executes(k)).toEqual([{ type: 'updateSchema', set: { target: 'postgresql' } }]);
    expect(k.editor.serialize('erd').split('\n')[1]).toBe('@target postgresql');
    await k.frame();
    expect(targetSelect(k).value).toBe('postgresql');
    pick(targetSelect(k), '');
    expect(executes(k).at(-1)).toEqual({ type: 'updateSchema', set: { target: undefined } });
    expect(modelOf(k.editor)).not.toHaveProperty('target');
  });

  it('변경 알림(실행 취소 포함)마다 지금 값으로 다시 맞춘다', async () => {
    const k = kit({ schema: withTarget('oracle') });
    expect(targetSelect(k).value).toBe('oracle');
    pick(targetSelect(k), 'mysql');
    await k.frame();
    k.editor.undo();
    await k.frame();
    expect(targetSelect(k).value).toBe('oracle');
  });

  it('모르는 대상(mariadb)이면 맨 위에 "알 수 없음: mariadb"를 선택된 상태로 보이고, 그 항목을 골라도 값은 그대로다', async () => {
    const k = kit({ schema: withTarget('mariadb') });
    const select = targetSelect(k);
    expect(options(select)[0]?.[1]).toBe(`${LABELS.targetUnknown}: mariadb`);
    expect(select.selectedIndex).toBe(0);
    const before = k.editor.serialize('erd');
    pick(select, select.options[0]?.value ?? '');
    expect(executes(k)).toEqual([]);
    expect(k.editor.serialize('erd')).toBe(before);
    pick(select, 'oracle');
    expect(executes(k)).toEqual([{ type: 'updateSchema', set: { target: 'oracle' } }]);
    await k.frame();
    expect(options(targetSelect(k))).toHaveLength(6);
  });

  it('읽기 전용이면 값만 보이고 바꾸지 못한다', () => {
    const k = kit({ schema: withTarget('mysql'), readOnly: true });
    expect(targetSelect(k).disabled).toBe(true);
    expect(targetSelect(k).value).toBe('mysql');
  });
});

describe('속성 패널 논리 타입 선택기 (U-41, F-32)', () => {
  it('17개 논리 타입이 나열되고, 지금 해석된 논리 타입이 선택되어 있다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const select = field<HTMLSelectElement>(k, 'logicalType');
    expect([...select.options].map((o) => o.value)).toEqual([...LOGICAL_TYPES]);
    expect(select.value).toBe('VARCHAR');
  });

  it('NVARCHAR를 고르면 updateColumn 명령 하나로 표준 이름을 쓰고 길이는 그대로다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    pick(field<HTMLSelectElement>(k, 'logicalType'), 'NVARCHAR');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { dataType: 'NVARCHAR' },
      },
    ]);
    expect(memo(k)).toMatchObject({ dataType: 'NVARCHAR', length: 100 });
  });

  it('저장 문자열에 인자가 있고 필드가 비어 있으면 그 인자를 필드로 함께 옮긴다', async () => {
    const k = kit({
      schema: withTarget(undefined, [
        {
          id: 'orders.code',
          physicalName: 'code',
          dataType: 'varchar(40)',
          nullable: true,
          primaryKey: false,
        },
        {
          id: 'orders.amt',
          physicalName: 'amt',
          dataType: 'NUMBER(12,2)',
          nullable: true,
          primaryKey: false,
        },
      ]),
    });
    await selectNow(k, ['orders.code']);
    pick(field<HTMLSelectElement>(k, 'logicalType'), 'NVARCHAR');
    await selectNow(k, ['orders.amt']);
    // NUMBER(12,2)는 이미 DECIMAL로 해석되므로 다른 논리 타입을 골라 인자가 옮겨지는지 본다
    pick(field<HTMLSelectElement>(k, 'logicalType'), 'FLOAT');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.code',
        set: { dataType: 'NVARCHAR', length: 40 },
      },
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.amt',
        set: { dataType: 'FLOAT', precision: 12, scale: 2 },
      },
    ]);
  });

  it('원문 타입 컬럼이면 맨 위에 "사용자 정의: <저장 타입>"이 선택되어 있고, 그 항목은 아무것도 바꾸지 않는다', async () => {
    const k = kit({
      schema: withTarget(undefined, [
        {
          id: 'orders.flag',
          physicalName: 'flag',
          dataType: 'TINYINT(4)',
          nullable: true,
          primaryKey: false,
        },
      ]),
    });
    await selectNow(k, ['orders.flag']);
    const select = field<HTMLSelectElement>(k, 'logicalType');
    expect(select.options).toHaveLength(18);
    expect(select.options[0]?.textContent).toBe(`${LABELS.customType}: TINYINT(4)`);
    expect(select.selectedIndex).toBe(0);
    pick(select, select.options[0]?.value ?? '');
    expect(executes(k)).toEqual([]);
  });

  it('자유 입력으로 원문 타입이 되면 열린 선택기가 사용자 정의 항목을 다시 보인다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const input = field(k, 'dataType');
    typeInto(input, 'MONEY');
    key(input, 'Enter');
    await k.frame();
    const select = field<HTMLSelectElement>(k, 'logicalType');
    expect(select.options[0]?.textContent).toBe(`${LABELS.customType}: MONEY`);
    expect(select.selectedIndex).toBe(0);
  });
});

describe('속성 패널 DB별 재정의 입력칸 (U-42, F-33, plan.md B-13)', () => {
  it('다섯 입력칸의 자리표시는 그 DB의 기본 물리 타입 글자다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const column = memo(k) as Column;
    for (const db of ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const) {
      const input = field(k, `physicalTypes.${db}`);
      expect(input.placeholder, db).toBe(physicalTypeText(column, db));
      expect(input.value, db).toBe('');
    }
  });

  it('oracle 칸에 CLOB 입력 후 Enter → @dbtype 줄, 비우고 Enter → 키 없음(physicalTypes undefined)', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const input = field(k, 'physicalTypes.oracle');
    typeInto(input, 'CLOB');
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { physicalTypes: { oracle: 'CLOB' } },
      },
    ]);
    expect(k.editor.serialize('erd')).toContain('@dbtype orders.memo oracle CLOB');
    await k.frame();
    typeInto(field(k, 'physicalTypes.oracle'), '');
    key(field(k, 'physicalTypes.oracle'), 'Enter');
    expect(executes(k).at(-1)).toEqual({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.memo',
      set: { physicalTypes: undefined },
    });
    expect(k.editor.serialize('erd')).not.toContain('@dbtype');
    expect(memo(k)).not.toHaveProperty('physicalTypes');
  });

  it('지금 묶음을 복사해 그 DB 키 하나만 바꾼다: 모르는 키(duckdb)와 모르는 대상(mariadb)이 남고 거부되지 않는다(AC-DB-011 (나))', async () => {
    const k = kit({
      schema: withTarget('mariadb', [
        {
          id: 'orders.d',
          physicalName: 'd',
          dataType: 'VARCHAR',
          length: 20,
          nullable: true,
          primaryKey: false,
          physicalTypes: { duckdb: 'VARCHAR' },
        },
      ]),
    });
    await selectNow(k, ['orders.d']);
    const input = field(k, 'physicalTypes.mssql');
    typeInto(input, 'nvarchar(20)');
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.d',
        set: { physicalTypes: { duckdb: 'VARCHAR', mssql: 'nvarchar(20)' } },
      },
    ]);
    const erd = k.editor.serialize('erd');
    expect(erd).toContain('@target mariadb');
    expect(erd).toContain('@dbtype orders.d duckdb VARCHAR');
    expect(erd).toContain('@dbtype orders.d mssql `nvarchar(20)`');
    expect(k.part('inspector').querySelector('[data-erd-error]:not([hidden])')).toBeNull();
  });

  it('길이가 바뀌면 자리표시를 다시 맞춘다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const length = field(k, 'length');
    typeInto(length, '30');
    key(length, 'Enter');
    await k.frame();
    expect(field(k, 'physicalTypes.oracle').placeholder).toBe('VARCHAR2(30)');
  });

  it('읽기 전용이면 논리 타입 선택기는 비활성, 재정의 입력칸은 읽기만', async () => {
    const k = kit({ readOnly: true });
    await selectNow(k, ['orders.memo']);
    expect(field<HTMLSelectElement>(k, 'logicalType').disabled).toBe(true);
    expect(field(k, 'physicalTypes.oracle').readOnly).toBe(true);
  });
});
