// @vitest-environment happy-dom
// SPEC-REL-001 M1b 작업 7 — 속성 패널의 제약 이름 입력과 참조 동작 선택 목록 (REQ-REL-018 M1 몫, design.md §6·§9.7,
// AC-REL-018 (3)·(4), AC-REL-004 속성 패널 부분). 요약 줄·대응 표·동사구·경로는 M3·M4 몫이다.
// 부품은 공개 API(execute·serialize)만 부른다. 사용자 문자열은 텍스트 노드로만 들어간다.
import { afterEach, describe, expect, it } from 'vitest';
import { REFERENTIAL_ACTIONS, STANDARD_ACTIONS } from '../../src/dialects/index.js';
import { DATABASES } from '../../src/model/data-types.js';
import type { Relationship, Schema } from '../../src/model/types.js';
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
const field = <T extends HTMLElement = HTMLInputElement>(k: Kit, name: string): T => {
  const found = k.part('inspector').querySelector<T>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const pick = (select: HTMLSelectElement, value: string): void => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
const options = (select: HTMLSelectElement) =>
  [...select.options].map((o) => [o.value, o.textContent, o.disabled]);
const withRel = (target: string | undefined, extra: Partial<Relationship> = {}): Schema => {
  const s = s0Schema();
  const relationships = s.relationships.map((r) => ({ ...r, ...extra }));
  return { ...s, relationships, ...(target === undefined ? {} : { target }) };
};
async function open(k: Kit): Promise<void> {
  k.select(['r1']);
  await k.frame();
}
const unsupported = (action: string): string => `${action} (${LABELS.actionUnsupported})`;

describe('AC-REL-018 (4) 참조 동작 선택 목록 (design.md §6)', () => {
  it('대상 mssql: RESTRICT는 비활성이고 이유 글자가 있다. 지정 안 함 항목이 맨 위다', async () => {
    const k = kit({ schema: withRel('mssql') });
    await open(k);
    for (const name of ['onDelete', 'onUpdate']) {
      const select = field<HTMLSelectElement>(k, name);
      expect(select.tagName).toBe('SELECT');
      expect(options(select)).toEqual([
        ['', LABELS.actionNone, false],
        ['NO ACTION', 'NO ACTION', false],
        ['RESTRICT', unsupported('RESTRICT'), true],
        ['CASCADE', 'CASCADE', false],
        ['SET NULL', 'SET NULL', false],
        ['SET DEFAULT', 'SET DEFAULT', false],
      ]);
      expect(select.value).toBe('');
    }
  });

  it('고르면 updateRelationship 하나, 지정 안 함은 지우기', async () => {
    const k = kit({ schema: withRel('mssql') });
    await open(k);
    pick(field<HTMLSelectElement>(k, 'onDelete'), 'CASCADE');
    expect(executes(k)).toEqual([
      { type: 'updateRelationship', relationshipId: 'r1', set: { onDelete: 'CASCADE' } },
    ]);
    expect(modelOf(k.editor).relationships[0]?.onDelete).toBe('CASCADE');
    await k.frame();
    expect(field<HTMLSelectElement>(k, 'onDelete').value).toBe('CASCADE');
    pick(field<HTMLSelectElement>(k, 'onDelete'), '');
    expect(executes(k).at(-1)).toEqual({
      type: 'updateRelationship',
      relationshipId: 'r1',
      set: { onDelete: undefined },
    });
    expect(modelOf(k.editor).relationships[0]).not.toHaveProperty('onDelete');
  });

  it('모델에 든 표 밖의 값은 맨 위 (그대로 둠) 항목으로 선택되어 있고, 고르지 않으면 명령이 없다', async () => {
    const outside = 'CASCADE; DROP TABLE x';
    const k = kit({ schema: withRel('mssql', { onDelete: outside, onUpdate: 'RESTRICT' }) });
    await open(k);
    const del = field<HTMLSelectElement>(k, 'onDelete');
    expect(options(del)[0]).toEqual([outside, `${outside} (${LABELS.actionKeep})`, false]);
    expect(del.value).toBe(outside);
    const upd = field<HTMLSelectElement>(k, 'onUpdate');
    expect(options(upd)[0]).toEqual(['RESTRICT', `RESTRICT (${LABELS.actionKeep})`, false]);
    expect(upd.value).toBe('RESTRICT');
    pick(del, outside);
    expect(executes(k)).toEqual([]);
    // 표 밖 값을 다른 동작으로 바꾸면 (그대로 둠) 항목은 사라진다
    pick(del, 'NO ACTION');
    await k.frame();
    expect(options(field<HTMLSelectElement>(k, 'onDelete'))[0]).toEqual([
      '',
      LABELS.actionNone,
      false,
    ]);
  });

  it('대상을 바꾸면 열린 패널의 목록이 그 DB 표로 바뀐다', async () => {
    const k = kit({ schema: withRel('postgresql') });
    await open(k);
    const restrict = () =>
      [...field<HTMLSelectElement>(k, 'onDelete').options].find((o) => o.value === 'RESTRICT');
    expect(restrict()?.disabled).toBe(false);
    k.editor.execute({ type: 'updateSchema', set: { target: 'mssql' } });
    await k.frame();
    expect(restrict()?.disabled).toBe(true);
  });

  it('AC-REL-004 속성 패널: DB × 동작마다 활성 여부가 core 표와 같고, 지정 안 함이면 다섯 모두 활성', async () => {
    const rows: string[] = [];
    for (const target of [...DATABASES, undefined]) {
      const k = kit({ schema: withRel(target) });
      await open(k);
      const select = field<HTMLSelectElement>(k, 'onDelete');
      for (const action of STANDARD_ACTIONS) {
        const option = [...select.options].find((o) => o.value === action);
        const allowed = target === undefined || REFERENTIAL_ACTIONS[target].includes(action);
        if (option === undefined || option.disabled === allowed) rows.push(`${target} ${action}`);
      }
    }
    expect(rows).toEqual([]);
  });
});

describe('AC-REL-018 (3) 제약 이름 입력', () => {
  it('Enter로 확정하면 updateRelationship 하나, 빈 값은 지우기', async () => {
    const k = kit({ schema: withRel('mssql') });
    await open(k);
    const input = field(k, 'constraintName');
    expect(input.value).toBe('');
    typeInto(input, 'fk_orders_member');
    expect(executes(k)).toEqual([]);
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateRelationship',
        relationshipId: 'r1',
        set: { constraintName: 'fk_orders_member' },
      },
    ]);
    expect(modelOf(k.editor).relationships[0]?.constraintName).toBe('fk_orders_member');
    typeInto(input, '  ');
    key(input, 'Enter');
    expect(executes(k).at(-1)).toEqual({
      type: 'updateRelationship',
      relationshipId: 'r1',
      set: { constraintName: undefined },
    });
    expect(modelOf(k.editor).relationships[0]).not.toHaveProperty('constraintName');
  });

  it('모델의 제약 이름을 보이고, 읽기 전용이면 입력할 수 없다', async () => {
    const k = kit({ schema: withRel(undefined, { constraintName: '<b>fk</b>' }), readOnly: true });
    await open(k);
    const input = field(k, 'constraintName');
    expect(input.value).toBe('<b>fk</b>');
    expect(input.readOnly).toBe(true);
    expect(field<HTMLSelectElement>(k, 'onDelete').disabled).toBe(true);
    expect(k.part('inspector').querySelector('b')).toBeNull();
  });
});
