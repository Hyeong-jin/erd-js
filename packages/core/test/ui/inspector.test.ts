// @vitest-environment happy-dom
// SPEC-UI-001 M3 속성 패널 (REQ-UI-006·007·009·022, design.md §4.2, 대응표 U-21~U-28·U-38, 결정 D3).
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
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
const field = (k: Kit, name: string): HTMLInputElement | HTMLSelectElement => {
  const found = k.part('inspector').querySelector<HTMLInputElement>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const buttonOf = (k: Kit, label: string): HTMLButtonElement => {
  const found = k
    .part('inspector')
    .querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
// [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013: 컬럼 추가는 편집 묶음 손잡이(tx.execute)로 명령을 낸다
const executes = (k: Kit) =>
  k.calls
    .filter((c) => c.name === 'execute' || c.name === 'tx.execute')
    .map((c) => c.args[0] as { type: string });
async function selectNow(k: Kit, ids: string[]): Promise<void> {
  k.select(ids);
  await k.frame();
}
// SPEC-UI-003 M3(REQ-TED-016): 제약 넷은 누름 단추(aria-pressed)다. 단추면 누르고, 체크 상자·선택이면 지금처럼 바꾼다
const toggle = (input: HTMLInputElement | HTMLSelectElement): void => {
  if (input instanceof HTMLButtonElement) return input.click();
  if (input instanceof HTMLInputElement) input.checked = !input.checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('보이는 내용', () => {
  it('선택 없음·여럿이면 이름 입력칸이 없고, 하나면 그 요소의 속성 입력칸이 있다. 알림 영역은 describeSelection 문구다(U-38)', async () => {
    // 선택 없음 패널을 보려고 'show'(기본은 비었을 때 숨김, 2026-12-09)
    const k = kit({ ui: { inspectorWhenEmpty: 'show' } });
    await k.frame();
    const panel = k.part('inspector');
    expect(panel.querySelectorAll('input, select')).toHaveLength(0);
    expect(panel.textContent).toContain(LABELS.emptyTitle);
    await selectNow(k, ['member', 'orders']);
    // 여럿이면 함께 바꾸는 색 칸만 있고 한 요소의 이름 칸은 없다
    expect(panel.querySelector('[data-field="logicalName"]')).toBeNull();
    expect(panel.textContent).toContain('2');
    await selectNow(k, ['member']);
    expect(field(k, 'logicalName').value).toBe('회원');
    expect(field(k, 'physicalName').value).toBe('member');
    expect(panel.querySelector('[aria-live="polite"]')?.textContent).toBe('selected member');
  });

  it('컬럼 패널은 REQ-UI-006의 열두 속성과 FK 관계 줄을 보인다', async () => {
    const k = kit();
    await selectNow(k, ['orders.member_id']);
    for (const name of [
      'logicalName',
      'physicalName',
      'dataType',
      'length',
      'precision',
      'scale',
      'primaryKey',
      'unique',
      'nullable',
      'autoIncrement',
      'defaultValue',
      'comment',
    ]) {
      expect(field(k, name), name).toBeTruthy();
    }
    expect(k.part('inspector').querySelector('[data-erd-fk]')?.textContent).toContain('(1 : 0..N)');
  });

  it('관계 패널은 이름, 부모·자식 카디널리티, 식별, ON DELETE·UPDATE를 보인다', async () => {
    const k = kit();
    await selectNow(k, ['r1']);
    expect(field(k, 'name').value).toBe('주문자');
    expect(field(k, 'parentCardinality').value).toBe('one');
    expect(field(k, 'childCardinality').value).toBe('zeroOrMany');
    expect((field(k, 'identifying') as HTMLInputElement).checked).toBe(false);
    expect(field(k, 'onDelete')).toBeTruthy();
    expect(field(k, 'onUpdate')).toBeTruthy();
  });
});

describe('확정 (design.md §4.2: Enter·초점 이탈·토글, 키마다 명령 없음)', () => {
  it('U-21 입력 중에는 명령이 없고 Enter에서 updateTable 하나', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const input = field(k, 'logicalName') as HTMLInputElement;
    typeInto(input, '회원');
    typeInto(input, '회원2');
    expect(executes(k)).toHaveLength(0);
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      { type: 'updateTable', tableId: 'member', set: { logicalName: '회원2' } },
    ]);
    // 값이 같으면 초점 이탈이 명령을 만들지 않는다
    input.dispatchEvent(new FocusEvent('blur'));
    expect(executes(k)).toHaveLength(1);
  });

  it('초점 이탈로 확정하고, Escape는 확정하지 않은 값을 되돌린다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const comment = field(k, 'comment') as HTMLInputElement;
    typeInto(comment, 'members');
    comment.dispatchEvent(new FocusEvent('blur'));
    expect(modelOf(k.editor).tables[0]?.comment).toBe('members');
    const name = field(k, 'physicalName') as HTMLInputElement;
    typeInto(name, 'zzz');
    key(name, 'Escape');
    expect(name.value).toBe('member');
    name.dispatchEvent(new FocusEvent('blur'));
    expect(executes(k)).toHaveLength(1);
  });

  it('REQ-UI-009 한글 조합 중 Enter는 확정하지 않고, 조합이 끝난 뒤 Enter가 확정한다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const input = field(k, 'logicalName') as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    typeInto(input, '회원이');
    key(input, 'Enter', { isComposing: true });
    key(input, 'Enter', { keyCode: 229 });
    expect(executes(k)).toHaveLength(0);
    input.dispatchEvent(new CompositionEvent('compositionend'));
    key(input, 'Enter');
    expect(modelOf(k.editor).tables[0]?.logicalName).toBe('회원이');
  });

  it('U-22 컬럼 타입·길이(숫자)·NULL 토글, 숫자가 아니면 명령 없이 이유를 보인다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const type = field(k, 'dataType') as HTMLInputElement;
    typeInto(type, 'BIGINT');
    key(type, 'Enter');
    const length = field(k, 'length') as HTMLInputElement;
    typeInto(length, 'abc');
    key(length, 'Enter');
    expect(length.getAttribute('aria-invalid')).toBe('true');
    typeInto(length, '200');
    key(length, 'Enter');
    toggle(field(k, 'nullable'));
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { dataType: 'BIGINT' },
      },
      { type: 'updateColumn', tableId: 'orders', columnId: 'orders.memo', set: { length: 200 } },
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { nullable: false },
      },
    ]);
    expect(length.getAttribute('aria-invalid')).toBeNull();
  });

  it('U-23 관계 이름과 카디널리티 선택', async () => {
    const k = kit();
    await selectNow(k, ['r1']);
    const name = field(k, 'name') as HTMLInputElement;
    typeInto(name, '구매자');
    key(name, 'Enter');
    const parent = field(k, 'parentCardinality');
    parent.value = 'zeroOrOne';
    toggle(parent);
    expect(executes(k)).toEqual([
      { type: 'updateRelationship', relationshipId: 'r1', set: { name: '구매자' } },
      { type: 'updateRelationship', relationshipId: 'r1', set: { parentCardinality: 'zeroOrOne' } },
    ]);
  });
});

