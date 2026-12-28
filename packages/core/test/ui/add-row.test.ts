// @vitest-environment happy-dom
// SPEC-UI-003 M2 "컬럼 추가" 줄과 새 컬럼 (REQ-TED-013, design.md §6.5, AC-TED-013).
// 엔진 초점·editrequest·getElementRect·getCellRect는 시험 도구(kit)가 흉내 낸다. 픽셀(테이블 높이 불변)은 e2e가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import type { FocusValue } from '../../src/editor/types.js';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, s0Schema, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
/** T1 상자(머리 포함)와 마지막 컬럼 이름 칸이 그려진 S0 */
const kit = (options: { schema?: Schema; readOnly?: boolean } = {}): Kit => {
  const k = mountKit(options);
  kits.push(k);
  k.nameRects.set('member', { x: 10, y: 8, width: 60, height: 13 });
  k.nameRects.set('member.email', { x: 30, y: 60, width: 40, height: 12 });
  k.elementRects.set('member', { x: 0, y: 0, width: 200, height: 78 });
  k.elementRects.set('orders', { x: 400, y: 0, width: 220, height: 102 });
  return k;
};
const row = (k: Kit): HTMLButtonElement => {
  const found = k.root.querySelector<HTMLButtonElement>('button[data-erd-add-row]');
  if (!found) throw new Error('no add row');
  return found;
};
// SPEC-EDIT-001 M1: 새 컬럼 흐름은 편집 묶음 손잡이(tx.execute)로 명령을 낸다. 둘을 함께 본다
const executes = (k: Kit) =>
  k.calls
    .filter((c) => c.name === 'execute' || c.name === 'tx.execute')
    .map((c) => c.args[0] as Record<string, unknown>);
/** 편집 묶음 손잡이 호출 차례(begin·execute 종류·commit·cancel) */
const txLog = (k: Kit): string[] =>
  k.calls
    .filter((c) => c.name === 'beginTransaction' || c.name.startsWith('tx.'))
    .map((c) =>
      c.name === 'tx.execute'
        ? String((c.args[0] as { type: string }).type)
        : c.name === 'beginTransaction'
          ? 'begin'
          : c.name.replace('tx.', ''),
    );
const editorInput = (k: Kit): HTMLInputElement | null =>
  k.root.querySelector('[data-erd-part="inlineEditor"] input');
const focus = (k: Kit, value: FocusValue): void => k.editor.setFocus(value);
const settle = async (k: Kit): Promise<void> => {
  await k.frame();
  await k.frame();
};

