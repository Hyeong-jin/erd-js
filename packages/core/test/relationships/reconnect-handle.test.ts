// SPEC-REL-001 M3 작업 3 — 재연결 손잡이 (REQ-REL-015·019, design.md §9.2·§9.4, AC-REL-015, AC-REL-019 재연결 부분).
// 선택된 관계 하나의 양 끝 기호 바깥(옆면에서 끝 기호 끝 거리 + 4)에 손잡이(판정 24×24 CSS px)를 두고, 테이블·행 판정보다 먼저 본다.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.
import { describe, expect, it } from 'vitest';
import { endDistance } from '../../src/render/notation.js';
import { ROW_KIND_DROP_NO, ROW_KIND_DROP_OK } from '../../src/render/render-data/rows.js';
import { ownedColumnIds } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { setupInteraction } from '../support/rel-m2.js';
import { rel015Schema } from '../support/rel-m3.js';

type M = ReturnType<typeof setupInteraction>;

const selectR = (m: M): void => m.ui.select([{ kind: 'relationship', id: 'r' }]);

/** 손잡이 판정 사각형 가운데의 화면 좌표 */
const handleCenter = (m: M, end: 'parent' | 'child') => {
  const h = m.ui.reconnectHandles().find((x) => x.end === end);
  if (!h) throw new Error(`no ${end} handle`);
  return m.s(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
};

/** 손잡이를 누르고 문턱을 넘긴 뒤 points를 지나 마지막 점에서 놓는다 */
const dragHandle = (m: M, end: 'parent' | 'child', points: { x: number; y: number }[]) => {
  const start = handleCenter(m, end);
  m.ui.pointerDown(m.p(start));
  m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
  for (const pt of points) m.ui.pointerMove(m.p(pt));
  m.ui.pointerUp(m.p(points[points.length - 1] ?? start));
};

const rel = (m: M) => m.store.getSchema().relationships.find((r) => r.id === 'r');

const kindOf = (m: M, tableId: string, columnId: string): number => {
  const i = m.data.tables.indexOf(tableId);
  const k = m.data.rowColumns(i).findIndex((c) => c.id === columnId);
  const range = m.data.rows.rangeOf(i);
  if (k < 0 || !range) throw new Error(`no row ${columnId}`);
  return m.data.rows.kind.array[range.start + k] as number;
};

describe('AC-REL-015 재연결 손잡이의 자리와 조건', () => {
  it('관계 하나를 선택하면 양 끝 기호 바깥(끝 거리 + 4)에 24×24 CSS px 손잡이가 둘 있다', () => {
    const m = setupInteraction(rel015Schema());
    expect(m.ui.reconnectHandles()).toEqual([]);
    selectR(m);
    const handles = m.ui.reconnectHandles();
    expect(handles.map((h) => h.end).sort()).toEqual(['child', 'parent']);
    const ends = m.data.edgeEnds(m.data.edges.slotOf('r'));
    if (!ends) throw new Error('no ends');
    for (const h of handles) {
      expect([h.rect.w, h.rect.h]).toEqual([24, 24]);
      const end = ends[h.end];
      const card = h.end === 'parent' ? 'one' : 'zeroOrMany';
      const d = endDistance('ie', h.end, card) + 4;
      expect(h.rect.x + 12).toBeCloseTo(end.x + end.side * d, 6);
      expect(h.rect.y + 12).toBeCloseTo(end.y, 6);
    }
  });

  it('관계 둘 이상 선택, 중간 단계, 읽기 전용에서는 손잡이가 없다', () => {
    const m = setupInteraction(rel015Schema());
    m.ui.select([
      { kind: 'relationship', id: 'r' },
      { kind: 'table', id: 'g' },
    ]);
    expect(m.ui.reconnectHandles()).toEqual([]);
    const mid = setupInteraction(rel015Schema(), {}, { x: -100, y: -100, zoom: 0.45 });
    selectR(mid);
    expect(mid.ui.reconnectHandles()).toEqual([]);
    const ro = setupInteraction(rel015Schema(), { readOnly: true });
    selectR(ro);
    expect(ro.ui.reconnectHandles()).toEqual([]);
  });

  it('손잡이는 테이블 판정보다 먼저다: 손잡이 자리를 테이블이 덮어도 누르면 재연결 드래그다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const h = m.ui.reconnectHandles().find((x) => x.end === 'child');
    if (!h) throw new Error('no handle');
    // g를 손잡이 자리 위로 옮긴다(테이블 사각형이 손잡이 판정 영역을 덮는다)
    m.store.execute({
      type: 'updateTable',
      tableId: 'g',
      set: { position: { x: h.rect.x - 20, y: h.rect.y - 10 } },
    });
    const at = handleCenter(m, 'child');
    m.ui.pointerDown(m.p(at));
    expect(m.ui.state.mode).toBe('connecting');
    if (m.ui.state.mode === 'connecting') {
      expect(m.ui.state.target).toMatchObject({
        kind: 'reconnect',
        relationshipId: 'r',
        end: 'child',
        under: { kind: 'table', tableId: 'g' },
      });
    }
    m.ui.cancel();
  });
});

