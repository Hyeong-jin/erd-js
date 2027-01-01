// @vitest-environment happy-dom
// SPEC-UI-003 M3 속성 패널 카드 (AC-TED-015~017, design.md §7). happy-dom은 배치를 계산하지 않으므로 경계 상자·스크롤은
// e2e(e2e/ui-inspector-card.spec.ts)가 보고, 여기서는 구조·명령·초점 순서·선택 결과를 본다.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { COLOR_PRESETS } from '../../src/ui/color-picker.js';
import { LABELS as L } from '../../src/ui/labels.js';
import { UI_STYLE_TEXT, UI_TOKENS } from '../../src/ui/style.js';
import { groupSchema } from '../support/group-schema.js';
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
async function selectNow(k: Kit, ids: string[]): Promise<void> {
  k.select(ids);
  await k.frame();
}
const panel = (k: Kit): HTMLElement => k.part('inspector');
// [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013: 컬럼 추가는 편집 묶음 손잡이(tx.execute)로 명령을 낸다
const executes = (k: Kit) =>
  k.calls
    .filter((c) => c.name === 'execute' || c.name === 'tx.execute')
    .map((c) => c.args[0] as Record<string, unknown>);
const fieldOf = <T extends HTMLElement = HTMLInputElement>(k: Kit, name: string): T => {
  const found = panel(k).querySelector<T>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const buttonOf = (k: Kit, label: string): HTMLButtonElement => {
  const found = panel(k).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
const pathButton = (k: Kit): HTMLButtonElement => {
  const found = panel(k).querySelector<HTMLButtonElement>('button[data-action="back-to-table"]');
  if (!found) throw new Error('no path button');
  return found;
};
const headings = (k: Kit): string[] =>
  [...panel(k).querySelectorAll('[data-erd-section] > h3')].map((h) => h.textContent ?? '');
const kindText = (k: Kit) => {
  const kind = panel(k).querySelector('[data-erd-head] [data-erd-kind]');
  return {
    text: kind?.textContent ?? null,
    tag: kind?.querySelector('[data-erd-tag]')?.textContent ?? null,
    name: kind?.querySelector('[data-erd-name]')?.textContent ?? null,
  };
};
/** 보이는 이름: 버튼은 aria-label, 입력은 감싼 label의 첫 글자(없으면 aria-label) */
const accessibleName = (node: Element): string =>
  node.tagName === 'BUTTON'
    ? (node.getAttribute('aria-label') ?? '')
    : (node.closest('label')?.querySelector('span')?.textContent ??
      node.getAttribute('aria-label') ??
      '');
/** 패널 안 컨트롤 목록(문서 순서): "태그:data-field 또는 data-action:보이는 이름" */
/** 패널의 컨트롤. 펼친 고르기 단추(radio)는 값을 가진 선택 상자 하나로 센다 */
const controls = (k: Kit): string[] =>
  [
    ...panel(k).querySelectorAll(
      'input:not([data-erd-picker]), select, textarea, button:not([role="radio"])',
    ),
  ].map(
    (n) =>
      `${n.tagName.toLowerCase()}:${n.getAttribute('data-field') ?? n.getAttribute('data-action') ?? ''}:${accessibleName(n)}`,
  );

/** S0에 orders.note(VARCHAR(10), NULL 허용)를 맨 끝에 더한 상태(AC-TED-017 Given) */
const withNote = (): Schema => {
  const s = s0Schema();
  const orders = s.tables[1] as Schema['tables'][number];
  orders.columns.push({
    id: 'orders.note',
    physicalName: 'note',
    dataType: 'VARCHAR',
    length: 10,
    nullable: true,
    primaryKey: false,
  });
  return s;
};
const withGroup = (): Schema => ({ ...s0Schema(), groups: [{ id: 'g1', name: '묶음' }] });
const withMemoType = (dataType: string): Schema => {
  const s = s0Schema();
  const memo = s.tables[1]?.columns[1] as Schema['tables'][number]['columns'][number];
  memo.dataType = dataType;
  delete memo.length;
  return s;
};

describe('AC-TED-015 카드, 머리, 섹션 (REQ-TED-015)', () => {
  it('(1) 컬럼 하나를 고르면 카드 하나, 머리에 종류 표 "컬럼"과 이름 memo, 섹션 제목 순서 이름·타입·제약·기본값·설명·꾸밈', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const slot = k.root.querySelector('[data-erd-slot="inspector"]') as HTMLElement;
    expect(slot.querySelectorAll('[data-erd-card]')).toHaveLength(1);
    expect(slot.querySelector('[data-erd-card]')).toBe(panel(k));
    expect(kindText(k)).toEqual({ text: `${L.column} memo`, tag: L.column, name: 'memo' });
    expect(panel(k).querySelector('[data-erd-kind]')?.getAttribute('data-erd-kind')).toBe('column');
    expect(headings(k)).toEqual([
      L.sectionName,
      L.sectionType,
      L.sectionConstraints,
      L.defaultValue,
      L.comment,
      L.columnStyle,
    ]);
    // 머리는 스크롤 본문 밖이다(머리 고정)
    const head = panel(k).querySelector('[data-erd-head]');
    const body = panel(k).querySelector('[data-erd-body]');
    expect(head?.parentElement).toBe(panel(k));
    expect(body?.contains(head ?? null)).toBe(false);
    // 컬럼 머리: 테이블 경로 단추(글자 = 테이블 이름, 접근 이름은 그 글자를 담은 "테이블로: 주문")와 이전·다음 컬럼 단추
    expect(pathButton(k).textContent).toBe('주문');
    expect(pathButton(k).getAttribute('aria-label')).toBe(`${L.backToTable}: 주문`);
    expect(head?.contains(buttonOf(k, L.prevColumn))).toBe(true);
    expect(head?.contains(buttonOf(k, L.nextColumn))).toBe(true);
  });

  it('(3) 테이블·관계·그룹을 고르면 종류 표가 "테이블"·"관계"·"그룹"이고 이름은 논리명 우선(관계는 부모 → 자식)', async () => {
    const k = kit({ schema: withGroup() });
    await selectNow(k, ['orders']);
    expect(kindText(k)).toEqual({ text: `${L.table} 주문`, tag: L.table, name: '주문' });
    await selectNow(k, ['r1']);
    expect(kindText(k)).toEqual({
      text: `${L.relationship} 회원 → 주문`,
      tag: L.relationship,
      name: '회원 → 주문',
    });
    await selectNow(k, ['g1']);
    expect(kindText(k)).toEqual({ text: `${L.group} 묶음`, tag: L.group, name: '묶음' });
    // 그룹 섹션: 제목, 색, 소속 테이블
    expect(headings(k)).toEqual([L.groupTitle, L.color, L.sectionMembers]);
  });

  it('(4) 관계 패널 컨트롤 이름과 차례', async () => {
    const k = kit();
    await selectNow(k, ['r1']);
    expect(controls(k)).toEqual([
      `button::${L.clearSelection}`,
      `input:name:${L.name}`,
      'select:parentCardinality:부모',
      'select:childCardinality:자식',
      `input:identifying:${L.identifying}`,
      `select:onDelete:${L.onDelete}`,
      `select:onUpdate:${L.onUpdate}`,
      `input:constraintName:${L.constraintName}`,
      `button:go-parent:${L.goToParent}`,
      `button:go-child:${L.goToChild}`,
      'select:pair-0:member_id',
      'input:phraseParent:부모 → 자식',
      'input:phraseChild:자식 → 부모',
      `select:routeSide:${L.routeSide}`,
      `button:reset-route:${L.resetRoute}`,
      `button::${L.reverseRelationship}`,
      `button::${L.deleteRelationship}`,
    ]);
  });

  it('선택이 없으면 머리를 숨기고 안내를 본문에 보이며, 여럿이면 머리에 고른 수를 보인다', async () => {
    const k = kit();
    await k.frame();
    const head = panel(k).querySelector<HTMLElement>('[data-erd-head]');
    expect(head?.hidden).toBe(true);
    expect(panel(k).querySelector('[data-erd-body]')?.textContent).toContain(L.emptyTitle);
    await selectNow(k, ['member', 'orders']);
    expect(head?.hidden).toBe(false);
    expect(head?.textContent).toContain('2');
  });
});

describe('AC-TED-016 컬럼 패널 (REQ-TED-016)', () => {
  it('(1) 이름 섹션의 두 칸은 한 줄 묶음 안에 나란히 있다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const pair = fieldOf(k, 'logicalName').closest('[data-erd-pair]');
    expect(pair).not.toBeNull();
    expect(pair?.contains(fieldOf(k, 'physicalName'))).toBe(true);
  });

  it('(2) 논리 타입에 따라 쓰지 않는 인자 칸에 data-erd-unused(흐린 칸도 입력 가능)', async () => {
    const unused = async (dataType: string): Promise<string[]> => {
      const k = kit({ schema: withMemoType(dataType) });
      await selectNow(k, ['orders.memo']);
      const out = (['length', 'precision', 'scale'] as const).filter((name) =>
        fieldOf(k, name).hasAttribute('data-erd-unused'),
      );
      for (const name of out) expect(fieldOf(k, name).readOnly).toBe(false);
      k.destroy();
      return out;
    };
    expect(await unused('VARCHAR')).toEqual(['precision', 'scale']);
    expect(await unused('DECIMAL')).toEqual(['length']);
    expect(await unused('DATE')).toEqual(['length', 'precision', 'scale']);
    expect(await unused('MONEY')).toEqual([]);
  });

  it('(3) NOT NULL 단추: aria-pressed false → true, nullable: false인 updateColumn 하나', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const nn = fieldOf<HTMLButtonElement>(k, 'nullable');
    expect(nn.tagName).toBe('BUTTON');
    expect(nn.getAttribute('aria-label')).toBe(L.notNull);
    expect(nn.getAttribute('aria-pressed')).toBe('false');
    nn.click();
    await k.frame();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { nullable: false },
      },
    ]);
    expect(fieldOf(k, 'nullable').getAttribute('aria-pressed')).toBe('true');
  });

  it('(4) 기본 키 단추: 켜면 { primaryKey: true, nullable: false } 하나, 실행 취소 한 번에 둘 다 되돌아감, 끄면 { primaryKey: false } 하나', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const pressed = () => [
      fieldOf(k, 'primaryKey').getAttribute('aria-pressed'),
      fieldOf(k, 'nullable').getAttribute('aria-pressed'),
    ];
    fieldOf<HTMLButtonElement>(k, 'primaryKey').click();
    await k.frame();
    const set = (patch: object) => ({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.memo',
      set: patch,
    });
    expect(executes(k)).toEqual([set({ primaryKey: true, nullable: false })]);
    expect(pressed()).toEqual(['true', 'true']);
    k.editor.undo();
    await k.frame();
    expect(pressed()).toEqual(['false', 'false']);
    fieldOf<HTMLButtonElement>(k, 'primaryKey').click();
    await k.frame();
    fieldOf<HTMLButtonElement>(k, 'primaryKey').click();
    await k.frame();
    expect(executes(k).slice(1)).toEqual([
      set({ primaryKey: true, nullable: false }),
      set({ primaryKey: false }),
    ]);
    expect(pressed()).toEqual(['false', 'true']);
    // 고유·자동 증가 단추도 같은 data-field로 누름 단추다
    for (const name of ['unique', 'autoIncrement']) {
      expect(fieldOf(k, name).tagName).toBe('BUTTON');
      expect(fieldOf(k, name).getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('(5) 테이블 경로 단추: 선택 orders, 이름이 화면 안이면 화면 그대로', async () => {
    const k = kit();
    k.nameRects.set('orders', { x: 400, y: 100, width: 80, height: 20 });
    await selectNow(k, ['orders.memo']);
    const before = k.editor.getViewport();
    pathButton(k).click();
    await k.frame();
    expect(k.editor.getSelection()).toEqual(['orders']);
    expect(k.editor.getViewport()).toEqual(before);
    expect(k.calls.some((c) => c.name === 'focusElement' && c.args[0] === 'orders')).toBe(true);
  });

  it('(6) 다음 컬럼: memo 다음은 member_id(표시 순서), member_id에서 다음은 비활성, order_id에서 이전은 비활성', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    buttonOf(k, L.nextColumn).click();
    await k.frame();
    expect(k.editor.getSelection()).toEqual(['orders.member_id']);
    expect(buttonOf(k, L.nextColumn).disabled).toBe(true);
    expect(buttonOf(k, L.prevColumn).disabled).toBe(false);
    await selectNow(k, ['orders.order_id']);
    expect(buttonOf(k, L.prevColumn).disabled).toBe(true);
  });

  it('(7) 저장 타입 칸 VARCHAR(120) Enter는 dataType만 바꾸는 명령 하나, oracle이면 DDL 타입 줄 VARCHAR2(100), "NULL 허용" 문구 없음', async () => {
    const k = kit({ schema: { ...s0Schema(), target: 'oracle' } });
    await selectNow(k, ['orders.memo']);
    const text = fieldOf(k, 'dataType');
    expect(accessibleName(text)).toBe(L.typeText);
    typeInto(text, 'VARCHAR(120)');
    key(text, 'Enter');
    await k.frame();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { dataType: 'VARCHAR(120)' },
      },
    ]);
    expect(panel(k).querySelector('[data-erd-ddl-type]')?.textContent).toBe(
      `${L.ddlType}: VARCHAR2(100)`,
    );
    expect(panel(k).textContent).not.toContain(L.nullable);
  });

  it('대상 DB가 없으면 DDL 타입 줄은 논리 해석 글자다', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    expect(panel(k).querySelector('[data-erd-ddl-type]')?.textContent).toBe(
      `${L.ddlType}: VARCHAR(100)`,
    );
  });

  it('Tab 순서는 보이는 순서: 논리명 → 물리명 → 논리 타입 → 길이 → 정밀도 → 소수 자릿수 → 저장 타입', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const order = [
      ...(panel(k).querySelector('[data-erd-body]') as HTMLElement).querySelectorAll(
        'input, select, textarea, button',
      ),
    ]
      .map((n) => n.getAttribute('data-field'))
      .filter((n) => n !== null);
    expect(order.slice(0, 7)).toEqual([
      'logicalName',
      'physicalName',
      'logicalType',
      'length',
      'precision',
      'scale',
      'dataType',
    ]);
    // 설명은 여러 줄 입력칸이고 Enter로 확정한다(줄바꿈 아님)
    const comment = fieldOf<HTMLTextAreaElement>(k, 'comment');
    expect(comment.tagName).toBe('TEXTAREA');
    typeInto(comment, '긴 메모');
    const enter = key(comment, 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { comment: '긴 메모' },
      },
    ]);
  });

  it('읽기 전용에서 제약 단추는 비활성이다', async () => {
    const k = kit({ readOnly: true });
    await selectNow(k, ['orders.memo']);
    for (const name of ['primaryKey', 'nullable', 'unique', 'autoIncrement'])
      expect(fieldOf<HTMLButtonElement>(k, name).disabled).toBe(true);
  });

  it('설명 칸에 글자를 둔 채 선택이 테이블로 바뀌면, 늦게 온 초점 이탈 확정은 그 칸의 컬럼에 간다(다른 종류 요소로 읽지 않음)', async () => {
    const k = kit();
    await selectNow(k, ['orders.memo']);
    const comment = fieldOf<HTMLTextAreaElement>(k, 'comment');
    comment.focus();
    typeInto(comment, '바뀐 메모');
    await selectNow(k, ['orders']);
    // 브라우저는 다시 그리기로 지운 입력칸의 blur를 낸다. 그 확정은 패널이 지금 보이는 테이블이 아니라 그 칸을 만든 컬럼에 한다
    expect(() => comment.dispatchEvent(new FocusEvent('blur'))).not.toThrow();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { comment: '바뀐 메모' },
      },
    ]);
  });
});