describe('AC-TED-013 "컬럼 추가" 줄 (REQ-TED-013)', () => {
  it('(1) 선택 없음: 줄 hidden', async () => {
    const k = kit();
    await settle(k);
    expect(row(k).hidden).toBe(true);
  });

  it('(2)(3) T1 머리 누름(테이블만 선택)은 hidden. 칸 초점 (T1.email, name)에서 보임, 접근 이름 "컬럼 추가", 왼쪽·폭은 테이블과 같고 위 끝 = 테이블 아래 끝', async () => {
    const k = kit();
    k.select(['member']);
    await settle(k);
    expect(row(k).hidden).toBe(true);
    focus(k, {
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    await settle(k);
    const r = row(k);
    expect(r.hidden).toBe(false);
    expect(r.getAttribute('aria-label')).toBe(LABELS.addColumn);
    expect(r.style.left).toBe('0px');
    expect(r.style.top).toBe('78px');
    expect(r.style.width).toBe('200px');
    expect(r.style.height).toBe('24px');
  });

  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013·014: 빈 편집기 → column_N을 고른 편집기, Enter는 묶음 확정 뒤 다음 새 컬럼
  it('(4)(5) 줄 누름: addColumn 하나(column_1, VARCHAR 255, NULL 허용, 맨 끝), 칸 초점 (새 ID, name), column_1을 고른 편집기, "nickname" Enter는 논리명 명령 하나와 다음 새 컬럼', async () => {
    const k = kit();
    focus(k, {
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    await settle(k);
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    row(k).click();
    expect(executes(k)).toEqual([
      {
        type: 'addColumn',
        tableId: 'member',
        column: {
          id: 'member.column_1',
          physicalName: 'column_1',
          dataType: 'VARCHAR',
          length: 255,
          nullable: true,
          primaryKey: false,
        },
      },
    ]);
    expect(k.editor.getFocus()).toEqual({
      kind: 'column',
      id: 'member.column_1',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    const input = editorInput(k) as HTMLInputElement;
    expect(input.value).toBe('column_1');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'column_1'.length]);
    expect(k.openTransaction()).toBe(true);
    // 이름이 화면 안이었으므로 화면은 그대로(setViewport로 되돌림 한 번)
    expect(k.calls.filter((c) => c.name === 'setViewport')).toHaveLength(1);
    k.nameRects.set('member.column_2', { x: 30, y: 96, width: 60, height: 12 });
    typeInto(input, 'nickname');
    key(input, 'Enter');
    expect(executes(k).slice(1, 3)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'member',
        columnId: 'member.column_1',
        set: { logicalName: 'nickname' },
      },
      expect.objectContaining({ type: 'addColumn', index: 3 }),
    ]);
    expect(txLog(k)).toEqual([
      'begin',
      'addColumn',
      'updateColumn',
      'commit',
      'begin',
      'addColumn',
    ]);
  });

  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-015: Escape는 removeColumn 대신 묶음 cancel(기록 없음)
  it('(6) 줄을 누르고 바로 Escape: 묶음 cancel, 직렬화가 그 전과 같고 기록 없음', async () => {
    const k = kit();
    focus(k, {
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    await settle(k);
    const before = JSON.stringify(modelOf(k.editor));
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    row(k).click();
    key(editorInput(k) as HTMLInputElement, 'Escape');
    expect(txLog(k)).toEqual(['begin', 'addColumn', 'cancel']);
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
    expect(editorInput(k)).toBeNull();
    expect(k.undoDepth()).toBe(0);
  });

  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013: 엔진 요청도 column_N을 고른 편집기
  it('(7) 추가 자리면 줄에 data-erd-active, 엔진 요청(Enter)은 (4)와 같은 흐름', async () => {
    const k = kit();
    focus(k, { kind: 'addRow', id: 'member', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(row(k).hidden).toBe(false);
    expect(row(k).hasAttribute('data-erd-active')).toBe(true);
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    k.emit('editrequest', { type: 'addColumn', tableId: 'member', index: 2 });
    expect(executes(k)[0]).toMatchObject({ type: 'addColumn', tableId: 'member', index: 2 });
    expect(editorInput(k)?.value).toBe('column_1');
  });

  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-015: 빈 Enter는 removeColumn 대신 묶음 cancel
  it('(8) Mod+Enter 요청(email 바로 아래, index 2) 뒤 글을 지우고 Enter: 새 컬럼이 지워져 직렬화가 원래와 같다', async () => {
    const k = kit();
    const before = JSON.stringify(modelOf(k.editor));
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    k.emit('editrequest', { type: 'addColumn', tableId: 'member', index: 2 });
    expect(modelOf(k.editor).tables[0]?.columns.map((c) => c.id)).toEqual([
      'member.member_id',
      'member.email',
      'member.column_1',
    ]);
    const input = editorInput(k) as HTMLInputElement;
    typeInto(input, '');
    key(input, 'Enter');
    expect(txLog(k)).toEqual(['begin', 'addColumn', 'cancel']);
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
  });

  it('(9) T1을 접으면 줄 hidden', async () => {
    const schema = s0Schema();
    (schema.tables[0] as { collapsed?: boolean }).collapsed = true;
    const k = kit({ schema });
    focus(k, { kind: 'column', id: 'member.email', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(row(k).hidden).toBe(true);
  });

  it('(10) 마지막 컬럼 이름 칸이 그려지지 않는 배율(0.3)에서는 줄 hidden', async () => {
    const k = kit();
    k.nameRects.delete('member.email');
    focus(k, { kind: 'column', id: 'member.member_id', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(row(k).hidden).toBe(true);
  });

  it('(11) 읽기 전용이면 줄이 보이지 않는다', async () => {
    const k = kit({ readOnly: true });
    focus(k, { kind: 'column', id: 'member.email', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(k.root.querySelector('button[data-erd-add-row]:not([hidden])')).toBeNull();
  });

  it('(12) 테이블 둘을 고르면 줄 hidden', async () => {
    const k = kit();
    k.select(['member', 'orders']);
    await settle(k);
    expect(row(k).hidden).toBe(true);
  });

  it('(13) 한 테이블의 컬럼들을 고르기만 하면(엔진 초점 없음) 숨고, 엔진 초점이 다른 테이블 안이면 그 테이블이 앞선다', async () => {
    const k = kit();
    k.nameRects.set('orders', { x: 410, y: 8, width: 60, height: 13 });
    k.nameRects.set('orders.member_id', { x: 430, y: 84, width: 60, height: 12 });
    k.select(['member.member_id', 'member.email']);
    await settle(k);
    expect(row(k).hidden).toBe(true);
    focus(k, { kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    await settle(k);
    expect(row(k).style.left).toBe('400px');
    expect(row(k).style.top).toBe('102px');
  });

  it('(13) 줄 수준에서 보이고 테이블 수준에서 hidden, 다시 줄 수준이면 보임. 관계 r1 초점(자식 T2)과 선택만 있는 컬럼에서는 어느 테이블 아래에도 없다', async () => {
    const k = kit();
    k.nameRects.set('orders', { x: 410, y: 8, width: 60, height: 13 });
    k.nameRects.set('orders.member_id', { x: 430, y: 84, width: 60, height: 12 });
    focus(k, { kind: 'column', id: 'member.email', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(row(k).hidden).toBe(false);
    focus(k, { kind: 'table', id: 'member', level: 'table', tableId: null });
    await settle(k);
    expect(row(k).hidden).toBe(true);
    focus(k, { kind: 'column', id: 'member.member_id', level: 'inner', tableId: 'member' });
    await settle(k);
    expect(row(k).hidden).toBe(false);
    focus(k, { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' });
    await settle(k);
    expect(row(k).hidden).toBe(true);
    const other = kit();
    other.nameRects.set('orders', { x: 410, y: 8, width: 60, height: 13 });
    other.nameRects.set('orders.member_id', { x: 430, y: 84, width: 60, height: 12 });
    other.select(['orders.memo']);
    await settle(other);
    expect(row(other).hidden).toBe(true);
  });

  it('(14) 엔진 초점 없이 칸 편집 세션이 열린 동안은 그 컬럼의 테이블 아래에 보이고, 닫으면 숨는다', async () => {
    const k = kit();
    await settle(k);
    expect(row(k).hidden).toBe(true);
    k.emit('editrequest', {
      type: 'cell',
      tableId: 'member',
      columnId: 'member.email',
      field: 'name',
      seed: null,
      source: 'keyboard',
    });
    await settle(k);
    expect(editorInput(k)).not.toBeNull();
    expect(row(k).hidden).toBe(false);
    expect(row(k).style.top).toBe('78px');
    key(editorInput(k) as HTMLInputElement, 'Escape');
    await settle(k);
    expect(editorInput(k)).toBeNull();
    expect(row(k).hidden).toBe(true);
  });

  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-015: Escape는 removeColumn 대신 묶음 cancel
  it('(14) 추가 자리에서 Enter로 새 컬럼 편집기가 열린 동안 보이고 새 컬럼 줄 아래로 옮겨 가며, Escape로 지운 뒤 초점이 T1 안이면 보인다', async () => {
    const k = kit();
    focus(k, { kind: 'addRow', id: 'member', level: 'inner', tableId: 'member' });
    await settle(k);
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    k.emit('editrequest', { type: 'addColumn', tableId: 'member', index: 2 });
    k.elementRects.set('member', { x: 0, y: 0, width: 200, height: 102 });
    await settle(k);
    expect(editorInput(k)).not.toBeNull();
    expect(row(k).hidden).toBe(false);
    expect(row(k).style.top).toBe('102px');
    k.elementRects.set('member', { x: 0, y: 0, width: 200, height: 78 });
    key(editorInput(k) as HTMLInputElement, 'Escape');
    await settle(k);
    expect(txLog(k)).toEqual(['begin', 'addColumn', 'cancel']);
    expect(k.editor.getFocus()?.tableId).toBe('member');
    expect(row(k).hidden).toBe(false);
    expect(row(k).style.top).toBe('78px');
  });

  it('(15) 칸 초점(선택 있음)과 선택 없는 setFocus(호스트 초점) 모두 줄 위 끝 = 테이블 아래 끝이고 같은 자리·크기다(덮개 없음)', async () => {
    const k = kit();
    k.select(['member.email']);
    focus(k, {
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'name',
    });
    await settle(k);
    const a = { left: row(k).style.left, top: row(k).style.top, width: row(k).style.width };
    const h = kit();
    focus(h, { kind: 'column', id: 'member.email', level: 'inner', tableId: 'member' });
    await settle(h);
    const b = { left: row(h).style.left, top: row(h).style.top, width: row(h).style.width };
    expect(a).toEqual({ left: '0px', top: '78px', width: '200px' });
    expect(b).toEqual(a);
    // 줄은 테이블 상자 밖(아래)에 있다: 위 끝 78 = 테이블 아래 끝(0 + 78)
    expect(Number.parseFloat(a.top)).toBe(0 + 78);
  });
});

// SPEC-EDIT-001 M1 컬럼 연속 추가(REQ-EDIT-013~016, design.md §5.3·§7). 새 컬럼 흐름은 편집 묶음 하나다
describe('SPEC-EDIT-001 새 컬럼 흐름', () => {
  const cellFocus = (k: Kit, id: string, field: 'name' | 'type' = 'name') =>
    focus(k, { kind: 'column', id, level: 'cell', tableId: 'member', field });
  /** 줄을 눌러 member에 새 컬럼 column_1 편집기를 연다(AC-EDIT-013 (1)) */
  const openFirst = async (k: Kit): Promise<HTMLInputElement> => {
    cellFocus(k, 'member.email');
    await settle(k);
    k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
    k.nameRects.set('member.column_2', { x: 30, y: 96, width: 60, height: 12 });
    k.nameRects.set('member.column_3', { x: 30, y: 108, width: 60, height: 12 });
    row(k).click();
    return editorInput(k) as HTMLInputElement;
  };
  const columnsOf = (k: Kit) => modelOf(k.editor).tables[0]?.columns ?? [];
  const nameCell = (id: string) => ({
    kind: 'column',
    id,
    level: 'cell',
    tableId: 'member',
    field: 'name',
  });

  it('AC-EDIT-013 고른 column_N으로 열기 (1)~(3)', async () => {
    for (const how of ['row', 'addRow', 'modEnter'] as const) {
      const k = kit();
      k.nameRects.set('member.column_1', { x: 30, y: 84, width: 60, height: 12 });
      if (how === 'row') {
        cellFocus(k, 'member.email');
        await settle(k);
        row(k).click();
      } else if (how === 'addRow') {
        focus(k, { kind: 'addRow', id: 'member', level: 'inner', tableId: 'member' });
        k.emit('editrequest', { type: 'addColumn', tableId: 'member', index: 2 });
      } else {
        cellFocus(k, 'member.email', 'type');
        k.emit('editrequest', { type: 'addColumn', tableId: 'member', index: 2 });
      }
      const adds = executes(k).filter((c) => c.type === 'addColumn');
      expect(adds, how).toHaveLength(1);
      expect(adds[0]).toMatchObject({
        column: { physicalName: 'column_1', dataType: 'VARCHAR', length: 255, nullable: true },
      });
      expect(k.editor.getFocus(), how).toEqual(nameCell('member.column_1'));
      const input = editorInput(k) as HTMLInputElement;
      expect(input.value, how).toBe('column_1');
      expect([input.selectionStart, input.selectionEnd], how).toEqual([0, 8]);
      expect(k.openTransaction(), how).toBe(true);
    }
  });

  it('AC-EDIT-014 (1)(2) Enter로 이어 만들기: 이름 확정 뒤 바로 아래 다음 새 컬럼, 빈 글 없이 Enter면 이름 없이 확정', async () => {
    const k = kit();
    const d = k.undoDepth();
    const input = await openFirst(k);
    typeInto(input, 'nickname');
    key(input, 'Enter');
    expect(columnsOf(k).map((c) => c.id)).toEqual([
      'member.member_id',
      'member.email',
      'member.column_1',
      'member.column_2',
    ]);
    expect(columnsOf(k)[2]).toMatchObject({ logicalName: 'nickname' });
    const second = editorInput(k) as HTMLInputElement;
    expect(second.value).toBe('column_2');
    expect(k.openTransaction()).toBe(true);
    key(second, 'Enter');
    expect(columnsOf(k)[3]?.logicalName).toBeUndefined();
    expect(Object.keys(columnsOf(k)[3] ?? {})).not.toContain('logicalName');
    expect(editorInput(k)?.value).toBe('column_3');
    key(editorInput(k) as HTMLInputElement, 'Escape');
    expect(k.undoDepth()).toBe(d + 2);
  });

  it('AC-EDIT-014 (3) 조합 중 Enter는 확정·다음 컬럼을 만들지 않는다', async () => {
    const k = kit();
    const input = await openFirst(k);
    typeInto(input, '별');
    key(input, 'Enter', { isComposing: true, keyCode: 229 });
    expect(editorInput(k)).toBe(input);
    expect(columnsOf(k)).toHaveLength(3);
  });

  it('AC-EDIT-014 (4)(5) 물리 보기면 물리명을 고치고, 기존 칸 Enter는 닫기만 한다', async () => {
    const k = kit();
    k.editor.setView({ names: 'physical' });
    const d = k.undoDepth();
    const input = await openFirst(k);
    // 물리명을 고치면 다음 새 컬럼 이름은 다시 column_1(ID는 겹치지 않게 member.column_1_2)
    k.nameRects.set('member.column_1_2', { x: 30, y: 96, width: 60, height: 12 });
    typeInto(input, 'nickname');
    key(input, 'Enter');
    expect(columnsOf(k)[2]).toMatchObject({ physicalName: 'nickname' });
    expect(editorInput(k)?.value).toBe('column_1');
    expect(columnsOf(k)[2]?.logicalName).toBeUndefined();
    key(editorInput(k) as HTMLInputElement, 'Escape');
    expect(k.undoDepth()).toBe(d + 1);

    const other = kit();
    other.nameRects.set('member.email', { x: 30, y: 72, width: 60, height: 12 });
    other.emit('editrequest', {
      type: 'cell',
      tableId: 'member',
      columnId: 'member.email',
      field: 'name',
      seed: null,
      source: 'keyboard',
    });
    key(editorInput(other) as HTMLInputElement, 'Enter');
    expect(editorInput(other)).toBeNull();
    expect(executes(other).filter((c) => c.type === 'addColumn')).toHaveLength(0);
  });

  it('AC-EDIT-015 (1)(2) Escape·빈 Enter: 둘째 새 컬럼만 지우고 기록은 첫 컬럼 한 단계, 초점은 앞 컬럼 이름 칸', async () => {
    for (const how of ['Escape', 'emptyEnter'] as const) {
      const k = kit();
      const d = k.undoDepth();
      const input = await openFirst(k);
      typeInto(input, 'nickname');
      key(input, 'Enter');
      const second = editorInput(k) as HTMLInputElement;
      if (how === 'Escape') key(second, 'Escape');
      else {
        typeInto(second, '');
        key(second, 'Enter');
      }
      expect(
        columnsOf(k).map((c) => c.id),
        how,
      ).not.toContain('member.column_2');
      expect(editorInput(k), how).toBeNull();
      expect(k.editor.getFocus(), how).toEqual(nameCell('member.column_1'));
      expect(k.openTransaction(), how).toBe(false);
      expect(k.undoDepth(), how).toBe(d + 1);
    }
  });

  it('AC-EDIT-015 (3)(4) 초점 이탈·Tab: 컬럼과 이름이 남고 새 컬럼은 없다', async () => {
    for (const how of ['blur', 'Tab'] as const) {
      const k = kit();
      const d = k.undoDepth();
      const input = await openFirst(k);
      typeInto(input, 'nickname');
      key(input, 'Enter');
      const second = editorInput(k) as HTMLInputElement;
      typeInto(second, 'memo2');
      if (how === 'blur') second.dispatchEvent(new FocusEvent('blur'));
      else key(second, 'Tab');
      expect(columnsOf(k)[3], how).toMatchObject({ id: 'member.column_2', logicalName: 'memo2' });
      expect(columnsOf(k), how).toHaveLength(4);
      expect(editorInput(k), how).toBeNull();
      expect(k.undoDepth(), how).toBe(d + 2);
    }
  });

  it('AC-EDIT-015 (5) 첫 새 컬럼 Escape: 직렬화가 추가 전과 같고 기록 없음, 초점은 표시 순서 앞 컬럼(email) 이름 칸', async () => {
    const k = kit();
    const before = JSON.stringify(modelOf(k.editor));
    const input = await openFirst(k);
    key(input, 'Escape');
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
    expect(k.editor.getFocus()).toEqual(nameCell('member.email'));
    expect(k.undoDepth()).toBe(0);
  });

  it('AC-EDIT-016 (1) Tab으로 끝낸 새 컬럼은 undo 한 번에 이름과 함께 사라지고 redo 한 번에 돌아온다', async () => {
    const k = kit();
    const before = JSON.stringify(modelOf(k.editor));
    const input = await openFirst(k);
    typeInto(input, 'nickname');
    key(input, 'Tab');
    expect(k.editor.undo()).toBe(true);
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
    expect(k.editor.redo()).toBe(true);
    expect(columnsOf(k)[2]).toMatchObject({ id: 'member.column_1', logicalName: 'nickname' });
  });

  it('AC-EDIT-016 (2) 편집기가 열린 동안 release: 예외 없음, 묶음 닫힘', async () => {
    const k = kit();
    await openFirst(k);
    expect(() => k.editor.release()).not.toThrow();
    expect(k.openTransaction()).toBe(false);
  });

  it('AC-EDIT-016 (3) 편집기가 열린 동안 툴바 실행 취소: 새 컬럼이 없어지고 편집기·묶음 닫힘, 기록 그대로', async () => {
    const k = kit();
    const d = k.undoDepth();
    await openFirst(k);
    const undo = k.part('toolbar').querySelector<HTMLElement>(`[aria-label="${LABELS.undo}"]`);
    undo?.click();
    await settle(k);
    expect(columnsOf(k)).toHaveLength(2);
    expect(editorInput(k)).toBeNull();
    expect(k.openTransaction()).toBe(false);
    expect(k.undoDepth()).toBe(d);
  });

  it('AC-EDIT-016 (4) 편집기가 열린 동안 execute(removeColumn): 묶음이 먼저 기록되어 단계 둘', async () => {
    const k = kit();
    const d = k.undoDepth();
    await openFirst(k);
    k.editor.execute({ type: 'removeColumn', tableId: 'member', columnId: 'member.column_1' });
    await settle(k);
    expect(editorInput(k)).toBeNull();
    expect(k.openTransaction()).toBe(false);
    expect(k.undoDepth()).toBe(d + 2);
  });

  it('AC-EDIT-016 (5) 편집기가 열린 동안 setView: 편집기 닫힘, column_1 남음, 그 뒤 Escape는 아무것도 하지 않고 undo는 setView만 되돌린다', async () => {
    for (const typed of [null, 'nickname'] as const) {
      const k = kit();
      const d = k.undoDepth();
      const input = await openFirst(k);
      if (typed) typeInto(input, typed);
      const notation = k.editor.getView().notation === 'ie' ? 'idef1x' : 'ie';
      k.editor.setView({ notation });
      expect(editorInput(k), String(typed)).toBeNull();
      expect(k.openTransaction()).toBe(false);
      const added = columnsOf(k).find((c) => c.id === 'member.column_1');
      expect(added).toMatchObject({ physicalName: 'column_1' });
      expect(added?.logicalName).toBe(typed ?? undefined);
      expect(columnsOf(k)).toHaveLength(3);
      expect(k.editor.getFocus()).toEqual(nameCell('member.column_1'));
      const snapshot = JSON.stringify(modelOf(k.editor));
      key(input, 'Escape');
      expect(JSON.stringify(modelOf(k.editor))).toBe(snapshot);
      expect(k.undoDepth()).toBe(d + 2);
      expect(k.editor.undo()).toBe(true);
      expect(k.editor.getView().notation).not.toBe(notation);
      expect(columnsOf(k).find((c) => c.id === 'member.column_1')?.logicalName).toBe(
        typed ?? undefined,
      );
    }
  });
});
