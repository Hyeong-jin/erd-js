import { describe, expect, it } from 'vitest';
import { parseErd } from '../../src/formats/erd/parse.js';
import { serializeErd } from '../../src/formats/erd/serialize.js';
import { decodeSchemaObject, encodeSchemaObject } from '../../src/formats/object-codec.js';
import { layoutDocument } from '../../src/layout/document.js';
import type { FoldKind } from '../../src/model/fold.js';
import { foldCommand, isFolded } from '../../src/model/fold.js';
import { createStore, setActiveSubjectArea } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { a0, a0Groups } from '../support/area-schema.js';

// 접기·펴기는 탭("전체"와 주제 영역)마다 따로다(2026-12-30 사용자 요청).
// 영역 a1 = {orders, order_item}, a2 = {member}. a0Groups의 그룹 g1 = {orders, member}, g2 = {product}

const measure = (text: string, size: number): number => text.length * size * 0.6;

function open(schema: Schema) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema(), { measure });
  syncStore(store, data, () => undefined);
  const go = (area: string | undefined) => void setActiveSubjectArea(store, area);
  const fold = (kind: FoldKind, id: string, on: boolean) => {
    const result = store.execute(foldCommand(store.getSchema(), kind, id, on));
    if (!result.ok) throw new Error(result.reason.message);
  };
  const height = (id: string) => data.tables.rect(data.tables.indexOf(id)).h;
  return { store, data, go, fold, height, area: (i: number) => store.getSchema().subjectAreas[i] };
}

describe('탭마다 따로 접는 테이블', () => {
  it('영역 탭에서 접으면 그 탭에서만 작아지고, 기본값과 다른 탭은 그대로다', () => {
    const m = open(a0());
    const full = m.height('orders');
    m.go('a1');
    m.fold('table', 'orders', true);
    const small = m.height('orders');
    expect(small).toBeLessThan(full);
    expect(m.data.tableAt(m.data.tables.indexOf('orders'))?.collapsed).toBe(true);
    m.go(undefined);
    expect(m.height('orders')).toBe(full);
    expect(m.store.getSchema().tables.find((t) => t.id === 'orders')?.collapsed).toBeUndefined();
    m.go('a1');
    expect(m.height('orders')).toBe(small);
  });

  it('"전체"에서 접거나 펴도 영역 탭의 모습은 그대로다. 실행 취소 한 번에 돌아온다', () => {
    const m = open(a0());
    const full = m.height('orders');
    const before = m.store.getSchema();
    m.fold('table', 'orders', true);
    expect(m.height('orders')).toBeLessThan(full);
    expect(m.area(0)?.collapsedTables).toEqual({ orders: false });
    m.go('a1');
    expect(m.height('orders')).toBe(full);
    m.go(undefined);
    m.fold('table', 'orders', false);
    // 기본값과 같아졌으므로 영역에 적은 것도 지운다
    expect(m.area(0)).toEqual(before.subjectAreas[0]);
    m.store.undo();
    m.store.undo();
    expect(m.store.getSchema().subjectAreas).toEqual(before.subjectAreas);
    expect(m.height('orders')).toBe(full);
  });

  it('탭에서 접었다 펴면 문서가 처음과 같다. 실행 취소도 그 탭의 그림에 반영된다', () => {
    const m = open(a0());
    m.go('a1');
    m.go(undefined);
    const text = serializeErd(m.store.getSchema());
    m.go('a1');
    const full = m.height('orders');
    m.fold('table', 'orders', true);
    m.store.undo();
    expect(m.height('orders')).toBe(full);
    m.store.redo();
    expect(m.height('orders')).toBeLessThan(full);
    m.fold('table', 'orders', false);
    m.go(undefined);
    expect(serializeErd(m.store.getSchema())).toBe(text);
  });

  it('영역에 따로 적지 않은 옛 문서는 모든 탭에서 지금처럼 기본값을 따른다', () => {
    const schema = a0();
    const orders = schema.tables.find((t) => t.id === 'orders');
    if (orders) orders.collapsed = true;
    const m = open(schema);
    const small = m.height('orders');
    m.go('a1');
    expect(m.height('orders')).toBe(small);
    m.fold('table', 'orders', false);
    expect(m.height('orders')).toBeGreaterThan(small);
    m.go(undefined);
    expect(m.height('orders')).toBe(small);
  });
});