describe('AC-TED-017 테이블 패널 (REQ-TED-017)', () => {
  const options = (k: Kit) => [
    ...panel(k).querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]'),
  ];
  const optionOf = (k: Kit, id: string): HTMLElement => {
    const found = options(k).find((o) => o.dataset.erdColumn === id);
    if (!found) throw new Error(`no option ${id}`);
    return found;
  };
  const drag = (from: HTMLElement, to: HTMLElement): void => {
    from.dispatchEvent(new Event('dragstart', { bubbles: true }));
    to.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    to.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    from.dispatchEvent(new Event('dragend', { bubbles: true }));
  };

  it('(1) 항목 4개(표시 순서), 각 항목에 키 표시·이름·타입·NN, 섹션 이름·모양·설명·주제 영역·컬럼 4', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    expect(options(k).map((o) => o.dataset.erdColumn)).toEqual([
      'orders.order_id',
      'orders.memo',
      'orders.member_id',
      'orders.note',
    ]);
    const row = (o: HTMLElement) =>
      ['key', 'name', 'type', 'nn'].map(
        (part) => o.querySelector(`[data-erd-${part}]`)?.textContent ?? null,
      );
    expect(options(k).map(row)).toEqual([
      ['PK', 'order_id', 'INT', 'NN'],
      ['', 'memo', 'VARCHAR(100)', ''],
      ['FK', 'member_id', 'INT', 'NN'],
      ['', 'note', 'VARCHAR(10)', ''],
    ]);
    expect(headings(k)).toEqual([
      L.sectionName,
      L.sectionAppearance,
      L.comment,
      L.subjectAreas,
      `${L.sectionColumns} 4`,
    ]);
    const list = panel(k).querySelector('[role="listbox"]');
    expect(list?.getAttribute('aria-description')).toBe(L.reorderColumn);
    expect(list?.getAttribute('aria-labelledby')).toBeTruthy();
  });

  it('(2) memo 항목 누름: 선택 orders.memo, 이름이 화면 안이면 화면 그대로', async () => {
    const k = kit({ schema: withNote() });
    k.nameRects.set('orders.memo', { x: 400, y: 150, width: 60, height: 18 });
    await selectNow(k, ['orders']);
    const before = k.editor.getViewport();
    optionOf(k, 'orders.memo').click();
    await k.frame();
    expect(k.editor.getSelection()).toEqual(['orders.memo']);
    expect(k.editor.getViewport()).toEqual(before);
  });

  it('(3) note 항목에서 Alt+ArrowUp: moveColumn 하나, 표시 순서 order_id, memo, note, member_id', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    const note = optionOf(k, 'orders.note');
    note.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    note.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await k.frame();
    expect(executes(k)).toEqual([
      { type: 'moveColumn', tableId: 'orders', columnId: 'orders.note', index: 2 },
    ]);
    expect(options(k).map((o) => o.dataset.erdColumn)).toEqual([
      'orders.order_id',
      'orders.memo',
      'orders.note',
      'orders.member_id',
    ]);
    // 초점은 옮긴 항목에 남는다(이어서 Alt+방향키를 누를 수 있게)
    expect(document.activeElement).toBe(optionOf(k, 'orders.note'));
  });

  it('키 영역 끝에서 Alt+ArrowUp은 명령이 없고, 방향키만 누르면 항목 사이 초점이 옮겨 간다', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    const memo = optionOf(k, 'orders.memo');
    memo.focus();
    key(memo, 'ArrowUp');
    expect(document.activeElement).toBe(optionOf(k, 'orders.order_id'));
    memo.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }),
    );
    expect(executes(k)).toEqual([]);
    // 탭 자리는 하나(roving)
    expect(options(k).filter((o) => o.tabIndex === 0)).toHaveLength(1);
  });

  it('(4) note를 끌어 키 영역 order_id 위에 놓으면 명령 없음, (5) memo 위에 놓으면 moveColumn 하나', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    drag(optionOf(k, 'orders.note'), optionOf(k, 'orders.order_id'));
    await k.frame();
    expect(executes(k)).toEqual([]);
    drag(optionOf(k, 'orders.note'), optionOf(k, 'orders.memo'));
    await k.frame();
    expect(executes(k)).toEqual([
      { type: 'moveColumn', tableId: 'orders', columnId: 'orders.note', index: 1 },
    ]);
    expect(
      modelOf(k.editor)
        .tables[1]?.columns.map((c) => c.physicalName)
        .join(','),
    ).toBe('order_id,note,memo,member_id');
  });

  it('(6) "추가" 단추: addColumn 하나(공유 함수)', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    const add = buttonOf(k, L.addColumn);
    // 컬럼 섹션 제목 줄 안에 있다
    expect(add.closest('[data-erd-section]')?.querySelector('h3')?.textContent).toBe(
      `${L.sectionColumns} 4`,
    );
    add.click();
    await k.frame();
    expect(executes(k).map((c) => c.type)).toEqual(['addColumn']);
  });

  it('컬럼 꾸밈 섹션: 고른 컬럼 하나는 updateColumn, 여럿은 batch 하나로 바꾸고 눌림을 맞춘다', async () => {
    const k = kit({ schema: withNote() });
    const style = () => panel(k).querySelector('[data-erd-section="style"]') as HTMLElement;
    const press = (selector: string) => style().querySelector<HTMLButtonElement>(selector)?.click();
    await selectNow(k, ['orders.memo']);
    press('[data-erd-style-flag="bold"]');
    press(`[aria-label="${L.fillColor}"] [data-erd-swatch="yellow"]`);
    await k.frame();
    expect(
      style().querySelector('[data-erd-style-flag="bold"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    await selectNow(k, ['orders.memo', 'orders.note']);
    expect(
      style().querySelector('[data-erd-style-flag="bold"]')?.getAttribute('aria-pressed'),
    ).toBe('mixed');
    press('[data-erd-style-flag="italic"]');
    expect(executes(k).map((c) => c.type)).toEqual(['updateColumn', 'updateColumn', 'batch']);
    const memo = modelOf(k.editor).tables[1]?.columns.find((c) => c.id === 'orders.memo');
    expect(memo?.style).toEqual({ bold: true, italic: true, fill: 'yellow' });
  });

  it('컬럼 목록을 제목으로 접고 편다. 다른 테이블을 골라도 접힌 채다', async () => {
    const k = kit({ schema: withNote() });
    await selectNow(k, ['orders']);
    const fold = () => panel(k).querySelector('h3 button[aria-expanded]') as HTMLButtonElement;
    const hidden = () => panel(k).querySelector<HTMLElement>('[data-erd-columns]')?.hidden;
    expect([fold().getAttribute('aria-expanded'), hidden()]).toEqual(['true', false]);
    fold().click();
    expect([fold().getAttribute('aria-expanded'), hidden()]).toEqual(['false', true]);
    await selectNow(k, ['member']);
    expect([fold().getAttribute('aria-expanded'), hidden()]).toEqual(['false', true]);
    fold().click();
    expect(hidden()).toBe(false);
    expect(executes(k)).toEqual([]);
  });

  it('(7) 모양 섹션: 견본 단추 12개(없음 + 색 열 개 + 직접 고르기), 접기 updateTable 하나, 그룹 선택이 그룹 이름을 보임', async () => {
    const k = kit({ schema: { ...withNote(), groups: [{ id: 'g1', name: '묶음' }] } });
    await selectNow(k, ['orders']);
    const appearance = [...panel(k).querySelectorAll('[data-erd-section]')].find(
      (s) => s.querySelector('h3')?.textContent === L.sectionAppearance,
    ) as HTMLElement;
    const swatches = [...appearance.querySelectorAll('button[data-erd-swatch]')];
    expect(swatches.map((b) => b.getAttribute('data-erd-swatch'))).toEqual([
      'none',
      ...COLOR_PRESETS,
      'custom',
    ]);
    const collapsed = appearance.querySelector<HTMLInputElement>('[data-field="collapsed"]');
    expect(collapsed).not.toBeNull();
    if (collapsed) {
      collapsed.checked = true;
      collapsed.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(executes(k)).toEqual([
      { type: 'updateTable', tableId: 'orders', set: { collapsed: true } },
    ]);
    const group = appearance.querySelector<HTMLSelectElement>('[data-field="groupId"]');
    expect([...(group?.options ?? [])].map((o) => o.textContent)).toEqual([L.groupNone, '묶음']);
  });
});

describe('design.md §12.2 카드·섹션·단추 스타일 (REQ-TED-015·016, AC-TED-021)', () => {
  /** panel-style.ts의 규칙: 패널 셋의 공통 선택자 뒤에 selector가 온다 */
  const panelRule = (selector: string): string =>
    UI_STYLE_TEXT.split('\n').find((line) =>
      line.startsWith(
        `:is([data-erd-part="inspector"],[data-erd-part="tableList"],[data-erd-face])${selector}{`,
      ),
    ) ?? '';
  const rule = (selector: string): string =>
    UI_STYLE_TEXT.split('\n').find((line) => line.startsWith(`${selector}{`)) ?? '';

  it('카드: 폭 변수 300px, 높이 자리 안, 둥근 8px, 본문만 세로 스크롤, 머리 고정', () => {
    const card = rule('[data-erd-part="inspector"]');
    for (const part of [
      'width:var(--erd-ui-inspector-width,300px)',
      'max-height:100%',
      'overflow:hidden',
      'border-radius:8px',
    ])
      expect(card).toContain(part);
    const body = panelRule('>[data-erd-body]');
    expect(body).toContain('overflow-y:auto');
    expect(body).toContain('min-height:0');
    expect(panelRule(' [data-erd-head]')).toContain('flex:none');
  });

  it('종류 표, 섹션 제목(11px·700·보조 글자), 단추(높이 30·둥근 6), 흐린 칸', () => {
    expect(panelRule(' [data-erd-tag]')).toContain('border:1px solid var(--erd-border)');
    expect(panelRule(' [data-erd-tag]')).toContain('color:var(--erd-soft)');
    const title = panelRule(' h3');
    for (const part of ['font-size:11px', 'font-weight:700', 'color:var(--erd-soft)'])
      expect(title).toContain(part);
    const toggle = panelRule(' button');
    expect(toggle).toContain('min-height:30px');
    expect(toggle).toContain('border-radius:6px');
    expect(UI_STYLE_TEXT).toContain('[data-erd-unused]');
    // 새 색을 만들지 않는다: 카드 규칙은 기존 토큰 변수만 쓴다(design.md §12.2 "기존 토큰을 먼저 쓴다")
    for (const line of UI_STYLE_TEXT.split('\n')) {
      if (
        /data-erd-(head|section|tag|constraints|column-list|unused|pair|type-row|nav|step)/.test(
          line,
        )
      )
        expect(line, line).not.toMatch(/#[0-9a-f]{3}/i);
    }
  });

  it('대비(밝음, 어두움): design.md §12.2 표의 M3 쌍(종류 표·눌린 제약 단추, 섹션 제목·흐린 칸, 눌린 단추 테두리)', () => {
    const channel = (c: number): number =>
      c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    type Rgb = [number, number, number];
    const hex = (value: string): Rgb => {
      const n = Number.parseInt(value.slice(1), 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    };
    const lum = ([r, g, b]: Rgb): number =>
      0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const ratio = (a: Rgb, b: Rgb): number => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
      return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    };
    const aux = (text: Rgb, bg: Rgb): Rgb => [
      bg[0] * 0.2 + text[0] * 0.8,
      bg[1] * 0.2 + text[1] * 0.8,
      bg[2] * 0.2 + text[2] * 0.8,
    ];
    const ui = (m: 'light' | 'dark', k: string): Rgb =>
      hex((UI_TOKENS[m] as Record<string, string>)[k] as string);
    const pairs: [string, (m: 'light' | 'dark') => [Rgb, Rgb], number, [number, number]][] = [
      ['text / active', (m) => [ui(m, 'text'), ui(m, 'active')], 4.5, [7.82, 9.63]],
      ['aux / bg', (m) => [aux(ui(m, 'text'), ui(m, 'bg')), ui(m, 'bg')], 4.5, [5.3, 8.11]],
      ['focus / active', (m) => [ui(m, 'focus'), ui(m, 'active')], 3, [5.1, 5.98]],
      ['focus / bg', (m) => [ui(m, 'focus'), ui(m, 'bg')], 3, [6.09, 7.42]],
    ];
    for (const [name, colors, min, measured] of pairs) {
      const got = (['light', 'dark'] as const).map((m) => ratio(...colors(m)));
      expect(got, name).toEqual(measured);
      for (const value of got) expect(value, name).toBeGreaterThanOrEqual(min);
    }
  });
});

// SPEC-EDIT-001 M3(REQ-EDIT-004, AC-EDIT-004 (4)(6)): 그룹 카드 "접기" 체크 상자. checked는 모델을 따르고 누를 때마다 updateGroup 하나
describe('AC-EDIT-004 그룹 카드 접기', () => {
  const box = (k: Kit) => fieldOf(k, 'collapsed');
  const press = (input: HTMLInputElement) => {
    input.checked = !input.checked;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('(4) 체크하면 collapsed: true, 다시 누르면 collapsed 키를 지우는 명령 하나씩', async () => {
    const k = kit({ schema: groupSchema() });
    await selectNow(k, ['g1']);
    expect(box(k).type).toBe('checkbox');
    expect(box(k).checked).toBe(false);
    // 섹션 제목은 그대로 — 체크 상자는 제목 섹션 안
    expect(headings(k)).toEqual([L.groupTitle, L.color, L.sectionMembers]);
    press(box(k));
    await k.frame();
    expect(box(k).checked).toBe(true);
    expect(modelOf(k.editor).groups.find((g) => g.id === 'g1')?.collapsed).toBe(true);
    press(box(k));
    await k.frame();
    expect(box(k).checked).toBe(false);
    expect(executes(k)).toEqual([
      { type: 'updateGroup', groupId: 'g1', set: { collapsed: true } },
      { type: 'updateGroup', groupId: 'g1', set: { collapsed: undefined } },
    ]);
    expect('collapsed' in (modelOf(k.editor).groups.find((g) => g.id === 'g1') ?? {})).toBe(false);
  });

  it('(6) 읽기 전용이면 체크 상자가 disabled', async () => {
    const k = kit({ schema: groupSchema(), readOnly: true });
    await selectNow(k, ['g1']);
    expect(box(k).disabled).toBe(true);
  });
});
