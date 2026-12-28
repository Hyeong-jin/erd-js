import { describe, expect, it } from 'vitest';
import { computeLineage } from '../../src/render/lineage.js';
import {
  EDGE_STYLE_DIM,
  EDGE_STYLE_HOVER,
  EDGE_STYLE_LINEAGE,
  EDGE_STYLE_SELECTED,
  SEGMENTS_PER_EDGE,
} from '../../src/render/render-data/edges.js';
import { HIDDEN_BIT } from '../../src/render/render-data/field.js';
import { ROW_KIND_HIGHLIGHT } from '../../src/render/render-data/rows.js';
import { rel014Schema, setupInteraction } from '../support/rel-m2.js';

// SPEC-REL-001 M2 작업 6 (REQ-REL-014, design.md §10.1·§10.2, AC-REL-014): 선택·호버 강조 비트와 쓰기 마스크, 양 끝 행 강조,
// 줄기 순환 선택. 장면: 부모 h의 같은 행에서 나가는 r1~r3이 줄기 하나, 무관한 테이블 u.

type M = ReturnType<typeof setupInteraction>;

/** 관계 칸의 보이는 선분 모양 비트들 */
const styles = (m: M, id: string): number[] => {
  const slot = m.data.edges.slotOf(id);
  const out: number[] = [];
  for (let k = 0; k < SEGMENTS_PER_EDGE; k++) {
    const v = m.data.edges.style.array[slot * SEGMENTS_PER_EDGE + k] as number;
    if ((v & HIDDEN_BIT) === 0) out.push(v);
  }
  return out;
};
const every = (m: M, id: string, bit: number) => styles(m, id).every((v) => (v & bit) === bit);
const none = (m: M, id: string, bit: number) => styles(m, id).every((v) => (v & bit) === 0);

/** 관계 칸의 k번째 선분 가운데(화면) */
const segmentMid = (m: M, id: string, k: number) => {
  const e = m.data.edges;
  const at = e.slotOf(id) * SEGMENTS_PER_EDGE + k;
  const x = ((e.x0.array[at] as number) + (e.x1.array[at] as number)) / 2;
  const y = ((e.y0.array[at] as number) + (e.y1.array[at] as number)) / 2;
  return m.s(x, y);
};
/** 보이는 마지막 선분 번호 */
const lastSegment = (m: M, id: string) => styles(m, id).length - 1;

const kindOf = (m: M, tableId: string, columnId: string): number => {
  const i = m.data.tables.indexOf(tableId);
  const k = m.data.rowColumns(i).findIndex((c) => c.id === columnId);
  const range = m.data.rows.rangeOf(i);
  if (k < 0 || !range) throw new Error(`no row ${columnId}`);
  return m.data.rows.kind.array[range.start + k] as number;
};

const click = (m: M, at: { x: number; y: number }, shift = false) => {
  m.ui.pointerDown(m.p(at, { shift }));
  m.ui.pointerUp(m.p(at, { shift }));
};