describe('탭마다 따로 접는 그룹', () => {
  it('영역 탭에서 접은 그룹의 소속은 그 탭에서만 숨는다', () => {
    const m = open(a0Groups());
    m.go('a1');
    m.fold('group', 'g1', true);
    expect(m.data.collapsedGroupOf('orders')).toBe('g1');
    m.go(undefined);
    expect(m.data.collapsedGroupOf('orders')).toBeNull();
    expect(m.data.collapsedGroupOf('member')).toBeNull();
    m.go('a2');
    expect(m.data.collapsedGroupOf('member')).toBeNull();
    m.go('a1');
    expect(m.data.collapsedGroupOf('orders')).toBe('g1');
  });

  it('"전체"에서 접으면 소속이 있는 영역에만 지금 상태를 적는다', () => {
    const m = open(a0Groups());
    m.fold('group', 'g2', true);
    expect(m.store.getSchema().subjectAreas.some((a) => a.collapsedGroups)).toBe(false);
    m.fold('group', 'g1', true);
    expect(m.store.getSchema().subjectAreas.map((a) => a.collapsedGroups)).toEqual([
      { g1: false },
      { g1: false },
    ]);
    m.go('a1');
    expect(m.data.collapsedGroupOf('orders')).toBeNull();
  });

  it('탭을 바꾼 그림은 처음부터 그 탭으로 만든 그림과 같다', () => {
    const m = open(a0Groups());
    m.go('a1');
    m.fold('group', 'g1', true);
    m.fold('table', 'order_item', true);
    m.go(undefined);
    m.go('a1');
    const fresh = createRenderData(m.store.getSchema(), { measure });
    for (const box of ['tables', 'groups'] as const) {
      for (let i = 0; i < fresh[box].count; i++) {
        const id = fresh[box].idAt(i) as string;
        const k = m.data[box].indexOf(id);
        expect(m.data[box].rect(k)).toEqual(fresh[box].rect(i));
        expect(m.data[box].flags.array[k]).toBe(fresh[box].flags.array[i]);
      }
    }
  });
});

describe('저장과 정리', () => {
  const folded = (): Schema => {
    const schema = a0Groups();
    Object.assign(schema.subjectAreas[0] as object, {
      collapsedTables: { orders: true },
      collapsedGroups: { g1: false },
    });
    return schema;
  };

  it('.erd와 JSON으로 오가도 그대로다. .erd에서는 옛 빌드도 보존하는 @ext area 줄이다', () => {
    const text = serializeErd(folded());
    expect(text).toContain(
      '@ext area a1 {"collapsedGroups":{"g1":false},"collapsedTables":{"orders":true}}',
    );
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema.subjectAreas[0]).toMatchObject(folded().subjectAreas[0] as object);
    expect(serializeErd(back.schema)).toBe(text);
    expect(decodeSchemaObject(encodeSchemaObject(folded()))).toEqual(folded());
  });

  it('값이 참·거짓이 아니면 그 키만 버리고 알린다', () => {
    const text = serializeErd(folded()).replace('{"orders":true}', '{"orders":1}');
    const back = parseErd(text);
    expect(back.errors).toHaveLength(1);
    expect(back.schema.subjectAreas[0]?.collapsedTables).toBeUndefined();
    expect(back.schema.subjectAreas[0]?.collapsedGroups).toEqual({ g1: false });
  });

  it('테이블을 영역에서 빼거나 지우고 그룹을 지우면 적은 접힘도 사라진다', () => {
    const run = (command: Parameters<ReturnType<typeof createStore>['execute']>[0]) => {
      const store = createStore(folded());
      expect(store.execute(command).ok).toBe(true);
      const area = store.getSchema().subjectAreas[0];
      return [area?.collapsedTables, area?.collapsedGroups];
    };
    const g1 = { g1: false };
    expect(run({ type: 'removeTable', tableId: 'orders' })).toEqual([undefined, g1]);
    expect(
      run({ type: 'updateSubjectArea', subjectAreaId: 'a1', set: { tableIds: ['order_item'] } }),
    ).toEqual([undefined, g1]);
    expect(run({ type: 'removeGroup', groupId: 'g1' })).toEqual([{ orders: true }, undefined]);
  });

  it('constructor·__proto__ 같은 ID도 상속 속성과 섞이지 않는다', () => {
    const schema = a0();
    const area = schema.subjectAreas[0];
    expect(
      isFolded('table', { id: 'constructor' }, { ...area, collapsedTables: {} } as never),
    ).toBe(false);
    const command = foldCommand(
      { ...schema, view: { names: 'both', notation: 'ie', subjectAreaId: 'a1' } },
      'table',
      '__proto__',
      true,
    );
    const set = (command as { set: { collapsedTables: object } }).set;
    expect(Object.keys(set.collapsedTables)).toEqual(['__proto__']);
  });

  it('erd layout은 탭마다 접힌 크기로 배치한다', () => {
    const heights: Record<string, number[]> = {};
    layoutDocument(folded(), {
      scope: 'all',
      sizeOf: (table) => {
        (heights[table.id] ??= []).push(table.collapsed === true ? 1 : 0);
        return { width: 200, height: 100 };
      },
    });
    expect(heights['orders']).toEqual([0, 1]);
  });
});
