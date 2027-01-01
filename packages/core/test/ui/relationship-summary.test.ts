// @vitest-environment happy-dom
// SPEC-REL-001 M3 작업 6 — 속성 패널의 관계 요약·끝으로 이동·컬럼 대응 표·동사구 (REQ-REL-018 M3 몫, design.md §9.7, AC-REL-018 (1)~(3)).
// 경로 옆면·초기화는 M4 몫이다. 부품은 공개 API(execute·focusElement·serialize)만 부른다. 사용자 문자열은 텍스트 노드로만 들어간다.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (readOnly = false): Kit => {
  const k = mountKit({ schema: scene(), readOnly });
  kits.push(k);
  return k;
};
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const panel = (k: Kit) => k.part('inspector');
const field = <T extends HTMLElement = HTMLInputElement>(k: Kit, name: string): T => {
  const found = panel(k).querySelector<T>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const pick = (select: HTMLSelectElement, value: string): void => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};

/** AC-REL-018 Given: 대상 mssql, 연결 cc.a와 소유 cc.b를 함께 가진 관계 cpcc(부모 cp(a, b)) */
function scene(): Schema {
  const col = (t: string, n: string, type: string, pk = false, extra = {}) => ({
    id: `${t}.${n}`,
    physicalName: n,
    dataType: type,
    nullable: !pk,
    primaryKey: pk,
    ...extra,
  });
  return {
    version: 1,
    target: 'mssql',
    tables: [
      {
        id: 'cp',
        physicalName: 'cp',
        columns: [col('cp', 'a', 'INT', true), col('cp', 'b', 'INT', true)],
      },
      {
        id: 'cc',
        physicalName: 'cc',
        columns: [
          col('cc', 'ccid', 'INT', true),
          col('cc', 'a', 'INT'),
          col('cc', 'b', 'INT'),
          col('cc', 'z', 'INT'),
        ],
      },
    ],
    relationships: [
      {
        id: 'cpcc',
        parentTableId: 'cp',
        parentColumnIds: ['cp.a', 'cp.b'],
        childTableId: 'cc',
        childColumnIds: ['cc.a', 'cc.b'],
        ownedChildColumnIds: ['cc.b'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

async function open(k: Kit): Promise<void> {
  k.select(['cpcc']);
  await k.frame();
}

describe('AC-REL-018 (1) 요약 줄과 끝으로 이동 (REQ-REL-018)', () => {
  it('요약 글자가 부모(컬럼) → 자식(컬럼)이고, 부모로·자식으로 버튼이 그 끝 테이블을 고른다', async () => {
    const k = kit();
    await open(k);
    const summary = panel(k).querySelector('[data-erd-summary]');
    expect(summary?.textContent).toBe(`cp(a, b) ${LABELS.relationshipArrow} cc(a, b)`);
    const goParent = panel(k).querySelector<HTMLButtonElement>('[data-action="go-parent"]');
    const goChild = panel(k).querySelector<HTMLButtonElement>('[data-action="go-child"]');
    expect([goParent?.textContent, goChild?.textContent]).toEqual([
      LABELS.goToParent,
      LABELS.goToChild,
    ]);
    goParent?.click();
    expect(k.editor.getSelection()).toEqual(['cp']);
    await open(k);
    panel(k).querySelector<HTMLButtonElement>('[data-action="go-child"]')?.click();
    expect(k.editor.getSelection()).toEqual(['cc']);
    expect(executes(k)).toEqual([]);
  });
});

describe('AC-REL-018 (2) 컬럼 대응 표 (REQ-REL-018, design.md §9.7)', () => {
  it('행마다 부모 컬럼, 자식 컬럼 선택(기존 컬럼들 + 새 컬럼), 소유·연결 표시가 있다', async () => {
    const k = kit();
    await open(k);
    const rows = [...panel(k).querySelectorAll<HTMLElement>('[data-erd-map-row]')];
    expect(rows.map((r) => r.querySelector('[data-erd-parent-column]')?.textContent)).toEqual([
      'a',
      'b',
    ]);
    expect(rows.map((r) => r.querySelector('[data-erd-ownership]')?.textContent)).toEqual([
      LABELS.linkedColumn,
      LABELS.ownedColumn,
    ]);
    const first = field<HTMLSelectElement>(k, 'pair-0');
    expect([...first.options].map((o) => [o.value, o.textContent])).toEqual([
      ['cc.ccid', 'ccid'],
      ['cc.a', 'a'],
      ['cc.b', 'b'],
      ['cc.z', 'z'],
      ['', LABELS.newColumn],
    ]);
    expect(first.value).toBe('cc.a');
    expect(field<HTMLSelectElement>(k, 'pair-1').value).toBe('cc.b');
  });

  it('자식 쪽을 바꾸면 remapRelationship 하나(나머지 쌍 그대로), 새 컬럼은 null이다', async () => {
    const k = kit();
    await open(k);
    pick(field<HTMLSelectElement>(k, 'pair-0'), 'cc.z');
    await k.frame();
    pick(field<HTMLSelectElement>(k, 'pair-1'), '');
    expect(executes(k)).toEqual([
      {
        type: 'remapRelationship',
        id: 'cpcc',
        pairs: [
          { parentColumnId: 'cp.a', childColumnId: 'cc.z' },
          { parentColumnId: 'cp.b', childColumnId: 'cc.b' },
        ],
      },
      {
        type: 'remapRelationship',
        id: 'cpcc',
        pairs: [
          { parentColumnId: 'cp.a', childColumnId: 'cc.z' },
          { parentColumnId: 'cp.b', childColumnId: null },
        ],
      },
    ]);
    const rel = modelOf(k.editor).relationships[0];
    // 새 소유 컬럼 이름은 cp 고유 키의 새 FK 이름 cp_b다(REQ-CORE-013 개정)
    expect(rel?.childColumnIds).toEqual(['cc.z', 'cc.cp_b']);
  });

  it('거부되면(같은 컬럼 두 번) 선택을 모델 값으로 되돌리고 이유를 보인다', async () => {
    const k = kit();
    await open(k);
    const second = field<HTMLSelectElement>(k, 'pair-1');
    pick(second, 'cc.a');
    expect(second.value).toBe('cc.b');
    const error = second
      .closest('[data-erd-field]')
      ?.querySelector<HTMLElement>('[data-erd-error]');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toMatch(/more than once/);
  });
});

describe('AC-REL-018 (3) 동사구 (REQ-REL-006·018)', () => {
  it('부모 → 자식, 자식 → 부모 동사구를 바꿀 때마다 updateRelationship 하나, 빈 값은 그 칸 지우기', async () => {
    const k = kit();
    await open(k);
    const parent = field(k, 'phraseParent');
    typeInto(parent, '가진다');
    key(parent, 'Enter');
    const child = field(k, 'phraseChild');
    typeInto(child, '속한다');
    key(child, 'Enter');
    typeInto(parent, '');
    key(parent, 'Enter');
    expect(executes(k)).toEqual([
      { type: 'updateRelationship', relationshipId: 'cpcc', set: { phrase: { parent: '가진다' } } },
      {
        type: 'updateRelationship',
        relationshipId: 'cpcc',
        set: { phrase: { parent: '가진다', child: '속한다' } },
      },
      { type: 'updateRelationship', relationshipId: 'cpcc', set: { phrase: { child: '속한다' } } },
    ]);
    expect(modelOf(k.editor).relationships[0]?.phrase).toEqual({ child: '속한다' });
  });

  it('읽기 전용이면 대응 표는 비활성이고 동사구는 입력할 수 없으며, 이동 버튼은 남는다', async () => {
    const k = kit(true);
    await open(k);
    expect(field<HTMLSelectElement>(k, 'pair-0').disabled).toBe(true);
    expect(field(k, 'phraseParent').readOnly).toBe(true);
    expect(panel(k).querySelector('[data-action="go-parent"]')).not.toBeNull();
  });
});
