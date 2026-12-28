import { describe, expect, it } from 'vitest';
import { nameRectWorld } from '../../src/editor/api-overlay.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { isHidden } from '../../src/render/render-data/field.js';
import {
  createRenderData,
  GROUP_TITLE_CENTER,
  GROUP_TITLE_TEXT,
  type RenderData,
} from '../../src/render/render-data/index.js';
import { GROUP_FLAG_COLLAPSED } from '../../src/render/render-data/tables.js';
import { syncStore } from '../../src/render/store-sync.js';
import { estimateTextWidth } from '../../src/render/table-size.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M3 접힌 그룹 제목 상자(REQ-EDIT-001, acceptance.md AC-EDIT-001 (1)~(4), design.md §2.1·§2.2·§2.4).
// 제목 상자: 왼쪽 위 = 펼친 상자 B의 왼쪽 위, 높이 40, 너비 = max(120, ceil(30 + w("이름 · N") + 12)). 숨은 소속은 테이블 칸 숨김 비트

const collapse = (s: Schema, ...ids: string[]): Schema => ({
  ...s,
  groups: s.groups.map((g) => (ids.includes(g.id) ? { ...g, collapsed: true } : g)),
});
/** 주제 영역 필터로 tableIds만 보이게 */
const area = (s: Schema, tableIds: string[]): Schema => ({
  ...s,
  subjectAreas: [{ id: 'sa', name: '영역', tableIds }],
  view: { names: 'logical', notation: 'ie', subjectAreaId: 'sa' },
});
const rectOf = (data: RenderData, id: string) => data.groups.rect(data.groups.indexOf(id));
const flagsOf = (data: RenderData, id: string) =>
  data.groups.flags.array[data.groups.indexOf(id)] as number;
const tableHidden = (data: RenderData, id: string) =>
  isHidden(data.tables.flags.array[data.tables.indexOf(id)] as number);
/** 접힌 상자는 배치가 비워 둔 제목 띠(48) 맨 위, 펼친 상자는 소속에서 16 위에 있다 */
const TITLE_BAND = 32;
const width = (text: string) =>
  Math.max(120, Math.ceil(30 + estimateTextWidth(text, GROUP_TITLE_TEXT) + 12));