describe('AC-REL-015 재연결 손잡이 놓기 (REQ-REL-015)', () => {
  it('(1) 자식 끝 손잡이를 c2 헤더에 놓으면 자식 끝 재연결 하나(규칙: 새 소유 c2.p1_id), 새 관계를 만들지 않는다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const before = m.store.getSchema();
    dragHandle(m, 'child', [m.headerPoint('c2')]);
    const r = rel(m);
    expect([r?.childTableId, r?.childColumnIds]).toEqual(['c2', ['c2.p1_id']]);
    expect(r && ownedColumnIds(r)).toEqual(['c2.p1_id']);
    expect(m.relationships().map((x) => x.id)).toEqual(['r']);
    m.store.undo();
    expect(deepDiff(m.store.getSchema(), before)).toEqual([]);
  });

  it('(2) 자식 끝 손잡이를 c2.ref 행에 놓으면 columnIds [c2.ref]로 자식 컬럼이 c2.ref(연결)다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    dragHandle(m, 'child', [m.rowPoint('c2', 1, 40)]);
    const r = rel(m);
    expect([r?.childTableId, r?.childColumnIds]).toEqual(['c2', ['c2.ref']]);
    expect(r && ownedColumnIds(r)).toEqual([]);
    expect(m.columnsOf('c2')).toEqual(['c2.cid', 'c2.ref', 'c2.label']);
  });

  it('(3) c2.label 행 위에서는 놓을 수 없음 표시와 타입 다름 이유가 보이고, 놓으면 명령이 없다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const before = m.json();
    const start = handleCenter(m, 'child');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
    m.ui.pointerMove(m.p(m.rowPoint('c2', 2, 40)));
    expect(kindOf(m, 'c2', 'c2.label') & ROW_KIND_DROP_NO).toBe(ROW_KIND_DROP_NO);
    expect(kindOf(m, 'c2', 'c2.ref') & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    expect(m.ui.connectDrop?.rejection).toMatch(/differs in type/);
    expect(m.rejections.at(-1)?.message).toMatch(/differs in type/);
    m.ui.pointerUp(m.p(m.rowPoint('c2', 2, 40)));
    expect(m.json()).toBe(before);
  });

  it('(4) 부모 끝 손잡이를 p3.x 행에 놓으면 부모 끝 재연결(새 부모 PK p3.id), p3.x는 쓰이지 않는다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const before = m.store.getSchema();
    dragHandle(m, 'parent', [m.rowPoint('p3', 1, 40)]);
    const r = rel(m);
    expect([r?.parentTableId, r?.parentColumnIds]).toEqual(['p3', ['p3.id']]);
    expect(r?.childColumnIds).toEqual(['c.id']);
    m.store.undo();
    expect(deepDiff(m.store.getSchema(), before)).toEqual([]);
  });

  it('부모 끝을 끄는 동안 PK가 없는 테이블은 행 전체가 놓을 수 없음이고 놓아도 명령이 없다', () => {
    const m = setupInteraction(rel015Schema());
    m.store.execute({
      type: 'addTable',
      table: {
        id: 'np',
        physicalName: 'np',
        position: { x: 400, y: 600 },
        columns: [
          { id: 'np.x', physicalName: 'x', dataType: 'INT', nullable: true, primaryKey: false },
        ],
      },
    });
    selectR(m);
    const before = m.json();
    const start = handleCenter(m, 'parent');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
    m.ui.pointerMove(m.p(m.rowPoint('np', 0, 40)));
    expect(kindOf(m, 'np', 'np.x') & ROW_KIND_DROP_NO).toBe(ROW_KIND_DROP_NO);
    expect(m.ui.connectDrop?.rejection).toMatch(/no primary key/);
    m.ui.pointerUp(m.p(m.rowPoint('np', 0, 40)));
    expect(m.json()).toBe(before);
  });

  it('손잡이를 끌지 않고 놓으면 아래 요소의 클릭과 같다(빈 곳이면 그 관계 선택 그대로, 명령 없음)', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const before = m.json();
    const at = handleCenter(m, 'child');
    m.ui.pointerDown(m.p(at));
    m.ui.pointerUp(m.p({ x: at.x + 1, y: at.y }));
    expect(m.ui.selection.ids()).toEqual(['r']);
    expect(m.json()).toBe(before);
  });

  it('(5) 선택을 풀면 손잡이가 없어 같은 자리를 눌러도 재연결 드래그가 아니다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const at = handleCenter(m, 'child');
    m.ui.select([]);
    m.ui.pointerDown(m.p(at));
    expect(m.ui.state.mode === 'connecting' && m.ui.state.target.kind === 'reconnect').toBe(false);
    m.ui.cancel();
  });

  it('AC-REL-019 읽기 전용: 손잡이 자리를 끌어도 재연결 명령이 없다', () => {
    const m = setupInteraction(rel015Schema(), { readOnly: true });
    const live = setupInteraction(rel015Schema());
    selectR(live);
    const at = handleCenter(live, 'child');
    selectR(m);
    const before = m.json();
    m.ui.pointerDown(m.p(at));
    m.ui.pointerMove(m.p({ x: at.x + 40, y: at.y + 40 }));
    m.ui.pointerUp(m.p(m.headerPoint('c2')));
    expect(m.json()).toBe(before);
    expect(m.ui.overlay(1).length).toBe(0);
  });

  it('손잡이 표시는 8 화면 px 정사각형 둘이다(연결 손잡이와 같은 모양). M4: ㄷ자 관계 r은 통로 손잡이 표시가 하나 더 있다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    m.ui.pointerLeave();
    const dots = m.ui.overlay(1).filter((o) => o.w === 8 && o.h === 8);
    expect(m.ui.reconnectHandles()).toHaveLength(2);
    expect(m.ui.laneHandles()).toHaveLength(1);
    expect(dots).toHaveLength(3);
  });
});

