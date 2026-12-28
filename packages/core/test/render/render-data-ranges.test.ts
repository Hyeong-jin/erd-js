import { describe, expect, it } from 'vitest';
import { routeFacing, routeLoop } from '../../src/render/edges/route.js';
import { isHidden } from '../../src/render/render-data/field.js';
import {
  EDGE_GAP_TAIL_RING,
  EDGE_STYLE_DASHED,
  SEGMENTS_PER_EDGE,
  createEdgeData,
} from '../../src/render/render-data/edges.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import {
  ROW_KIND_FK,
  ROW_KIND_PK,
  ROW_KIND_PK_AREA_END,
  ROW_KIND_TABLE_END,
  createRowData,
} from '../../src/render/render-data/rows.js';
import { smallSchema } from '../support/render-schema.js';

// T-010 행 배경 연속 구간과 관계선 고정 구간 (design.md §2).
// 행: 테이블당 컬럼 수만큼 연속 구간. 길이가 늘어 여유가 없으면 끝으로 옮기고, 빈 구간은 나중에 압축한다.
// 관계선: 관계당 선분 최대 5개의 고정 구간.

const rect = { x: 10, y: 20, w: 200, h: 0 };
const live = (rows: ReturnType<typeof createRowData>, at: number): boolean =>
  !isHidden(rows.kind.array[at] as number);

describe('행 연속 구간', () => {
  it('테이블의 행을 연속 구간에 쓴다: x는 테이블 왼쪽, y는 헤더 아래부터 행 높이씩, 종류는 PK·FK 비트', () => {
    const rows = createRowData();
    rows.setRows(0, rect, [ROW_KIND_PK, 0, ROW_KIND_FK]);
    rows.setRows(1, rect, [ROW_KIND_PK | ROW_KIND_FK]);
    expect(rows.rangeOf(0)).toEqual({ start: 0, length: 3, capacity: 3 });
    expect(rows.rangeOf(1)).toEqual({ start: 3, length: 1, capacity: 1 });
    expect(rows.count).toBe(4);
    expect(Array.from(rows.y.array.subarray(0, 3))).toEqual([
      20 + HEADER_HEIGHT,
      20 + HEADER_HEIGHT + ROW_HEIGHT,
      20 + HEADER_HEIGHT + 2 * ROW_HEIGHT,
    ]);
    expect(Array.from(rows.kind.array.subarray(0, 4))).toEqual([1, 0, 2, 3]);
    expect(rows.x.array[3]).toBe(10);
    expect(rows.w.array[3]).toBe(200);
  });

  it('길이가 줄면 같은 구간에 쓰고 남는 칸은 숨긴다', () => {
    const rows = createRowData();
    rows.setRows(0, rect, [0, 0, 0]);
    rows.setRows(1, rect, [0]);
    rows.setRows(0, rect, [ROW_KIND_PK]);
    expect(rows.rangeOf(0)).toEqual({ start: 0, length: 1, capacity: 3 });
    expect([live(rows, 0), live(rows, 1), live(rows, 2)]).toEqual([true, false, false]);
  });

  it('길이가 늘어 여유가 없으면 끝으로 옮기고, 옛 구간은 숨긴 빈 구간이 된다', () => {
    // 용량 증가(버퍼 전체 다시 올리기)와 섞이지 않게 넉넉한 용량으로 만든다
    const rows = createRowData(16);
    rows.setRows(0, rect, [0, 0]);
    rows.setRows(1, rect, [0]);
    for (const f of [rows.x, rows.y, rows.w, rows.kind]) f.markClean();
    rows.setRows(0, rect, [0, 0, 0, 0]);
    expect(rows.rangeOf(0)).toEqual({ start: 3, length: 4, capacity: 4 });
    expect(rows.rangeOf(1)).toEqual({ start: 2, length: 1, capacity: 1 });
    expect([live(rows, 0), live(rows, 1)]).toEqual([false, false]);
    expect(rows.wasted).toBe(2);
    expect(rows.count).toBe(7);
    // 다른 테이블 구간은 건드리지 않는다: 바뀐 칸은 옛 구간과 새 구간뿐
    expect(rows.kind.dirty.ranges()).toEqual([
      [0, 2],
      [3, 7],
    ]);
  });

  it('이동은 그 테이블 구간의 x·y만 더럽힌다', () => {
    const rows = createRowData();
    rows.setRows(0, rect, [0, 0]);
    rows.setRows(1, rect, [0, 0, 0]);
    for (const f of [rows.x, rows.y, rows.w, rows.kind]) f.markClean();
    rows.translate(1, 5, -5);
    expect(rows.x.array[2]).toBe(15);
    expect(rows.y.array[2]).toBe(15 + HEADER_HEIGHT);
    expect(rows.x.dirty.ranges()).toEqual([[2, 5]]);
    expect(rows.y.dirty.ranges()).toEqual([[2, 5]]);
    expect(rows.w.dirty.empty).toBe(true);
    expect(rows.kind.dirty.empty).toBe(true);
  });

  it('빈 구간이 살아 있는 행보다 많으면 압축한다: 구간을 앞으로 모으고 전체를 다시 올린다', () => {
    const rows = createRowData();
    rows.setRows(0, rect, [0, 0, 0, 0]);
    rows.setRows(1, rect, [ROW_KIND_PK]);
    rows.remove(0);
    expect(rows.wasted).toBe(4);
    expect(rows.compactIfSparse()).toBe(true);
    expect(rows.rangeOf(1)).toEqual({ start: 0, length: 1, capacity: 1 });
    expect(rows.rangeOf(0)).toBeUndefined();
    expect(rows.count).toBe(1);
    expect(rows.wasted).toBe(0);
    expect(rows.kind.array[0]).toBe(ROW_KIND_PK);
    expect(rows.kind.reallocated).toBe(true);
    expect(rows.compactIfSparse()).toBe(false);
  });
});

