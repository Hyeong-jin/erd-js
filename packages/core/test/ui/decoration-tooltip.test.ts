// @vitest-environment happy-dom
// AC-PLG2-013 툴팁 (SPEC-PLUGIN-002 REQ-PLG2-013, design.md §6.3): 장식한 컬럼은 기존 줄 뒤에 장식 글 줄을 더하고,
// 장식한 테이블은 테이블 이름 줄 + 글 줄로 띄운다(장식 없는 테이블은 지금처럼 띄우지 않는다).
import { afterEach, describe, expect, it } from 'vitest';
import { pluginHost } from '../../src/editor/plugin-host.js';
import { LABELS } from '../../src/ui/labels.js';
import { tooltipLines } from '../../src/ui/tooltip.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (): Kit => {
  const k = mountKit();
  kits.push(k);
  return k;
};
const wait = (): Promise<unknown> => new Promise((r) => setTimeout(r, 350));
const lines = (tip: HTMLElement): (string | null)[] => [...tip.children].map((e) => e.textContent);

describe('장식 툴팁 — AC-PLG2-013', () => {
  it('tooltipLines: 컬럼 notes는 기존 줄 끝에 붙는다', () => {
    expect(
      tooltipLines({
        kind: 'column',
        id: 'orders.memo',
        tableId: 'orders',
        physicalName: 'memo',
        comment: '메모',
        dataType: 'VARCHAR',
        nullable: true,
        notes: ['A', 'B'],
      }),
    ).toEqual(['메모', 'VARCHAR', LABELS.tooltipNull, 'A', 'B']);
  });

  it('장식한 컬럼에 머물면 기존 줄 뒤에 장식 글이 보인다', async () => {
    const k = kit();
    pluginHost(k.editor)?.setDecorations('a.test', [
      { target: { kind: 'column', id: 'orders.memo' }, kind: 'badge', token: 'info', text: 'A' },
    ]);
    pluginHost(k.editor)?.setDecorations('b.test', [
      {
        target: { kind: 'column', id: 'orders.memo' },
        kind: 'highlight',
        token: 'error',
        text: 'B',
      },
    ]);
    const tip = k.part('tooltip');
    k.emit('hover', { kind: 'column', id: 'orders.memo', tableId: 'orders' });
    await wait();
    expect(lines(tip)).toEqual(['메모', 'VARCHAR', LABELS.tooltipNull, 'A', 'B']);
  });

  // 엔진 hover 알림에는 테이블 꼴이 없다(HoverTarget = 컬럼·관계, ENGINE 닫힌 계약). 테이블에 머무는 길은 테이블 수준 키보드 초점이다(결정 D-M3-2)
  it('장식한 테이블에 초점이 머물면 이름 줄 + 글 줄, 장식 없는 테이블은 띄우지 않는다', async () => {
    const k = kit();
    pluginHost(k.editor)?.setDecorations('a.test', [
      { target: { kind: 'table', id: 'orders' }, kind: 'badge', token: 'warning', text: 'T' },
    ]);
    k.nameRects.set('orders', { x: 400, y: 40, width: 40, height: 13 });
    k.nameRects.set('member', { x: 100, y: 40, width: 40, height: 13 });
    const tip = k.part('tooltip');
    const orders = modelOf(k.editor).tables.find((t) => t.id === 'orders');
    k.emit('focuschange', { kind: 'table', id: 'orders', level: 'table', tableId: 'orders' });
    await wait();
    expect(tip.hidden).toBe(false);
    expect(lines(tip)).toEqual([orders?.logicalName ?? orders?.physicalName, 'T']);
    k.emit('focuschange', { kind: 'table', id: 'member', level: 'table', tableId: 'member' });
    await wait();
    expect(tip.hidden).toBe(true);
  });
});
