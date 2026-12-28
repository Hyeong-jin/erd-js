import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/store.js';
import type { Relationship, Schema } from '../../src/model/types.js';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import { lodPlan } from '../../src/render/lod.js';
import { EDGE_STYLE_DASHED } from '../../src/render/render-data/edges.js';
import { isHidden } from '../../src/render/render-data/field.js';
import {
  createRenderData,
  GROUP_TITLE_CENTER,
  type RenderData,
} from '../../src/render/render-data/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M3 합친 관계선(REQ-EDIT-002, acceptance.md AC-EDIT-002, design.md §3.1·§3.2·§3.3).
// 접힌 그룹의 숨은 소속에 붙은 관계는 그 그룹 제목 상자를 끝 요소로 삼고, 끝 요소 쌍마다 선 하나로 합친다.

/** 그룹 접기 */
const collapse = (s: Schema, ...ids: string[]): Schema => ({
  ...s,
  groups: s.groups.map((g) => (ids.includes(g.id) ? { ...g, collapsed: true } : g)),
});
const patchRel = (s: Schema, id: string, set: Partial<Relationship>): Schema => ({
  ...s,
  relationships: s.relationships.map((r) => (r.id === id ? { ...r, ...set } : r)),
});

/** 사례 (7): coupon에 컬럼 셋과 r5(member → coupon), r6(r5와 평행), r7(coupon 자기 참조)을 더한 G0 */
function couponSchema(): Schema {
  const s = groupSchema();
  const fk = (name: string) => ({
    id: `coupon.${name}`,
    physicalName: name,
    dataType: 'BIGINT',
    nullable: true,
    primaryKey: false,
  });
  const rel = (id: string, parent: string, column: string): Relationship => ({
    id,
    parentTableId: parent,
    parentColumnIds: [`${parent}.id`],
    childTableId: 'coupon',
    childColumnIds: [`coupon.${column}`],
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
  });
  return {
    ...s,
    tables: s.tables.map((t) =>
      t.id === 'coupon'
        ? { ...t, columns: [...t.columns, fk('member_id'), fk('referrer_id'), fk('parent_id')] }
        : t,
    ),
    relationships: [
      ...s.relationships,
      rel('r5', 'member', 'member_id'),
      rel('r6', 'member', 'referrer_id'),
      rel('r7', 'coupon', 'parent_id'),
    ],
  };
}

interface Line {
  /** "부모 끝 요소>자식 끝 요소"(제목 상자면 그룹 ID) */
  readonly pair: string;
  readonly members: readonly string[];
  readonly parentBare: boolean;
  readonly childBare: boolean;
  readonly dashed: boolean;
}

/** 렌더링 데이터에 그려진 관계선 목록(쌍 이름 순) */
function lines(data: RenderData): Line[] {
  const out: Line[] = [];
  for (let s = 0; s < data.edges.slots; s++) {
    const rel = data.relationshipAt(s);
    const ends = data.edgeEnds(s);
    const style = data.edges.farStyle.array[s] as number;
    if (!rel || !ends || isHidden(style)) continue;
    out.push({
      pair: `${ends.parent.group ?? rel.parentTableId}>${ends.child.group ?? rel.childTableId}`,
      members: [...(ends.members ?? [rel.id])].sort(),
      parentBare: ends.parent.bare === true,
      childBare: ends.child.bare === true,
      dashed: (style & EDGE_STYLE_DASHED) !== 0,
    });
  }
  return out.sort((a, b) => (a.pair + a.members.join() < b.pair + b.members.join() ? -1 : 1));
}
const pairs = (data: RenderData) => lines(data).map((l) => `${l.pair}[${l.members.join(',')}]`);

/** 제목 상자에 붙은 끝점의 세로 위치가 상자 위 + 20인지 */
function boxEndsOnCenter(data: RenderData): void {
  for (let s = 0; s < data.edges.slots; s++) {
    const ends = data.edgeEnds(s);
    if (!ends || isHidden(data.edges.farStyle.array[s] as number)) continue;
    for (const end of [ends.parent, ends.child]) {
      if (end.group === undefined) continue;
      const box = data.groups.rect(data.groups.indexOf(end.group));
      expect(Math.abs(end.y - (box.y + GROUP_TITLE_CENTER))).toBeLessThanOrEqual(1);
      expect([box.x, box.x + box.w]).toContain(end.x);
    }
  }
}