describe('관계선 고정 구간', () => {
  it('관계마다 선분 5칸 고정 구간. 쓰지 않는 칸은 숨기고, 비식별은 점선 비트', () => {
    const edges = createEdgeData();
    const a = edges.add('r1');
    const b = edges.add('r2');
    expect([a, b]).toEqual([0, 1]);
    edges.write(
      b,
      [
        [0, 0, 10, 0],
        [10, 0, 10, 10],
      ],
      [0, 0, 10, 10],
      true,
    );
    const base = b * SEGMENTS_PER_EDGE;
    expect(edges.x1.array[base]).toBe(10);
    expect(edges.style.array[base]).toBe(EDGE_STYLE_DASHED);
    expect(isHidden(edges.style.array[base + 2] as number)).toBe(true);
    expect(isHidden(edges.style.array[base + 4] as number)).toBe(true);
    expect(edges.farStyle.array[b]).toBe(EDGE_STYLE_DASHED);
    expect(edges.x0.array.length).toBeGreaterThanOrEqual(2 * SEGMENTS_PER_EDGE);
    expect(edges.slots).toBe(2);
  });

  it('관계 하나를 다시 쓰면 그 관계의 5칸만 더러워진다', () => {
    const edges = createEdgeData();
    for (const id of ['r0', 'r1', 'r2']) edges.add(id);
    for (const f of edges.fields) f.markClean();
    edges.write(1, [[0, 0, 1, 0]], [0, 0, 1, 0], false);
    expect(edges.x0.dirty.ranges()).toEqual([[5, 10]]);
    expect(edges.farX0.dirty.ranges()).toEqual([[1, 2]]);
  });

  it('6개 이상의 선분은 받지 않는다', () => {
    const edges = createEdgeData();
    const s = edges.add('r');
    const six = Array.from({ length: 6 }, () => [0, 0, 1, 1] as const);
    expect(() => edges.write(s, six, [0, 0, 1, 1], false)).toThrow(RangeError);
  });

  it('지운 관계는 5칸과 멀리 선분을 모두 숨기고, 다음 추가가 그 칸을 다시 쓴다', () => {
    const edges = createEdgeData();
    edges.add('r1');
    edges.write(0, [[0, 0, 1, 0]], [0, 0, 1, 0], false);
    expect(edges.remove('r1')).toBe(0);
    for (let k = 0; k < SEGMENTS_PER_EDGE; k++) {
      expect(isHidden(edges.style.array[k] as number)).toBe(true);
    }
    expect(isHidden(edges.farStyle.array[0] as number)).toBe(true);
    expect(edges.slotOf('r1')).toBe(-1);
    expect(edges.add('r9')).toBe(0);
    expect(edges.remove('none')).toBe(-1);
  });

  it('직교 경로: 떨어져 있으면 부모 오른쪽 → 자식 왼쪽, 겹치거나 자기 참조면 오른쪽으로 돌아오는 ㄷ자. 모두 수평·수직', () => {
    const p = { x: 0, y: 0, w: 100, h: 50 };
    // 통로 x는 줄기 묶기(T-071 bundle.ts)가 정해 넘긴다
    const right = routeFacing(p, { x: 300, y: 0, w: 100, h: 50 }, 10, 40, 1, 125).segments;
    expect(right[0]?.slice(0, 2)).toEqual([100, 10]);
    expect(right[right.length - 1]?.slice(2)).toEqual([300, 40]);
    const left = routeFacing(p, { x: -300, y: 0, w: 100, h: 50 }, 10, 40, -1, -25).segments;
    expect(left[left.length - 1]?.slice(2)).toEqual([-200, 40]);
    const self = routeLoop(p, p, 10, 40, 1, 125).segments;
    for (const seg of [...right, ...left, ...self]) {
      expect(seg[0] === seg[2] || seg[1] === seg[3]).toBe(true);
    }
    expect(self.length).toBeLessThanOrEqual(SEGMENTS_PER_EDGE);
  });
});