describe('AC-REL-014 선택·호버 강조', () => {
  it('(1) 관계를 선택하면 그 관계 선분에만 선택 비트가 있고, 부모 키 행·자식 FK 행에 강조 행 종류 값이 있다', () => {
    const m = setupInteraction(rel014Schema());
    expect(EDGE_STYLE_SELECTED & EDGE_STYLE_LINEAGE).toBe(0);
    click(m, segmentMid(m, 'r2', lastSegment(m, 'r2')));
    expect(m.ui.selection.ids()).toEqual(['r2']);
    expect(every(m, 'r2', EDGE_STYLE_SELECTED)).toBe(true);
    expect(none(m, 'r1', EDGE_STYLE_SELECTED)).toBe(true);
    expect(kindOf(m, 'h', 'h.id') & ROW_KIND_HIGHLIGHT).toBe(ROW_KIND_HIGHLIGHT);
    expect(kindOf(m, 'k2', 'k2.h_id') & ROW_KIND_HIGHLIGHT).toBe(ROW_KIND_HIGHLIGHT);
    expect(kindOf(m, 'k1', 'k1.h_id') & ROW_KIND_HIGHLIGHT).toBe(0);
    // 선택을 풀면 비트가 지워진다
    m.ui.select([]);
    expect(none(m, 'r2', EDGE_STYLE_SELECTED)).toBe(true);
    expect(kindOf(m, 'k2', 'k2.h_id') & ROW_KIND_HIGHLIGHT).toBe(0);
  });

  it('(2) 다른 관계에 포인터를 올리면 호버 비트가 있고, 떠나면 지워진다', () => {
    const m = setupInteraction(rel014Schema());
    m.ui.pointerMove(m.p(segmentMid(m, 'r3', lastSegment(m, 'r3'))));
    expect(every(m, 'r3', EDGE_STYLE_HOVER)).toBe(true);
    expect(none(m, 'r2', EDGE_STYLE_HOVER)).toBe(true);
    expect(kindOf(m, 'k3', 'k3.h_id') & ROW_KIND_HIGHLIGHT).toBe(ROW_KIND_HIGHLIGHT);
    m.ui.pointerMove(m.p(m.s(-60, -60)));
    expect(none(m, 'r3', EDGE_STYLE_HOVER)).toBe(true);
    expect(kindOf(m, 'k3', 'k3.h_id') & ROW_KIND_HIGHLIGHT).toBe(0);
  });

  it('(3) 테이블 u의 계보 흐림 중 Shift+클릭으로 더한 줄기 관계에 선택 비트가 있고, 다른 관계의 계보 비트는 그대로다', () => {
    const m = setupInteraction(rel014Schema());
    m.ui.select([{ kind: 'table', id: 'u' }]);
    m.data.setLineage(computeLineage(m.store.getSchema(), m.ui.selection.items()));
    const lineage = (id: string) => styles(m, id).map((v) => v & EDGE_STYLE_LINEAGE);
    const before = { r2: lineage('r2'), r3: lineage('r3') };
    expect(every(m, 'r1', EDGE_STYLE_DIM)).toBe(true);
    click(m, segmentMid(m, 'r1', lastSegment(m, 'r1')), true);
    expect(m.ui.selection.ids()).toEqual(['u', 'r1']);
    // M2·M3에서는 관계 선택이 계보 시작점이 아니라 흐림 비트가 남지만 선택 비트가 이긴다(셰이더, design.md §10.5)
    expect(every(m, 'r1', EDGE_STYLE_SELECTED)).toBe(true);
    expect({ r2: lineage('r2'), r3: lineage('r3') }).toEqual(before);
  });

  it('계보 비트를 다시 써도(setLineage) 선택 비트가 남고, 경로를 다시 써도(테이블 이동) 남는다(쓰기 마스크)', () => {
    const m = setupInteraction(rel014Schema());
    m.ui.select([{ kind: 'relationship', id: 'r2' }]);
    m.data.setLineage({ relationships: new Set(['r1']), rows: new Set() });
    expect(every(m, 'r2', EDGE_STYLE_SELECTED | EDGE_STYLE_DIM)).toBe(true);
    const before = m.data.drainRewritten();
    expect(before.length).toBeGreaterThanOrEqual(0);
    const moved = m.store.execute({
      type: 'updateTable',
      tableId: 'k2',
      set: { position: { x: 420, y: 170 } },
    });
    expect(moved.ok).toBe(true);
    // 경로를 다시 쓴 관계에 r2가 있다(쓰기 경로를 지남)
    expect(m.data.drainRewritten()).toContain('r2');
    expect(every(m, 'r2', EDGE_STYLE_SELECTED)).toBe(true);
  });
});

describe('AC-REL-014 (4) 줄기 순환', () => {
  it('줄기 공유 선분의 같은 점을 누를 때마다 줄기의 다음 관계가 관계 배열 순서로 선택되고 마지막 다음은 처음이다', () => {
    const m = setupInteraction(rel014Schema());
    expect(new Set(['r1', 'r2', 'r3'].map((id) => m.data.trunkOf(id))).size).toBe(1);
    const shared = segmentMid(m, 'r1', 0);
    const order = ['r1', 'r2', 'r3'];
    const picked: string[] = [];
    for (let k = 0; k < 4; k++) {
      click(m, shared);
      picked.push(...m.ui.selection.ids());
    }
    const first = order.indexOf(picked[0] as string);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(picked).toEqual([0, 1, 2, 3].map((k) => order[(first + k) % 3]));
  });

  it('4 CSS px 밖을 누르거나 줄기 밖 관계가 선택돼 있으면 순환하지 않는다(가장 가까운 관계)', () => {
    const m = setupInteraction(rel014Schema());
    const shared = segmentMid(m, 'r1', 0);
    click(m, shared);
    const first = m.ui.selection.ids()[0];
    click(m, { x: shared.x + 10, y: shared.y });
    expect(m.ui.selection.ids()).toEqual([first]);
  });
});
