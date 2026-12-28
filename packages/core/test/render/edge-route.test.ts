import { describe, expect, it } from 'vitest';
import { facingSide, loopSide, routeFacing, routeLoop } from '../../src/render/edges/route.js';
import { HEADER_HEIGHT, ROW_HEIGHT, createRenderData } from '../../src/render/render-data/index.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { displayOrder } from '../../src/render/display-order.js';
import { edgeSchema } from '../support/edge-schema.js';

// T-024 관계선 직교 경로 한 개의 기하 (design.md §3.4, design-direction.md §6·§7, REQ-ENG-008·007).
// 끝점은 테이블 왼쪽·오른쪽 끝, y는 도킹 행 세로 중심. 마주 보면 ㅡ자(같은 높이) 또는 가로-세로-가로, 가로로 겹치거나 자기 참조면 ㄷ자.
// T-071부터 세로 통로 x는 줄기 묶기(bundle.ts, test/render/edge-bundle.test.ts)가 정하고, 같은 행 1px 비켜 그리기는 없앴다.

const rect = (x: number, y: number, w = 100, h = 100) => ({ x, y, w, h });

const isOrthogonal = (s: readonly number[]): boolean => s[0] === s[2] || s[1] === s[3];

describe('직교 경로 모양', () => {
  it('마주 보기 판정: 가로 범위가 떨어져 있거나 맞닿으면 자식 쪽 방향, 겹치면 null', () => {
    expect(facingSide(rect(0, 0), rect(300, 0))).toBe(1);
    expect(facingSide(rect(0, 0), rect(100, 0))).toBe(1);
    expect(facingSide(rect(300, 0), rect(0, 0))).toBe(-1);
    expect(facingSide(rect(0, 0), rect(50, 300))).toBeNull();
  });

  it('높이가 같으면 한 줄(ㅡ자): 부모 오른쪽 → 자식 왼쪽', () => {
    const r = routeFacing(rect(0, 0), rect(300, 0), 50, 50, 1, 125);
    expect(r.segments).toEqual([[100, 50, 300, 50]]);
    expect([r.parentSide, r.childSide]).toEqual([1, -1]);
  });

  it('높이가 다르면 가로-세로-가로, 세로는 주어진 통로 x', () => {
    const r = routeFacing(rect(0, 0), rect(300, 200), 50, 260, 1, 133);
    expect(r.segments).toEqual([
      [100, 50, 133, 50],
      [133, 50, 133, 260],
      [133, 260, 300, 260],
    ]);
  });

  it('자식이 왼쪽에 있으면 부모 왼쪽 → 자식 오른쪽', () => {
    const r = routeFacing(rect(500, 0), rect(0, 300), 40, 330, -1, 475);
    expect(r.segments[0]).toEqual([500, 40, 475, 40]);
    expect(r.segments.at(-1)).toEqual([475, 330, 100, 330]);
    expect([r.parentSide, r.childSide]).toEqual([-1, 1]);
  });

  it('ㄷ자: 바깥으로 도는 길이가 짧은 쪽(같으면 오른쪽)으로 나가 통로 x에서 돌아온다', () => {
    expect(loopSide(rect(0, 0, 200), rect(50, 300, 200))).toBe(1);
    expect(loopSide(rect(100, 0, 200), rect(0, 300, 150))).toBe(-1);
    expect(loopSide(rect(0, 0), rect(0, 300))).toBe(1);
    const r = routeLoop(rect(0, 0, 200), rect(50, 300, 200), 40, 340, 1, 275);
    expect(r.segments).toEqual([
      [200, 40, 275, 40],
      [275, 40, 275, 340],
      [275, 340, 250, 340],
    ]);
    expect([r.parentSide, r.childSide]).toEqual([1, 1]);
  });

  it('길이 0 선분은 빼고, 선분은 5개 이하이며 모두 수평 또는 수직이다', () => {
    const cases = [
      routeFacing(rect(0, 0), rect(100, 0), 30, 90, 1, 100),
      routeFacing(rect(0, 0), rect(300, 0), 30, 90, 1, 125),
      routeLoop(rect(0, 0), rect(0, 0), 30, 30, 1, 125),
    ];
    for (const r of cases) {
      expect(r.segments.length).toBeGreaterThan(0);
      expect(r.segments.length).toBeLessThanOrEqual(5);
      for (const s of r.segments) {
        expect(isOrthogonal(s)).toBe(true);
        expect(s[0] !== s[2] || s[1] !== s[3]).toBe(true);
      }
    }
  });
});

describe('렌더링 데이터의 관계선(AC-ENG-008 기하)', () => {
  const data = createRenderData(edgeSchema);
  const segmentsOf = (id: string): number[][] => {
    const s = data.edges.slotOf(id);
    const out: number[][] = [];
    for (let k = s * 5; k < s * 5 + 5; k++) {
      if (isHidden(data.edges.style.array[k] as number)) continue;
      out.push([
        data.edges.x0.array[k] as number,
        data.edges.y0.array[k] as number,
        data.edges.x1.array[k] as number,
        data.edges.y1.array[k] as number,
      ]);
    }
    return out;
  };
  const rowCenter = (tableId: string, columnId: string): number => {
    const i = data.tables.indexOf(tableId);
    const table = data.tableAt(i);
    const row = table ? displayOrder(table).findIndex((c) => c.id === columnId) : -1;
    return data.tables.rect(i).y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2;
  };

  it('같은 컬럼에 붙은 관계들도 비켜 그리지 않고 정확히 행 세로 중심에 붙는다(T-071)', () => {
    const ids = edgeSchema.relationships
      .filter((r) => r.parentTableId === 'member' && r.parentColumnIds[0] === 'member.id')
      .map((r) => r.id);
    expect(ids.length).toBeGreaterThan(1);
    for (const id of ids) {
      expect(segmentsOf(id)[0]?.[1]).toBe(rowCenter('member', 'member.id'));
      expect(data.edgeEnds(data.edges.slotOf(id))?.parent.y).toBe(rowCenter('member', 'member.id'));
    }
  });

  it('복합 FK는 첫 컬럼 행에 붙는다', () => {
    expect(segmentsOf('rel_composite').at(-1)?.[3]).toBe(
      rowCenter('order_item', 'order_item.order_id'),
    );
  });

  it('식별 관계는 실선, 비식별 관계는 점선 모양 비트', () => {
    const style = (id: string): number =>
      data.edges.style.array[data.edges.slotOf(id) * 5] as number;
    expect(style('rel_identifying') & 1).toBe(0);
    expect(style('rel_non_identifying') & 1).toBe(1);
  });

  it('테이블을 옮기면 그 테이블에 연결된 관계 칸만 다시 계산한다', () => {
    const d = createRenderData(edgeSchema);
    d.edges.drainChanged(() => undefined);
    const i = d.tables.indexOf('orders');
    const r = d.tables.rect(i);
    d.moveTable(i, r.x + 30, r.y + 10);
    const changed: string[] = [];
    d.edges.drainChanged((s) => changed.push(d.edges.idAt(s) as string));
    expect(changed.sort()).toEqual(d.relationshipsOfTable('orders').sort());
  });
});
