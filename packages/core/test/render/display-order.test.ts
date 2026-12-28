import { describe, expect, it } from 'vitest';
import { nameRectWorld } from '../../src/editor/api-overlay.js';
import { elementRect } from '../../src/interaction/element-rect.js';
import { innerCycle, tabMove } from '../../src/interaction/focus.js';
import { reorderCommand } from '../../src/interaction/reorder.js';
import { createStore } from '../../src/model/store.js';
import type { Table } from '../../src/model/types.js';
import {
  displayOrder,
  displayedColumns,
  pkAreaRows,
  reorderTarget,
} from '../../src/render/display-order.js';
import { computeLineage } from '../../src/render/lineage.js';
import {
  HEADER_HEIGHT,
  ROW_HEIGHT,
  createRenderData,
  type RenderData,
} from '../../src/render/render-data/index.js';
import {
  ROW_KIND_ACTIVE,
  ROW_KIND_FK,
  ROW_KIND_PK,
  ROW_KIND_PK_AREA_END,
  ROW_KIND_TABLE_END,
} from '../../src/render/render-data/rows.js';
import { hitTest } from '../../src/render/spatial-index/hit-test.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { estimateTextWidth } from '../../src/render/table-size.js';
import { deepDiff } from '../support/deep-diff.js';
import { Q_DISPLAY_ORDER, Q_MODEL_ORDER, notationSchema } from '../support/notation-schema.js';

// 표시 순서 (SPEC-ENGINE-001 T-069, design.md §3.3.1·§5·§6.1·§6.3·§11, AC-ENG-005 (4)).
// PK 컬럼을 위쪽 PK 영역에 모으는 표시 순서 목록 하나를 모든 경로가 쓴다. Q는 PK가 모델 순서 중간에 있다.

const tableQ = (): Table => notationSchema().tables.find((t) => t.id === 'Q') as Table;
const ids = (columns: readonly { id: string }[]) => columns.map((c) => c.id);

function setup(): { data: RenderData; q: number } {
  const data = createRenderData(notationSchema());
  return { data, q: data.tables.indexOf('Q') };
}

/** 표시 행 k의 세로 가운데(월드) */
const rowCenter = (data: RenderData, i: number, k: number): number =>
  data.tables.rect(i).y + HEADER_HEIGHT + k * ROW_HEIGHT + ROW_HEIGHT / 2;

describe('표시 순서 목록', () => {
  it('PK 컬럼(모델 순서) 다음 나머지(모델 순서): Q는 [주문번호, 순번, 상품번호, 수량]', () => {
    expect(ids(displayOrder(tableQ()))).toEqual([...Q_DISPLAY_ORDER]);
    expect(pkAreaRows(displayOrder(tableQ()))).toBe(2);
  });

  it('표시 순서는 모델 순서를 바꾸지 않는다(깊은 비교)', () => {
    const schema = notationSchema();
    const before = structuredClone(schema);
    const data = createRenderData(schema);
    displayOrder(tableQ());
    expect(ids(data.rowColumns(data.tables.indexOf('Q')))).toEqual([...Q_DISPLAY_ORDER]);
    expect(deepDiff(before, schema)).toEqual([]);
    expect(ids(schema.tables.find((t) => t.id === 'Q')?.columns ?? [])).toEqual([...Q_MODEL_ORDER]);
  });

  it('접으면 PK 영역만(표시 순서), PK가 없으면 모델 순서 그대로이고 PK 영역 행 수 0', () => {
    expect(ids(displayedColumns({ ...tableQ(), collapsed: true }))).toEqual([
      'Q.order_no',
      'Q.seq',
    ]);
    const log = notationSchema().tables.find((t) => t.id === 'log') as Table;
    expect(ids(displayedColumns(log))).toEqual(['log.message', 'log.at']);
    expect(pkAreaRows(displayedColumns(log))).toBe(0);
  });
});

