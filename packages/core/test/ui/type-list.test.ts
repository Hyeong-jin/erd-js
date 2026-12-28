// @vitest-environment happy-dom
// SPEC-UI-003 M2 타입 칸 편집기의 타입 목록 (REQ-TED-012, design.md §6.4, AC-TED-012, 가정 A1).
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, mountKit, s0Schema, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (schema?: Schema): Kit => {
  const k = mountKit(schema ? { schema } : {});
  kits.push(k);
  k.cellRects.set('orders.memo|type', { x: 480, y: 94, width: 70, height: 24, virtual: false });
  return k;
};
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as Record<string, unknown>);
const openType = (k: Kit): HTMLInputElement => {
  k.emit('editrequest', {
    type: 'cell',
    tableId: 'orders',
    columnId: 'orders.memo',
    field: 'type',
    seed: null,
    source: 'keyboard',
  });
  const input = k.root.querySelector<HTMLInputElement>('[data-erd-part="inlineEditor"] input');
  if (!input) throw new Error('type editor did not open');
  return input;
};
const options = (k: Kit) => [...k.root.querySelectorAll<HTMLElement>('[role="option"]')];
const optionText = (k: Kit) => options(k).map((o) => o.textContent);
const highlighted = (k: Kit) =>
  options(k)
    .filter((o) => o.getAttribute('aria-selected') === 'true')
    .map((o) => o.textContent);
/** memo 컬럼을 바꾼 S0 */
const withMemo = (patch: Record<string, unknown>, extra: Partial<Schema> = {}): Schema => {
  const schema = s0Schema();
  const memo = schema.tables[1]?.columns[1] as unknown as Record<string, unknown>;
  for (const [name, value] of Object.entries(patch)) {
    if (value === undefined) Reflect.deleteProperty(memo, name);
    else memo[name] = value;
  }
  return { ...schema, ...extra };
};

describe('AC-TED-012 타입 목록 (REQ-TED-012)', () => {
  it('(1) Enter로 열면 항목 17개, 강조는 지금 논리 타입 VARCHAR', () => {
    const k = kit();
    openType(k);
    expect(options(k)).toHaveLength(17);
    expect(highlighted(k)).toEqual(['VARCHAR']);
  });

  it('연 직후(다른 알림 없이) 목록은 입력칸 바로 아래, 같은 왼쪽 끝에 놓인다(M2 실제 앱 결함)', () => {
    const k = kit();
    const input = openType(k);
    const list = k.root.querySelector<HTMLElement>('[data-erd-type-list]') as HTMLElement;
    // 칸 사각형 y 94, 높이 24, 왼쪽 여백 5(cell-ring.ts): 입력칸 왼쪽 475px, 목록 위 끝 = 칸 아래 끝 94 + 24 = 118px
    expect(input.style.left).toBe('475px');
    expect(list.style.left).toBe(input.style.left);
    expect(list.style.top).toBe('118px');
  });

  it('(2) 글자 int: SMALLINT·INTEGER·BIGINT(포함 거르기, 표 순서), 강조 SMALLINT', () => {
    const k = kit();
    const input = openType(k);
    typeInto(input, 'int');
    expect(optionText(k)).toEqual(['SMALLINT', 'INTEGER', 'BIGINT']);
    expect(highlighted(k)).toEqual(['SMALLINT']);
  });

  it('(3) ArrowUp 한 번이면 강조가 끝 항목 BIGINT로 돌고, Enter는 그 타입으로 updateColumn 하나', () => {
    const k = kit();
    const input = openType(k);
    typeInto(input, 'int');
    key(input, 'ArrowUp');
    expect(highlighted(k)).toEqual(['BIGINT']);
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { dataType: 'BIGINT' },
      },
    ]);
  });

  it('(4) VARCHAR(50) 입력: 목록이 비어 noTypeMatch 줄, Enter는 dataType VARCHAR(50) 명령 하나', () => {
    const k = kit();
    const input = openType(k);
    typeInto(input, 'VARCHAR(50)');
    expect(options(k)).toHaveLength(0);
    expect(k.root.querySelector('[data-erd-type-list]')?.textContent).toContain(LABELS.noTypeMatch);
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { dataType: 'VARCHAR(50)' },
      },
    ]);
  });

  it('(5) MONEY 입력 후 Enter: dataType MONEY', () => {
    const k = kit();
    const input = openType(k);
    typeInto(input, 'MONEY');
    key(input, 'Enter');
    expect(executes(k).map((c) => c.set)).toEqual([{ dataType: 'MONEY' }]);
  });

  it('(6) 저장 타입 VARCHAR(100)(길이 필드 없음)에서 NVARCHAR 항목을 누르면 인자를 옮긴 한 명령', () => {
    const k = kit(withMemo({ dataType: 'VARCHAR(100)', length: undefined }));
    openType(k);
    const item = options(k).find((o) => o.textContent === 'NVARCHAR') as HTMLElement;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    item.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    item.click();
    expect(executes(k).map((c) => c.set)).toEqual([{ dataType: 'NVARCHAR', length: 100 }]);
  });

  it('(7) 대상 DB oracle, 물리명 보기: "DDL: VARCHAR2(100)" 줄', () => {
    const k = kit(withMemo({}, { target: 'oracle' }));
    k.editor.setView({ names: 'physical' });
    openType(k);
    expect(k.root.querySelector('[data-erd-ddl]')?.textContent).toBe('DDL: VARCHAR2(100)');
  });

  it('(8) 그 컬럼에 oracle 재정의 CLOB이 있으면 DDL 줄 대신 안내 문구와 <code>CLOB</code>, physicalTypes는 그대로', () => {
    const k = kit(withMemo({ physicalTypes: { oracle: 'CLOB' } }, { target: 'oracle' }));
    k.editor.setView({ names: 'physical' });
    const input = openType(k);
    const line = k.root.querySelector('[data-erd-ddl]');
    expect(line?.textContent).toBe(`${LABELS.typeOverrideNote} CLOB`);
    expect(line?.querySelector('code')?.textContent).toBe('CLOB');
    typeInto(input, 'TEXT');
    key(input, 'Enter');
    for (const c of executes(k)) {
      expect(Object.keys(c.set as object)).not.toContain('physicalTypes');
    }
  });

  it('(9) 입력칸 combobox·aria-expanded·aria-activedescendant, 목록 listbox, 항목 option·강조만 aria-selected', () => {
    const k = kit();
    const input = openType(k);
    const list = k.root.querySelector('[role="listbox"]') as HTMLElement;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    const active = options(k).find(
      (o) => o.getAttribute('aria-selected') === 'true',
    ) as HTMLElement;
    expect(input.getAttribute('aria-activedescendant')).toBe(active.id);
    expect(options(k).filter((o) => o.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(list.getAttribute('aria-label')).toBe(LABELS.typeList);
  });
});
