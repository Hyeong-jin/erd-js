import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Table } from '../../src/model/index.js';
import { isHidden, type Field } from '../../src/render/render-data/field.js';
import type { Rgb } from '../../src/render/colors.js';
import {
  GROUP_FILL_ALPHA,
  GROUP_TITLE_TEXT,
  createRenderData,
  type RenderData,
} from '../../src/render/render-data/index.js';
import { packRgb } from '../../src/render/render-data/tables.js';
import { estimateTextWidth } from '../../src/render/table-size.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { SEGMENTS_PER_EDGE } from '../../src/render/render-data/edges.js';
import { ROW_KIND_FK } from '../../src/render/render-data/rows.js';
import { syncStore } from '../../src/render/store-sync.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { smallSchema } from '../support/render-schema.js';

// T-012 Store 변경 이벤트 구독 → 바뀐 요소의 렌더링 데이터 구간만 갱신 (design.md §1, REQ-ENG-002·007).

function allFields(rd: RenderData): Field[] {
  return [...rd.tables.fields, ...rd.groups.fields, ...rd.rows.fields, ...rd.edges.fields];
}
const clean = (rd: RenderData): void => {
  for (const f of allFields(rd)) f.markClean();
};
const setup = (schema = smallSchema) => {
  const store = createStore(schema);
  const rd = createRenderData(store.getSchema());
  let notified = 0;
  const stop = syncStore(store, rd, () => notified++);
  clean(rd);
  return { store, rd, stop, notified: () => notified };
};