describe('행 배경·PK 영역(행 파이프라인 입력)', () => {
  it('Q의 행 종류는 표시 순서이고, 마지막 PK 행에 PK 영역 끝 비트가 있다', () => {
    const { data, q } = setup();
    const range = data.rows.rangeOf(q);
    if (!range) throw new Error('no rows');
    const kinds = [...data.rows.kind.array.slice(range.start, range.start + range.length)];
    expect(kinds).toEqual([
      ROW_KIND_PK | ROW_KIND_FK,
      ROW_KIND_PK | ROW_KIND_PK_AREA_END,
      ROW_KIND_FK,
      // T-083: 테이블의 마지막 행(아래 테두리와 겹치는 행) 비트 — 행 파이프라인이 그 행 아래 테두리 띠를 덮지 않는다
      ROW_KIND_TABLE_END,
    ]);
  });

  it('모든 테이블의 마지막 보이는 행에만 테이블 끝 비트가 있다(접힌 테이블은 마지막 PK 행, AC-ENG-017 (6))', () => {
    const schema = notationSchema();
    const collapsed = {
      ...schema,
      tables: schema.tables.map((t) => (t.id === 'Q' ? { ...t, collapsed: true } : t)),
    };
    for (const s of [schema, collapsed]) {
      const data = createRenderData(s);
      for (let i = 0; i < data.tables.count; i++) {
        const range = data.rows.rangeOf(i);
        if (!range || range.length === 0) continue;
        const kinds = [...data.rows.kind.array.slice(range.start, range.start + range.length)];
        const ends = kinds.map((k) => (k & ROW_KIND_TABLE_END) !== 0);
        expect(ends, data.tables.idAt(i)).toEqual(kinds.map((_, j) => j === kinds.length - 1));
      }
    }
    const data = createRenderData(collapsed);
    const q = data.tables.indexOf('Q');
    const range = data.rows.rangeOf(q);
    if (!range) throw new Error('no rows');
    expect([...data.rows.kind.array.slice(range.start, range.start + range.length)]).toEqual([
      ROW_KIND_PK | ROW_KIND_FK,
      ROW_KIND_PK | ROW_KIND_PK_AREA_END | ROW_KIND_TABLE_END,
    ]);
  });

  it('PK 영역 바탕은 표시 행 0~1을 덮고, 구분선 y는 본문 시작 + 2 × 행 높이다. PK가 없는 테이블은 없음', () => {
    const { data, q } = setup();
    const r = data.tables.rect(q);
    expect(data.pkArea(q)).toEqual({
      x: r.x,
      y: r.y + HEADER_HEIGHT,
      w: r.w,
      h: 2 * ROW_HEIGHT,
      dividerY: r.y + HEADER_HEIGHT + 2 * ROW_HEIGHT,
    });
    expect(data.pkArea(data.tables.indexOf('log'))).toBeNull();
  });
});

describe('표시 순서를 쓰는 경로', () => {
  it('마우스 아래 요소: 표시 행 k의 세로 가운데를 짚으면 표시 순서 k번째 컬럼(네 행 모두)', () => {
    const { data, q } = setup();
    const index = createSpatialIndex(data);
    const r = data.tables.rect(q);
    Q_DISPLAY_ORDER.forEach((columnId, k) => {
      expect(hitTest(index, r.x + r.w / 2, rowCenter(data, q, k), 1)).toEqual({
        kind: 'column',
        tableId: 'Q',
        columnId,
      });
    });
  });

  it('요소 사각형(초점 링): 컬럼의 표시 행', () => {
    const { data, q } = setup();
    const r = data.tables.rect(q);
    Q_DISPLAY_ORDER.forEach((columnId, k) => {
      expect(elementRect(data, { kind: 'column', id: columnId, tableId: 'Q' })).toEqual({
        x: r.x,
        y: r.y + HEADER_HEIGHT + k * ROW_HEIGHT,
        w: r.w,
        h: ROW_HEIGHT,
      });
    });
  });

  it('테이블 안 Tab: 컬럼은 표시 순서(PK 영역 먼저), 그다음 관계(모델 순서)', () => {
    const schema = notationSchema();
    expect(innerCycle(schema, 'Q').map((e) => e.id)).toEqual([
      ...Q_DISPLAY_ORDER,
      'rel_orders_q',
      'rel_product_q',
    ]);
    const seq = { kind: 'column', id: 'Q.order_no', level: 'inner', tableId: 'Q' } as const;
    expect(tabMove(schema, [], seq, false)).toEqual({
      type: 'move',
      focus: { kind: 'column', id: 'Q.seq', level: 'inner', tableId: 'Q' },
    });
  });

  it('도킹 행: 관계선 끝은 자식 컬럼의 표시 행 세로 가운데에 붙는다', () => {
    const { data, q } = setup();
    const end = (relId: string) => data.edgeEnds(data.edges.slotOf(relId))?.child;
    expect(end('rel_orders_q')?.y).toBe(rowCenter(data, q, 0));
    // 상품번호는 모델 순서 1이지만 표시 행 2
    expect(end('rel_product_q')?.y).toBe(rowCenter(data, q, 2));
  });

  it('계보 조명 도킹 행: 강조 행 비트가 표시 행에 실린다', () => {
    const { data, q } = setup();
    data.setLineage(computeLineage(data.schema, [{ kind: 'table', id: 'product' }]));
    const range = data.rows.rangeOf(q);
    if (!range) throw new Error('no rows');
    const lit = [...data.rows.kind.array.slice(range.start, range.start + range.length)].map(
      (k) => (k & ROW_KIND_ACTIVE) !== 0,
    );
    expect(lit).toEqual([false, false, true, false]);
  });

  it('getNameRect: 컬럼 이름 사각형의 세로 가운데가 표시 행 가운데', () => {
    const { data, q } = setup();
    Q_DISPLAY_ORDER.forEach((columnId, k) => {
      const rect = nameRectWorld(data, estimateTextWidth, 1, columnId);
      if (!rect) throw new Error(`no rect for ${columnId}`);
      expect(rect.y + rect.h / 2).toBeCloseTo(rowCenter(data, q, k), 6);
    });
  });
});