describe('모델 → 행·관계선 데이터', () => {
  const rd = createRenderData(smallSchema);

  it('컬럼마다 행 하나, 종류는 PK=1·FK=2 (member.name은 자기 참조 FK). 마지막 PK 행에 PK 영역 끝 비트(8, T-069)', () => {
    const m = rd.rows.rangeOf(rd.tables.indexOf('member'));
    const o = rd.rows.rangeOf(rd.tables.indexOf('orders'));
    expect(m?.length).toBe(2);
    expect(o?.length).toBe(2);
    const kinds = (r: typeof m) =>
      Array.from(rd.rows.kind.array.subarray(r?.start ?? 0, (r?.start ?? 0) + (r?.length ?? 0)));
    // 마지막 행에는 테이블 끝 비트(16, T-083 — 아래 테두리를 행 구분선이 덮지 않게)
    expect(kinds(m)).toEqual([
      ROW_KIND_PK | ROW_KIND_PK_AREA_END,
      ROW_KIND_FK | ROW_KIND_TABLE_END,
    ]);
    expect(kinds(o)).toEqual([
      ROW_KIND_PK | ROW_KIND_PK_AREA_END,
      ROW_KIND_FK | ROW_KIND_TABLE_END,
    ]);
  });

  it('관계마다 고정 구간 하나: r1은 부모 도킹 행 세로 중심에서 나가 자식 도킹 행으로 들어간다', () => {
    const s = rd.edges.slotOf('r1') * SEGMENTS_PER_EDGE;
    const parentWidth = rd.tables.w.array[rd.tables.indexOf('member')] as number;
    expect(rd.edges.x0.array[s]).toBe(parentWidth);
    expect(rd.edges.y0.array[s]).toBe(HEADER_HEIGHT + ROW_HEIGHT / 2);
    expect(rd.edges.x1.array[s + 2]).toBe(400);
    expect(rd.edges.y1.array[s + 2]).toBe(100 + HEADER_HEIGHT + ROW_HEIGHT + ROW_HEIGHT / 2);
    // 점선 + 자식 끝 고리 안 비우기(IE zeroOrMany)
    expect(rd.edges.style.array[s]).toBe(EDGE_STYLE_DASHED | EDGE_GAP_TAIL_RING);
    expect(rd.edges.style.array[rd.edges.slotOf('self') * SEGMENTS_PER_EDGE]).toBe(
      EDGE_GAP_TAIL_RING,
    );
    expect(rd.relationshipsOfTable('member').sort()).toEqual(['r1', 'self']);
  });
});
