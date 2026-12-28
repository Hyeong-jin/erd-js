// @vitest-environment happy-dom
// 그룹에 테이블 넣기·빼기(2026-11-21 사용자 요청): 속성 패널의 그룹 고르기 칸, 캔버스 메뉴의 "그룹에서 빼기".
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { groupSchema } from '../support/group-schema.js';
import { modelOf, mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (schema: Schema): Kit => {
  const k = mountKit({ schema });
  kits.push(k);
  return k;
};
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as { type: string });
const groupOf = (k: Kit, id: string) => modelOf(k.editor).tables.find((t) => t.id === id)?.groupId;

/** s0 테이블(member, orders)과 그룹 둘: member는 g1 소속 */
function grouped(): Schema {
  const s = s0Schema();
  s.groups = [
    { id: 'g1', name: '회원 영역' },
    { id: 'g2', name: '주문 영역' },
  ];
  s.tables = s.tables.map((t) => (t.id === 'member' ? { ...t, groupId: 'g1' } : t));
  return s;
}

describe('속성 패널 그룹 고르기', () => {
  it('항목은 (그룹 없음)과 그룹 이름(값은 ID), 지금 소속이 골라져 있다', async () => {
    const k = kit(grouped());
    k.select(['member']);
    await k.frame();
    const select = k.part('inspector').querySelector<HTMLSelectElement>('[data-field="groupId"]');
    expect([...(select?.options ?? [])].map((o) => [o.value, o.textContent])).toEqual([
      ['', LABELS.groupNone],
      ['g1', '회원 영역'],
      ['g2', '주문 영역'],
    ]);
    expect(select?.value).toBe('g1');
  });

  it('다른 그룹으로 옮기고, (그룹 없음)으로 빼면 updateTable 명령 하나씩이다', async () => {
    const k = kit(grouped());
    k.select(['member']);
    await k.frame();
    const select = k
      .part('inspector')
      .querySelector<HTMLSelectElement>('[data-field="groupId"]') as HTMLSelectElement;
    select.value = 'g2';
    select.dispatchEvent(new Event('change'));
    expect(groupOf(k, 'member')).toBe('g2');
    await k.frame();
    const again = k
      .part('inspector')
      .querySelector<HTMLSelectElement>('[data-field="groupId"]') as HTMLSelectElement;
    again.value = '';
    again.dispatchEvent(new Event('change'));
    expect(groupOf(k, 'member')).toBeUndefined();
    expect(executes(k).map((c) => c.type)).toEqual(['updateTable', 'updateTable']);
  });

  it('그룹이 하나도 없으면 고르기 칸이 없다', async () => {
    const k = kit(s0Schema());
    k.select(['member']);
    await k.frame();
    expect(k.part('inspector').querySelector('[data-field="groupId"]')).toBeNull();
  });
});

describe('캔버스 메뉴 그룹에서 빼기', () => {
  const menuItems = (k: Kit) => [
    ...(k.root.querySelectorAll<HTMLButtonElement>('[data-erd-menu] [role="menuitem"]') ?? []),
  ];
  const openMenu = (k: Kit, id: string) =>
    k.emit('contextmenu', { id, x: 120, y: 80, source: 'pointer' });

  it('그룹에 든 테이블에만 항목이 있고, 누르면 그룹에서 뺀다', () => {
    const k = kit(grouped());
    openMenu(k, 'orders');
    expect(menuItems(k).map((b) => b.textContent)).not.toContain(LABELS.removeFromGroup);
    openMenu(k, 'member');
    const item = menuItems(k).find((b) => b.textContent === LABELS.removeFromGroup);
    item?.click();
    expect(groupOf(k, 'member')).toBeUndefined();
  });

  it('AC-EDIT-008 빼기 길 유지: 놓아 넣기가 생겨도 메뉴 "그룹에서 빼기"와 속성 패널 "(그룹 없음)"이 그대로 있다', async () => {
    const k = kit(groupSchema());
    openMenu(k, 'order_item');
    expect(menuItems(k).map((b) => b.textContent)).toContain(LABELS.removeFromGroup);
    k.select(['order_item']);
    await k.frame();
    const select = k.part('inspector').querySelector<HTMLSelectElement>('[data-field="groupId"]');
    expect([...(select?.options ?? [])].map((o) => o.textContent)).toContain(LABELS.groupNone);
    expect(select?.value).toBe('g1');
  });

  it('선택한 테이블 여럿이 그룹에 있으면 명령 하나(batch)로 모두 빼고 실행 취소 한 번으로 돌아간다', () => {
    const s = grouped();
    s.tables = s.tables.map((t) => ({ ...t, groupId: 'g1' }));
    const k = kit(s);
    k.select(['member', 'orders']);
    openMenu(k, 'orders');
    menuItems(k)
      .find((b) => b.textContent === LABELS.removeFromGroup)
      ?.click();
    expect(executes(k).at(-1)?.type).toBe('batch');
    expect([groupOf(k, 'member'), groupOf(k, 'orders')]).toEqual([undefined, undefined]);
    expect(k.editor.undo()).toBe(true);
    expect([groupOf(k, 'member'), groupOf(k, 'orders')]).toEqual(['g1', 'g1']);
  });
});