describe('컬럼 순서 드래그: 표시 → 모델 순서 변환, 영역 안으로 제한(design.md §6.1)', () => {
  it('나머지 영역의 수량을 맨 위(표시 행 0)로 끌면 나머지 영역 첫 자리(표시 행 2)로 제한, 상품번호 앞(모델 1)', () => {
    expect(reorderTarget(tableQ(), 'Q.qty', 0)).toEqual({ from: 3, to: 2, modelIndex: 1 });
  });

  it('PK 영역의 순번을 표시 행 0으로 끌면 주문번호 앞(모델 0)', () => {
    expect(reorderTarget(tableQ(), 'Q.seq', 0)).toEqual({ from: 1, to: 0, modelIndex: 0 });
  });

  it('PK 영역의 주문번호를 맨 아래로 끌면 PK 영역 끝(표시 행 1)으로 제한, 영역의 마지막 컬럼(순번) 뒤', () => {
    // 끄는 컬럼을 뺀 모델 순서 [상품번호, 순번, 수량]에서 순번 뒤 = 2
    expect(reorderTarget(tableQ(), 'Q.order_no', 3)).toEqual({ from: 0, to: 1, modelIndex: 2 });
  });

  it('같은 자리(제한한 결과가 같은 자리 포함)와 없는 컬럼은 null', () => {
    expect(reorderTarget(tableQ(), 'Q.seq', 1)).toBeNull();
    expect(reorderTarget(tableQ(), 'Q.seq', 3)).toBeNull();
    expect(reorderTarget(tableQ(), 'Q.qty', 3)).toBeNull();
    expect(reorderTarget(tableQ(), 'Q.gone', 0)).toBeNull();
  });

  it('명령을 실행하면 표시 순서가 기대대로 바뀌고 PK 영역은 그대로이며, 실행 취소 한 번으로 돌아온다', () => {
    const store = createStore(notationSchema());
    const target = { kind: 'column', tableId: 'Q', columnId: 'Q.qty', zone: 'handle' } as const;
    const command = reorderCommand(store.getSchema(), target, 0);
    expect(command).toEqual({ type: 'moveColumn', tableId: 'Q', columnId: 'Q.qty', index: 1 });
    if (!command) throw new Error('expected a command');
    expect(store.execute(command).ok).toBe(true);
    const q = () => store.getSchema().tables.find((t) => t.id === 'Q') as Table;
    expect(ids(displayOrder(q()))).toEqual(['Q.order_no', 'Q.seq', 'Q.qty', 'Q.product_no']);
    store.undo();
    expect(ids(q().columns)).toEqual([...Q_MODEL_ORDER]);
  });
});
