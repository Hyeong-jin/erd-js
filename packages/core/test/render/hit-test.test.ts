import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/index.js';
import { HEADER_HEIGHT, ROW_HEIGHT, createRenderData } from '../../src/render/render-data/index.js';
import { zoomForColumnPx } from '../../src/render/lod.js';
import { EDGE_HIT_TOLERANCE_PX, hitTest } from '../../src/render/spatial-index/hit-test.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { LAYER, LAYER_CROSSING_REL, layeringSchema } from '../support/layering-schema.js';
import { smallSchema } from '../support/render-schema.js';

// T-019 마우스 아래 요소 찾기 (design.md §5, REQ-ENG-004). 테이블은 공간 인덱스, 컬럼 행은 행 높이 계산,
// 관계선은 선분 보조 인덱스로 찾는다. 위에 그려지는 것이 먼저다(M9 T-091, D-24): 쌓기 순위가 가장 높은 테이블 → 그 안의 컬럼 행 →
// 테이블이 덮지 않은 곳의 관계선(모든 단계).

function setup(schema: Schema = smallSchema) {
  const data = createRenderData(schema);
  const index = createSpatialIndex(data);
  return { data, index };
}

describe('마우스 아래 요소 찾기', () => {
  it('헤더 위는 테이블, 본문 행 위는 그 행의 컬럼이다(행 = (y - 본문 시작) ÷ 행 높이)', () => {
    const { data, index } = setup();
    const r = data.tables.rect(data.tables.indexOf('orders'));
    expect(hitTest(index, r.x + 30, r.y + 5, 1)).toEqual({ kind: 'table', tableId: 'orders' });
    expect(hitTest(index, r.x + 30, r.y + HEADER_HEIGHT + 1, 1)).toEqual({
      kind: 'column',
      tableId: 'orders',
      columnId: 'orders.id',
    });
    expect(hitTest(index, r.x + 30, r.y + HEADER_HEIGHT + ROW_HEIGHT + 21, 1)).toEqual({
      kind: 'column',
      tableId: 'orders',
      columnId: 'orders.member_id',
    });
  });

  it('멀리 단계(행을 그리지 않음)에서는 테이블 안 어디를 짚어도 테이블이다(컬럼 행을 고르지 않음)', () => {
    const { data, index } = setup();
    const r = data.tables.rect(data.tables.indexOf('orders'));
    const far = zoomForColumnPx(4);
    for (const y of [r.y + 5, r.y + HEADER_HEIGHT + 1, r.y + HEADER_HEIGHT + ROW_HEIGHT + 21]) {
      expect(hitTest(index, r.x + 30, y, far)).toEqual({ kind: 'table', tableId: 'orders' });
    }
    // 중간 단계(행 막대를 그림)는 지금처럼 행의 컬럼
    expect(hitTest(index, r.x + 30, r.y + HEADER_HEIGHT + 1, zoomForColumnPx(5.5))).toEqual({
      kind: 'column',
      tableId: 'orders',
      columnId: 'orders.id',
    });
  });

  it('빈 곳은 null이고, 테이블 오른쪽·아래 경계 바로 바깥도 null이다', () => {
    const { data, index } = setup();
    expect(hitTest(index, -5_000, -5_000, 1)).toBeNull();
    const r = data.tables.rect(data.tables.indexOf('orders'));
    expect(hitTest(index, r.x + 30, r.y + r.h, 1)).toBeNull();
  });

  it('관계선에서 허용 거리(화면 4px) 안이면 관계를 돌려준다. 배율이 작으면 월드 허용 거리가 커진다', () => {
    const { data, index } = setup();
    const s = data.edges.slotOf('r1');
    const k = s * 5 + 1; // 세로 선분
    const x = data.edges.x0.array[k] as number;
    const y = ((data.edges.y0.array[k] as number) + (data.edges.y1.array[k] as number)) / 2;
    expect(EDGE_HIT_TOLERANCE_PX).toBe(4);
    expect(hitTest(index, x + 3.9, y, 1)).toEqual({ kind: 'relationship', relationshipId: 'r1' });
    expect(hitTest(index, x + 4.1, y, 1)?.kind).not.toBe('relationship');
    expect(hitTest(index, x + 7.9, y, 0.5)).toEqual({ kind: 'relationship', relationshipId: 'r1' });
  });

  it('겹친 테이블은 쌓기 순위가 가장 높은 테이블을 돌려준다(처음은 모델 순서라 나중 테이블)', () => {
    const overlap: Schema = {
      ...smallSchema,
      relationships: [],
      tables: [
        { id: 'a', physicalName: 'a', position: { x: 0, y: 0 }, columns: [] },
        { id: 'b', physicalName: 'b', position: { x: 10, y: 5 }, columns: [] },
      ],
    };
    const { index } = setup(overlap);
    expect(hitTest(index, 15, 10, 1)).toEqual({ kind: 'table', tableId: 'b' });
    expect(hitTest(index, 5, 2, 1)).toEqual({ kind: 'table', tableId: 'a' });
  });

  it('a를 올리면 겹친 점이 a다(칸 번호가 아니라 쌓기 순위, M9 T-091)', () => {
    const overlap: Schema = {
      ...smallSchema,
      relationships: [],
      tables: [
        { id: 'a', physicalName: 'a', position: { x: 0, y: 0 }, columns: [] },
        { id: 'b', physicalName: 'b', position: { x: 10, y: 5 }, columns: [] },
      ],
    };
    const { data, index } = setup(overlap);
    data.raiseTables(['a']);
    expect(hitTest(index, 15, 10, 1)).toEqual({ kind: 'table', tableId: 'a' });
    expect(hitTest(index, 15, 10, 0.1)).toEqual({ kind: 'table', tableId: 'a' });
  });

  it('테이블 사각형 안의 점은 그 아래 관계선이 있어도 테이블이다(가까이·중간·멀리 모두, M9 T-091)', () => {
    const { data, index } = setup(layeringSchema());
    const m = data.tables.rect(data.tables.indexOf(LAYER.M));
    const s = data.edges.slotOf(LAYER_CROSSING_REL);
    // 관계선이 M을 가로지르는 가로 선분의 y
    let y = NaN;
    for (let k = s * 5; k < s * 5 + 5; k++) {
      const y0 = data.edges.y0.array[k] as number;
      const x0 = data.edges.x0.array[k] as number;
      const x1 = data.edges.x1.array[k] as number;
      if (y0 === data.edges.y1.array[k] && Math.min(x0, x1) < m.x && Math.max(x0, x1) > m.x + m.w)
        y = y0;
    }
    expect(Number.isFinite(y)).toBe(true);
    for (const zoom of [1, 0.6, 0.3]) {
      const hit = hitTest(index, m.x + m.w / 2, y, zoom);
      expect(hit?.kind === 'table' || hit?.kind === 'column', `zoom ${zoom}`).toBe(true);
      expect(hit && 'tableId' in hit ? hit.tableId : null).toBe(LAYER.M);
    }
    // M 밖의 같은 선 위는 관계다
    expect(hitTest(index, m.x - 5, y, 1)).toEqual({
      kind: 'relationship',
      relationshipId: LAYER_CROSSING_REL,
    });
  });

  it('드래그 중 별도 목록의 테이블도 순위로 비교한다', () => {
    const overlap: Schema = {
      ...smallSchema,
      relationships: [],
      tables: [
        { id: 'a', physicalName: 'a', position: { x: 0, y: 0 }, columns: [] },
        { id: 'b', physicalName: 'b', position: { x: 300, y: 0 }, columns: [] },
      ],
    };
    const { data, index } = setup(overlap);
    index.tables.refresh();
    index.hold(true);
    // a(칸 0)를 끌어 b 위에 겹치게 두고 올린다: 칸 번호는 b가 크지만 a가 위
    data.raiseTables(['a']);
    data.moveTable(data.tables.indexOf('a'), 310, 5);
    expect(hitTest(index, 320, 10, 1)).toEqual({ kind: 'table', tableId: 'a' });
    index.hold(false);
  });

  it('멀리 단계에서는 중심 잇는 선분으로 관계선을 찾는다', () => {
    const { data, index } = setup();
    const s = data.edges.slotOf('r1');
    const x0 = data.edges.farX0.array[s] as number;
    const y0 = data.edges.farY0.array[s] as number;
    const x1 = data.edges.farX1.array[s] as number;
    const y1 = data.edges.farY1.array[s] as number;
    const zoom = 0.1; // 멀리 단계
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    expect(hitTest(index, mx, my, zoom)).toEqual({ kind: 'relationship', relationshipId: 'r1' });
  });

  it('움직인 테이블과 다시 그려진 관계선도 인덱스를 다시 만들지 않고 찾는다', () => {
    const { data, index } = setup();
    index.tables.refresh();
    index.edges.segments.refresh();
    const builds = index.tables.builds;
    const i = data.tables.indexOf('orders');
    data.moveTable(i, 3_000, 3_000);
    expect(hitTest(index, 3_010, 3_005, 1)).toEqual({ kind: 'table', tableId: 'orders' });
    const s = data.edges.slotOf('r1');
    const k = s * 5 + 2;
    const x = ((data.edges.x0.array[k] as number) + (data.edges.x1.array[k] as number)) / 2;
    const y = data.edges.y0.array[k] as number;
    expect(hitTest(index, x, y + 1, 1)).toEqual({ kind: 'relationship', relationshipId: 'r1' });
    expect(index.tables.builds).toBe(builds);
  });
});