/** 식별 관계 A → B, 비식별 B → A, 비식별 필수 C → D (AC-UI-007) */
function cycleSchema(): Schema {
  const table = (id: string, fk?: string): Schema['tables'][number] => ({
    id,
    physicalName: id,
    columns: [
      { id: `${id}.id`, physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      ...(fk
        ? [
            {
              id: `${id}.${fk}`,
              physicalName: fk,
              dataType: 'INT',
              nullable: false,
              primaryKey: false,
            },
          ]
        : []),
    ],
  });
  return {
    version: 1,
    tables: [
      {
        ...table('A'),
        columns: [
          ...table('A').columns,
          {
            id: 'A.b_id',
            physicalName: 'b_id',
            dataType: 'INT',
            nullable: true,
            primaryKey: false,
          },
          {
            id: 'A.b_a_id',
            physicalName: 'b_a_id',
            dataType: 'INT',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        ...table('B'),
        columns: [
          ...table('B').columns,
          {
            id: 'B.a_id',
            physicalName: 'a_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
      table('C'),
      table('D', 'c_id'),
    ],
    relationships: [
      {
        id: 'rAB',
        parentTableId: 'A',
        parentColumnIds: ['A.id'],
        childTableId: 'B',
        childColumnIds: ['B.a_id'],
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
      {
        id: 'rBA',
        parentTableId: 'B',
        parentColumnIds: ['B.id', 'B.a_id'],
        childTableId: 'A',
        childColumnIds: ['A.b_id', 'A.b_a_id'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
      {
        id: 'rCD',
        parentTableId: 'C',
        parentColumnIds: ['C.id'],
        childTableId: 'D',
        childColumnIds: ['D.c_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

describe('거부와 연쇄 (REQ-UI-007)', () => {
  it('거부되면 기호와 문장으로 이유를 보이고 aria-describedby로 입력과 잇고, 값은 거부 전 값이다', async () => {
    const k = kit({ schema: cycleSchema() });
    await selectNow(k, ['rBA']);
    const identifying = field(k, 'identifying') as HTMLInputElement;
    toggle(identifying);
    const result = executes(k);
    expect(result).toHaveLength(1);
    expect(identifying.checked).toBe(false);
    const describedBy = identifying.getAttribute('aria-describedby') ?? '';
    const reason = describedBy
      .split(' ')
      .map((id) => document.getElementById(id))
      .find((e) => e?.hasAttribute('data-erd-error'));
    expect(reason?.querySelector('svg[data-erd-icon="warning"]')).not.toBeNull();
    expect(reason?.textContent?.length).toBeGreaterThan(0);
    expect(identifying.getAttribute('aria-invalid')).toBe('true');
  });

  it('식별로 바꿀 수 없는 관계는 이유를 미리 설명으로 보인다(design.md §4.2)', async () => {
    const k = kit({ schema: cycleSchema() });
    await selectNow(k, ['rBA']);
    const identifying = field(k, 'identifying');
    const hint = k.part('inspector').querySelector('[data-erd-hint]');
    expect(hint?.textContent).toBe(LABELS.identifyingCycle);
    // 설명은 aria-describedby로 입력과 잇고, 입력은 막지 않는다(AC-UI-007 첫 시도는 명령이 거부)
    expect(identifying.getAttribute('aria-describedby')).toContain(hint?.id ?? '-');
    expect(identifying.getAttribute('aria-disabled')).toBeNull();
  });

  it('FK 컬럼을 NULL 허용으로 바꾸면 연쇄로 바뀐 관계를 기호와 문장으로 보이고, 다시 열지 않아도 카디널리티가 0..1이다', async () => {
    const k = kit({ schema: cycleSchema() });
    await selectNow(k, ['D.c_id']);
    const nullable = field(k, 'nullable');
    toggle(nullable);
    await k.frame();
    const note = k.part('inspector').querySelector('[data-erd-cascade]');
    expect(note?.querySelector('svg[data-erd-icon="info"]')).not.toBeNull();
    expect(note?.textContent).toContain('0..1');
    expect(nullable.getAttribute('aria-describedby')).toContain(note?.id ?? '-');
    expect(k.part('inspector').querySelector('[data-erd-fk]')?.textContent).toContain(
      '(0..1 : 0..N)',
    );
  });
});

describe('구조 편집 (REQ-UI-022, U-24~U-28)', () => {
  it('U-24 컬럼 추가: addColumn 하나, 새 컬럼 선택, 이름 사각형이 없으면 속성 패널 이름 칸에 초점(D3)', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    buttonOf(k, LABELS.addColumn).click();
    const cmd = executes(k)[0] as {
      type: string;
      column: { id: string; physicalName: string; dataType: string; length: number };
    };
    expect(cmd.type).toBe('addColumn');
    expect(cmd.column).toMatchObject({
      physicalName: 'column_1',
      dataType: 'VARCHAR',
      length: 255,
    });
    expect(k.calls.filter((c) => c.name === 'focusElement').map((c) => c.args[0])).toEqual([
      cmd.column.id,
    ]);
    await k.frame();
    expect(document.activeElement).toBe(field(k, 'physicalName'));
  });

  it('U-24 새 컬럼 이름이 화면 안에 보이면 선택한 뒤 화면을 되돌리고(패닝 없음), 화면 밖이면 그대로 옮긴다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const host = k.root.querySelector<HTMLElement>('[data-erd-slot="canvas"]') ?? k.root;
    Object.defineProperty(host, 'clientWidth', { value: 800, configurable: true });
    Object.defineProperty(host, 'clientHeight', { value: 600, configurable: true });
    k.nameRects.set('member.column_1', { x: 10, y: 20, width: 60, height: 12 });
    buttonOf(k, LABELS.addColumn).click();
    const viewports = k.calls.filter((c) => c.name === 'setViewport');
    expect(viewports.length, 'visible: view restored').toBe(1);
    // 화면 밖: 되돌리지 않는다
    k.nameRects.set('member.column_2', { x: 10, y: 900, width: 60, height: 12 });
    await selectNow(k, ['member']);
    buttonOf(k, LABELS.addColumn).click();
    expect(k.calls.filter((c) => c.name === 'setViewport').length, 'off-screen: kept').toBe(1);
    expect(k.calls.filter((c) => c.name === 'focusElement').length).toBe(2);
  });

  it('U-24 이름 사각형이 있으면 인라인 편집기를 새 컬럼 이름에 연다', async () => {
    const k = kit();
    k.nameRects.set('member.column_1', { x: 10, y: 20, width: 60, height: 12 });
    await selectNow(k, ['member']);
    buttonOf(k, LABELS.addColumn).click();
    const input = k.part('inlineEditor').querySelector('input');
    expect(input?.value).toBe('column_1');
    expect(document.activeElement).toBe(input);
  });

  // SPEC-EDIT-001 M1: 속성 패널 추가도 새 컬럼 흐름(design.md §5.3, REQ-EDIT-013)
  it('AC-EDIT-013 속성 패널 추가 (4)(5)', async () => {
    const k = kit();
    k.nameRects.set('member.column_1', { x: 10, y: 20, width: 60, height: 12 });
    await selectNow(k, ['member']);
    buttonOf(k, LABELS.addColumn).click();
    expect(executes(k).map((c) => c.type)).toEqual(['addColumn']);
    expect(k.editor.getFocus()).toEqual({
      kind: 'column',
      id: 'member.column_1',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    const input = k.part('inlineEditor').querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('column_1');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 8]);
    expect(k.openTransaction()).toBe(true);
    // Escape는 새 컬럼을 지우고 기록을 남기지 않는다
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(k.openTransaction()).toBe(false);
    expect(k.undoDepth()).toBe(0);

    // (5) 이름 칸을 그리지 않는 배율: 편집기 없음, 물리명 입력칸에 초점, 묶음 닫힘, 기록 한 단계
    const far = kit();
    await selectNow(far, ['member']);
    buttonOf(far, LABELS.addColumn).click();
    await far.frame();
    expect(far.part('inlineEditor').querySelector('input')).toBeNull();
    expect(document.activeElement).toBe(field(far, 'physicalName'));
    expect(far.openTransaction()).toBe(false);
    expect(far.undoDepth()).toBe(1);
  });

  it('U-25·U-26·U-27·U-28 컬럼 삭제, 관계 삭제, 접기, 주제 영역 소속 — 각각 명령 하나', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    buttonOf(k, LABELS.deleteColumn).click();
    await selectNow(k, ['r1']);
    buttonOf(k, LABELS.deleteRelationship).click();
    await selectNow(k, ['member']);
    toggle(field(k, 'collapsed'));
    const sa2 = k.part('inspector').querySelector<HTMLInputElement>('[data-area-id="sa2"]');
    if (!sa2) throw new Error('no sa2');
    toggle(sa2);
    const sa1 = k.part('inspector').querySelector<HTMLInputElement>('[data-area-id="sa1"]');
    if (!sa1) throw new Error('no sa1');
    toggle(sa1);
    expect(executes(k)).toEqual([
      { type: 'removeColumn', tableId: 'orders', columnId: 'orders.memo' },
      { type: 'removeRelationship', relationshipId: 'r1' },
      // "전체"에서만 접는다: member가 든 영역 sa1에는 펴진 지금 상태를 적는다
      {
        type: 'batch',
        commands: [
          { type: 'updateTable', tableId: 'member', set: { collapsed: true } },
          {
            type: 'updateSubjectArea',
            subjectAreaId: 'sa1',
            set: { collapsedTables: { member: false } },
          },
        ],
      },
      // SPEC-AREA-001 design.md §7.3·§12.1: 체크로 넣기는 §3.3 넣기 규칙을 타서 바탕 자리를 탭 자리로 복사한다(A4).
      // 빼기(sa1)는 그대로 tableIds만 준다
      {
        type: 'updateSubjectArea',
        subjectAreaId: 'sa2',
        set: { tableIds: ['member'], positions: { member: { x: 0, y: 0 } } },
      },
      { type: 'updateSubjectArea', subjectAreaId: 'sa1', set: { tableIds: [] } },
    ]);
  });

  it('모든 구조 편집은 실행 취소 한 번으로 돌아간다', async () => {
    const k = kit();
    const before = JSON.stringify(modelOf(k.editor));
    await selectNow(k, ['r1']);
    buttonOf(k, LABELS.deleteRelationship).click();
    expect(JSON.stringify(modelOf(k.editor))).not.toBe(before);
    k.editor.undo();
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
  });

  it('D2 읽기 전용: 입력칸은 바꿀 수 없고 구조 편집 버튼이 없다', async () => {
    const k = kit({ readOnly: true });
    await selectNow(k, ['member']);
    expect((field(k, 'logicalName') as HTMLInputElement).readOnly).toBe(true);
    expect((field(k, 'collapsed') as HTMLInputElement).disabled).toBe(true);
    expect(
      k.part('inspector').querySelector(`button[aria-label="${LABELS.addColumn}"]`),
    ).toBeNull();
    const input = field(k, 'logicalName') as HTMLInputElement;
    typeInto(input, 'x');
    key(input, 'Enter');
    expect(executes(k)).toHaveLength(0);
    expect(s0Schema().tables[0]?.logicalName).toBe(modelOf(k.editor).tables[0]?.logicalName);
  });
});