describe('AC-EDIT-001 제목 상자 자리·크기·글', () => {
  it('(1)(2) 접으면 제목 상자는 B의 왼쪽 위에서 높이 40·글 폭 너비, 글은 "이름 · N", 소속 테이블은 숨김', () => {
    const store = createStore(groupSchema());
    const data = createRenderData(store.getSchema());
    syncStore(store, data, () => undefined);
    const b = rectOf(data, 'g1');
    expect(data.groupTitle(data.groups.indexOf('g1'))).toBe('주문 처리');
    store.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } });
    expect(rectOf(data, 'g1')).toEqual({
      x: b.x,
      y: b.y - TITLE_BAND,
      w: width('주문 처리 · 2'),
      h: 40,
    });
    expect(data.groupTitle(data.groups.indexOf('g1'))).toBe('주문 처리 · 2');
    expect(flagsOf(data, 'g1') & GROUP_FLAG_COLLAPSED).toBe(GROUP_FLAG_COLLAPSED);
    expect(isHidden(flagsOf(data, 'g1'))).toBe(false);
    expect([tableHidden(data, 'orders'), tableHidden(data, 'order_item')]).toEqual([true, true]);
    expect([data.collapsedGroupOf('orders'), data.collapsedGroupOf('member')]).toEqual([
      'g1',
      null,
    ]);
    expect(nameRectWorld(data, estimateTextWidth, 1, 'orders')).toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 'order_item')).toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 'orders.id')).toBeNull();
    // 이름 사각형: 상자 안, 세로 가운데 = 위 + 20
    const name = nameRectWorld(data, estimateTextWidth, 1, 'g1');
    expect(name?.x).toBeGreaterThan(b.x);
    expect((name?.y ?? 0) + (name?.h ?? 0) / 2).toBe(b.y - TITLE_BAND + GROUP_TITLE_CENTER);
    expect((name?.x ?? 0) + (name?.w ?? 0)).toBeLessThanOrEqual(b.x + width('주문 처리 · 2'));
    // 펴면 그대로 돌아온다
    store.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: undefined } });
    expect(rectOf(data, 'g1')).toEqual(b);
    expect(flagsOf(data, 'g1') & GROUP_FLAG_COLLAPSED).toBe(0);
    expect([tableHidden(data, 'orders'), tableHidden(data, 'order_item')]).toEqual([false, false]);
    expect(nameRectWorld(data, estimateTextWidth, 1, 'orders')).not.toBeNull();
  });

  it('(3) 필터로 orders만 남으면 글은 "주문 처리 · 1", 상자 자리는 orders만으로 계산한 B\'', () => {
    const open = createRenderData(area(groupSchema(), ['member', 'orders']));
    const b = rectOf(open, 'g1');
    const data = createRenderData(collapse(area(groupSchema(), ['member', 'orders']), 'g1'));
    expect(data.groupTitle(data.groups.indexOf('g1'))).toBe('주문 처리 · 1');
    expect(rectOf(data, 'g1')).toEqual({
      x: b.x,
      y: b.y - TITLE_BAND,
      w: width('주문 처리 · 1'),
      h: 40,
    });
  });

  it('(4) 필터로 소속이 모두 빠지면 그리지 않고 이름 사각형도 없다', () => {
    const data = createRenderData(collapse(area(groupSchema(), ['member', 'product']), 'g1'));
    expect(isHidden(flagsOf(data, 'g1'))).toBe(true);
    expect(nameRectWorld(data, estimateTextWidth, 1, 'g1')).toBeNull();
  });

  it('펼친 그룹 제목 글자는 접기 표시 오른쪽(화면 27px)에서 시작한다', () => {
    const data = createRenderData(groupSchema());
    const b = rectOf(data, 'g1');
    expect(nameRectWorld(data, estimateTextWidth, 1, 'g1')?.x).toBe(b.x + 27);
  });

  it('경계: 소속이 하나뿐인 그룹은 "이름 · 1"', () => {
    const data = createRenderData(collapse(groupSchema(), 'g2'));
    expect(data.groupTitle(data.groups.indexOf('g2'))).toBe('상품 · 1');
    expect(rectOf(data, 'g2').w).toBe(width('상품 · 1'));
  });

  it('경계: 테이블 접기(Table.collapsed)와 그룹 접기가 함께면 그룹 접기가 이긴다(테이블 숨김)', () => {
    const s = collapse(groupSchema(), 'g1');
    const data = createRenderData({
      ...s,
      tables: s.tables.map((t) => (t.id === 'orders' ? { ...t, collapsed: true } : t)),
    });
    expect(tableHidden(data, 'orders')).toBe(true);
  });

  it('경계: 이름이 매우 길면 상자가 글 폭만큼 넓어진다(자르지 않음)', () => {
    const long = '아주 긴 그룹 이름이 들어가 제목 상자가 넓어지는지 보는 그룹';
    const s = groupSchema();
    const data = createRenderData(
      collapse(
        { ...s, groups: s.groups.map((g) => (g.id === 'g1' ? { ...g, name: long } : g)) },
        'g1',
      ),
    );
    const w = rectOf(data, 'g1').w;
    expect(w).toBe(Math.ceil(30 + estimateTextWidth(`${long} · 2`, GROUP_TITLE_TEXT) + 12));
    expect(w).toBeGreaterThan(120);
  });

  it('bounds(): 숨은 소속은 빼고 제목 상자를 넣는다', () => {
    const data = createRenderData(collapse(groupSchema(), 'g1'));
    const open = createRenderData(groupSchema());
    const item = open.tables.rect(open.tables.indexOf('order_item'));
    const g2 = rectOf(data, 'g2');
    const b = data.bounds();
    expect((b?.y ?? 0) + (b?.h ?? 0)).toBe(g2.y + g2.h);
    expect(item.y + item.h - (g2.y + g2.h)).toBe(32);
  });
});