describe('REQ-REL-012 재연결 미리보기', () => {
  it('자식 끝을 끌면 미리보기가 부모 끝(고정)에서 시작하고, 부모 끝을 끌면 자식 끝(고정)에서 끝난다', () => {
    const m = setupInteraction(rel015Schema());
    selectR(m);
    const ends = m.data.edgeEnds(m.data.edges.slotOf('r'));
    if (!ends) throw new Error('no ends');
    const start = handleCenter(m, 'child');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
    m.ui.pointerMove(m.p(m.rowPoint('c2', 1, 40)));
    const child = m.ui.connectPreview?.segments ?? [];
    expect(child.length).toBeGreaterThan(0);
    expect(child[0]?.[1]).toBeCloseTo(ends.parent.y, 6);
    m.ui.cancel();
    expect(m.ui.connectPreview).toBeNull();
    selectR(m);
    const top = handleCenter(m, 'parent');
    m.ui.pointerDown(m.p(top));
    m.ui.pointerMove(m.p({ x: top.x + 40, y: top.y + 40 }));
    m.ui.pointerMove(m.p(m.rowPoint('p3', 0, 40)));
    const parent = m.ui.connectPreview?.segments ?? [];
    const last = parent[parent.length - 1];
    expect(last?.[3]).toBeCloseTo(ends.child.y, 6);
    m.ui.cancel();
  });
});