describe('AC-EDIT-002 끝 요소 쌍과 끝 기호', () => {
  it('(1) 모두 펼치면 관계마다 지금 선 넷', () => {
    const data = createRenderData(groupSchema());
    expect(pairs(data)).toEqual([
      'member>order_item[r4]',
      'member>orders[r1]',
      'orders>order_item[r2]',
      'product>order_item[r3]',
    ]);
  });

  it('(2) g1을 접으면 member–g1(r1·r4)·product–g1(r3) 둘, r2는 숨김. 끝 기호는 부모 기호·"없거나 여럿", 비식별 모양, 끝점은 상자 옆면 가운데', () => {
    const data = createRenderData(collapse(groupSchema(), 'g1'));
    const out = lines(data);
    expect(out.map((l) => `${l.pair}[${l.members.join(',')}]`)).toEqual([
      'member>g1[r1,r4]',
      'product>g1[r3]',
    ]);
    const merged = out[0] as Line;
    expect([merged.parentBare, merged.childBare, merged.dashed]).toEqual([false, false, true]);
    boxEndsOnCenter(data);
    // 끝 기호: member 쪽은 부모 기호, g1 쪽은 r1의 자식 기호("없거나 여럿")가 그대로 놓인다
    const slot = data.edges.slotOf('r1');
    layoutSymbols(data, buildSymbolAtlas(), lodPlan('near'), 'ie', [slot], [], 'k');
    const parts = data.markers.parts().filter((p) => p.relationshipId === 'r1');
    expect(parts.some((p) => p.role === 'parent')).toBe(true);
    expect(parts.some((p) => p.role === 'child')).toBe(true);
  });

  it('(3) g1·g2를 접으면 member–g1, g2–g1 둘', () => {
    const data = createRenderData(collapse(groupSchema(), 'g1', 'g2'));
    expect(pairs(data)).toEqual(['g2>g1[r3]', 'member>g1[r1,r4]']);
    boxEndsOnCenter(data);
  });

  it('(4) g2만 접으면 r1·r2·r4 그대로, g2–order_item 하나', () => {
    const data = createRenderData(collapse(groupSchema(), 'g2'));
    expect(pairs(data)).toEqual([
      'g2>order_item[r3]',
      'member>order_item[r4]',
      'member>orders[r1]',
      'orders>order_item[r2]',
    ]);
    boxEndsOnCenter(data);
  });

  it('(5) r4 자식 쪽이 "하나 이상"이면 g1 쪽 끝은 기호 없음, member 쪽 부모 기호는 그대로', () => {
    const data = createRenderData(
      patchRel(collapse(groupSchema(), 'g1'), 'r4', { childCardinality: 'oneOrMany' }),
    );
    const merged = lines(data).find((l) => l.pair === 'member>g1') as Line;
    expect([merged.parentBare, merged.childBare]).toEqual([false, true]);
    const slot = data.edges.slotOf('r1');
    layoutSymbols(data, buildSymbolAtlas(), lodPlan('near'), 'ie', [slot], [], 'k');
    const parts = data.markers.parts().filter((p) => p.relationshipId === 'r1');
    expect(parts.some((p) => p.role === 'parent')).toBe(true);
    expect(parts.some((p) => p.role === 'child')).toBe(false);
  });

  it('(6) r1·r4가 모두 식별 관계면 member–g1 선이 실선', () => {
    let s = collapse(groupSchema(), 'g1');
    s = patchRel(patchRel(s, 'r1', { identifying: true }), 'r4', { identifying: true });
    const merged = lines(createRenderData(s)).find((l) => l.pair === 'member>g1') as Line;
    expect(merged.dashed).toBe(false);
  });

  it('(7) 두 끝이 모두 테이블인 평행·자기 참조 관계는 합치지 않고 각자 그린다', () => {
    const open = lines(createRenderData(couponSchema())).filter((l) =>
      ['r5', 'r6', 'r7'].includes(l.members[0] as string),
    );
    const data = createRenderData(collapse(couponSchema(), 'g1'));
    expect(pairs(data)).toEqual([
      'coupon>coupon[r7]',
      'member>coupon[r5]',
      'member>coupon[r6]',
      'member>g1[r1,r4]',
      'product>g1[r3]',
    ]);
    const kept = lines(data).filter((l) => ['r5', 'r6', 'r7'].includes(l.members[0] as string));
    expect(kept).toEqual(open);
  });

  it('경계: 접힌 그룹 안 자기 참조 관계는 그리지 않는다', () => {
    const s = groupSchema();
    const self: Relationship = {
      id: 'r8',
      parentTableId: 'order_item',
      parentColumnIds: ['order_item.order_id'],
      childTableId: 'order_item',
      childColumnIds: ['order_item.quantity'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    };
    const open = createRenderData({ ...s, relationships: [...s.relationships, self] });
    expect(pairs(open)).toContain('order_item>order_item[r8]');
    const data = createRenderData(
      collapse({ ...s, relationships: [...s.relationships, self] }, 'g1'),
    );
    expect(pairs(data)).toEqual(['member>g1[r1,r4]', 'product>g1[r3]']);
  });

  it('저장소 명령으로 접고 펴도 처음부터 만든 렌더링 데이터와 같은 선이다(부분 갱신)', () => {
    const store = createStore(groupSchema());
    const data = createRenderData(store.getSchema());
    syncStore(store, data, () => undefined);
    const set = (id: string, collapsed: boolean | undefined) =>
      store.execute({ type: 'updateGroup', groupId: id, set: { collapsed } });
    set('g1', true);
    expect(lines(data)).toEqual(lines(createRenderData(store.getSchema())));
    set('g2', true);
    expect(lines(data)).toEqual(lines(createRenderData(store.getSchema())));
    // 숨은 관계의 카디널리티를 바꾸면 합친 선의 끝 기호가 바뀐다
    store.execute({
      type: 'updateRelationship',
      relationshipId: 'r4',
      set: { childCardinality: 'oneOrMany' },
    });
    expect(lines(data).find((l) => l.pair === 'member>g1')?.childBare).toBe(true);
    set('g1', undefined);
    set('g2', undefined);
    expect(lines(data)).toEqual(lines(createRenderData(groupSchema())).map((l) => l));
    expect(pairs(data)).toEqual(pairs(createRenderData(store.getSchema())));
  });

  it('숨은 소속을 옮기면 제목 상자와 그 상자에 붙은 선이 함께 옮겨진다', () => {
    const store = createStore(collapse(groupSchema(), 'g1'));
    const data = createRenderData(store.getSchema());
    syncStore(store, data, () => undefined);
    const before = data.groups.rect(data.groups.indexOf('g1'));
    store.execute({
      type: 'updateTable',
      tableId: 'orders',
      set: { position: { x: 500, y: 100 } },
    });
    const after = data.groups.rect(data.groups.indexOf('g1'));
    // 상자 왼쪽 위 = 펼친 상자 B의 왼쪽 위: 왼쪽은 order_item(x 400)이 그대로 정하고, 위는 orders가 100 내려가 정한다
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y + 100);
    boxEndsOnCenter(data);
  });
});