const newTable: Table = {
  id: 'item',
  physicalName: 'item',
  position: { x: 900, y: 0 },
  columns: [
    { id: 'item.id', physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
  ],
};

describe('저장소 변경 → 렌더링 데이터 부분 갱신', () => {
  it('속성 편집(컬럼 이름)은 그 테이블 칸과 행 구간만 고치고, 변경마다 한 번 알린다', () => {
    const { store, rd, notified } = setup();
    const o = rd.tables.indexOf('orders');
    const range = rd.rows.rangeOf(o);
    store.execute({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.id',
      set: { logicalName: '주문번호' },
    });
    expect(notified()).toBe(1);
    expect(rd.schema).toBe(store.getSchema());
    expect(rd.tables.color.dirty.ranges()).toEqual([[o, o + 1]]);
    expect(rd.rows.kind.dirty.ranges()).toEqual([
      [range?.start ?? -1, (range?.start ?? 0) + (range?.length ?? 0)],
    ]);
    expect(rd.glyphs.stale).toBe(true);
  });

  it('위치만 바뀐 테이블은 이동 경로로 처리한다: 상자는 x·y만, 연결된 관계선 칸만 다시 쓰고 글리프는 다시 만들지 않는다', () => {
    const { store, rd } = setup();
    rd.glyphs.begin(0);
    rd.glyphs.finish('k');
    const m = rd.tables.indexOf('member');
    store.execute({ type: 'updateTable', tableId: 'member', set: { position: { x: 50, y: 60 } } });
    expect(rd.tables.rect(m)).toMatchObject({ x: 50, y: 60 });
    expect(rd.tables.x.dirty.ranges()).toEqual([[m, m + 1]]);
    expect(rd.tables.w.dirty.empty).toBe(true);
    expect(rd.tables.color.dirty.empty).toBe(true);
    // member의 관계는 r1(칸 0)과 self(칸 1) 둘뿐이고, 붙은 두 구간은 하나로 합쳐진다
    expect(['r1', 'self'].map((id) => rd.edges.slotOf(id))).toEqual([0, 1]);
    expect(rd.edges.x0.dirty.ranges()).toEqual([[0, 2 * SEGMENTS_PER_EDGE]]);
    expect(rd.glyphs.stale).toBe(false);
  });

  it('같은 위치로의 갱신(드래그 확정)은 아무 칸도 더럽히지 않는다', () => {
    const { store, rd } = setup();
    const m = rd.tables.indexOf('member');
    rd.moveTable(m, 70, 80);
    clean(rd);
    store.execute({ type: 'updateTable', tableId: 'member', set: { position: { x: 70, y: 80 } } });
    for (const f of allFields(rd)) expect(f.dirty.empty).toBe(true);
  });

  it('테이블 추가는 새 칸을, 삭제는 숨김과 그 테이블 관계선 숨김을 낸다', () => {
    const { store, rd } = setup();
    store.execute({ type: 'addTable', table: newTable });
    const i = rd.tables.indexOf('item');
    expect(i).toBe(3);
    expect(rd.rows.rangeOf(i)?.length).toBe(1);
    store.execute({ type: 'removeTable', tableId: 'member' });
    expect(rd.tables.indexOf('member')).toBe(-1);
    expect(rd.edges.slotOf('r1')).toBe(-1);
    expect(rd.edges.live).toBe(0);
  });

  it('관계 추가는 관계선 칸 하나와 자식 행의 FK 표시를, 삭제는 숨김과 FK 표시 해제를 낸다', () => {
    const { store, rd } = setup();
    store.execute({ type: 'addTable', table: newTable });
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        id: 'r2',
        parentTableId: 'member',
        childTableId: 'item',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok).toBe(true);
    const slot = rd.edges.slotOf('r2');
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(isHidden(rd.edges.style.array[slot * SEGMENTS_PER_EDGE] as number)).toBe(false);
    const item = rd.tables.indexOf('item');
    const range = rd.rows.rangeOf(item);
    const kinds = Array.from(
      rd.rows.kind.array.subarray(range?.start ?? 0, (range?.start ?? 0) + (range?.length ?? 0)),
    );
    expect(kinds.some((k) => (k & ROW_KIND_FK) !== 0)).toBe(true);
    store.execute({ type: 'removeRelationship', relationshipId: 'r2' });
    expect(rd.edges.slotOf('r2')).toBe(-1);
    expect(isHidden(rd.edges.style.array[slot * SEGMENTS_PER_EDGE] as number)).toBe(true);
  });

  it('실행 취소·외부 교체도 같은 경로로 반영한다', () => {
    const { store, rd } = setup();
    store.execute({ type: 'updateTable', tableId: 'member', set: { position: { x: 5, y: 5 } } });
    store.undo();
    expect(rd.tables.rect(rd.tables.indexOf('member'))).toMatchObject({ x: 0, y: 0 });
    store.setSchema({ ...store.getSchema(), tables: store.getSchema().tables.slice(0, 2) });
    expect(rd.tables.indexOf('nopos')).toBe(-1);
  });

  it('그룹: 추가하면 소속 테이블을 감싸는 상자를 만들고, 소속 테이블을 옮기면 그룹 상자도 고친다', () => {
    const { store, rd } = setup();
    store.execute({ type: 'addGroup', group: { id: 'g', name: 'G', color: '#336699' } });
    store.execute({ type: 'updateTable', tableId: 'member', set: { groupId: 'g' } });
    const g = rd.groups.indexOf('g');
    // 네 변 여백이 모두 16px이다(제목 탭은 윗변 위에 얹힌다)
    expect(rd.groups.rect(g)).toMatchObject({ x: -16, y: -16 });
    expect(rd.groups.color.array[g]).toBe(0x336699);
    store.execute({ type: 'updateGroup', groupId: 'g', set: { fill: '#FFF3B0' } });
    // 고른 바탕색은 캔버스색에 GROUP_FILL_ALPHA만큼 섞고, 테마를 바꾸면 그 테마 캔버스색으로 다시 섞는다
    const mixed = (canvas: readonly number[], a: number) =>
      packRgb(
        [1, 0xf3 / 255, 0xb0 / 255].map(
          (c, k) => (canvas[k] as number) * (1 - a) + c * a,
        ) as unknown as Rgb,
      );
    expect(rd.groups.fill?.array[g]).toBe(mixed(LIGHT_THEME.canvasBg, GROUP_FILL_ALPHA.light));
    rd.setTheme(DARK_THEME);
    // 어두운 테마는 덜 섞는다(밝은 파스텔이 탁한 회색이 되지 않게)
    expect(rd.groups.fill?.array[g]).toBe(mixed(DARK_THEME.canvasBg, GROUP_FILL_ALPHA.dark));
    expect(mixed(DARK_THEME.canvasBg, GROUP_FILL_ALPHA.dark)).not.toBe(
      mixed(LIGHT_THEME.canvasBg, GROUP_FILL_ALPHA.light),
    );
    rd.setTheme(LIGHT_THEME);
    // 제목 탭 선 폭: 제목을 월드 GROUP_TITLE_TEXT px로 잰 너비(기본 추정 폭)
    expect(rd.groups.label?.array[g]).toBeCloseTo(estimateTextWidth('G', GROUP_TITLE_TEXT), 5);
    store.execute({ type: 'updateGroup', groupId: 'g', set: { name: '주문·결제 영역' } });
    expect(rd.groups.label?.array[g]).toBeCloseTo(
      estimateTextWidth('주문·결제 영역', GROUP_TITLE_TEXT),
      5,
    );
    store.execute({ type: 'updateTable', tableId: 'member', set: { position: { x: 100, y: 0 } } });
    expect(rd.groups.rect(g).x).toBe(84);
    store.execute({ type: 'removeGroup', groupId: 'g' });
    expect(rd.groups.indexOf('g')).toBe(-1);
  });

  it('구독을 끊으면 더 반영하지 않는다', () => {
    const { store, rd, stop, notified } = setup();
    stop();
    store.execute({ type: 'updateTable', tableId: 'member', set: { position: { x: 5, y: 5 } } });
    expect(notified()).toBe(0);
    expect(rd.tables.rect(rd.tables.indexOf('member'))).toMatchObject({ x: 0, y: 0 });
  });

  it('1,000개 데이터에서 컬럼 하나를 고치면 더러운 구간은 그 테이블 것뿐이다', () => {
    const { store, rd } = setup(benchSchemaWithPositions(1_000));
    const table = store.getSchema().tables[500] as Table;
    const column = table.columns[0];
    const i = rd.tables.indexOf(table.id);
    const range = rd.rows.rangeOf(i);
    store.execute({
      type: 'updateColumn',
      tableId: table.id,
      columnId: column?.id ?? '',
      set: { comment: '설명' },
    });
    for (const f of rd.tables.fields) {
      for (const [s, e] of f.dirty.ranges()) expect([s, e]).toEqual([i, i + 1]);
    }
    for (const f of rd.rows.fields) {
      for (const [s, e] of f.dirty.ranges()) {
        expect(s).toBeGreaterThanOrEqual(range?.start ?? 0);
        expect(e).toBeLessThanOrEqual((range?.start ?? 0) + (range?.capacity ?? 0));
      }
    }
  });
});
