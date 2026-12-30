// SPEC-REL-001 M2 시험 도우미: 장면(acceptance.md S0, AC-REL-013·014)과 DOM 없는 상호작용 묶음.
// 단위 시험과 브라우저 시험 페이지(e2e/support/harness-entry.ts)가 같은 장면을 쓴다.
import {
  createInteraction,
  type ContextMenuRequest,
  type ControllerOptions,
  type PointerInput,
} from '../../src/interaction/controller.js';
import type { FocusValue } from '../../src/interaction/focus.js';
import type { RejectionAnchor } from '../../src/interaction/rejection.js';
import { createStore } from '../../src/model/store.js';
import type { Column, Relationship, Schema, Table, Viewport } from '../../src/model/types.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { columnRows } from './column-rows.js';

const col = (
  tableId: string,
  name: string,
  dataType: string,
  primaryKey: boolean,
  nullable = !primaryKey,
): Column => ({ id: `${tableId}.${name}`, physicalName: name, dataType, nullable, primaryKey });

const table = (
  id: string,
  x: number,
  y: number,
  columns: Column[],
  extra: Partial<Table> = {},
): Table => ({ id, physicalName: id, position: { x, y }, columns, ...extra });

/** 표준 장면 S0(acceptance.md 공통 조건): p1(id PK), p2(id PK), c(cid PK, id NOT NULL), g(gid PK). 관계 없음 */
export function s0Schema(): Schema {
  return {
    version: 1,
    tables: [
      table('p1', 0, 0, [col('p1', 'id', 'INT', true)]),
      table('p2', 400, 0, [col('p2', 'id', 'INT', true)]),
      table('c', 0, 300, [col('c', 'cid', 'INT', true), col('c', 'id', 'INT', false, false)]),
      table('g', 400, 300, [col('g', 'gid', 'INT', true)]),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/**
 * AC-REL-013 장면: p1, cp(a, b PK), t(tid PK, name), 접힌 cz(zid PK), c(cid PK, id NOT NULL, memo)와 그 위에 겹친 cover(k PK, v).
 * cover는 c보다 뒤(위 층)이고 c의 memo 행(세 번째 행)을 덮는다: cover의 v 행(두 번째 행) 세로 중심이 c.memo 행 세로 중심과 같다
 */
export function rel013Schema(): Schema {
  // c.memo 행 중심 = 300 + 헤더 + 2.5 행, cover.v 행 중심 = coverY + 헤더 + 1.5 행 → coverY = 300 + 행 높이
  const coverY = 300 + ROW_HEIGHT;
  return {
    version: 1,
    tables: [
      table('p1', 0, 0, [col('p1', 'id', 'INT', true)]),
      table('cp', 400, 0, [col('cp', 'a', 'INT', true), col('cp', 'b', 'INT', true)]),
      table('t', 800, 0, [col('t', 'tid', 'INT', true), col('t', 'name', 'VARCHAR(10)', false)]),
      table('cz', 800, 300, [col('cz', 'zid', 'INT', true)], { collapsed: true }),
      table('c', 0, 300, [
        col('c', 'cid', 'INT', true),
        col('c', 'id', 'INT', false, false),
        col('c', 'memo', 'VARCHAR(10)', false),
      ]),
      // 물리명을 길게 해 c의 오른쪽 끝까지 덮는다. 왼쪽 60 월드 px는 덮지 않아 c.id 행 왼쪽에 놓을 수 있다
      // (acceptance.md Given의 "memo 행 전체를 덮고 c.id 행은 덮지 않음"은 v 행 중심을 memo 행 중심에 맞추면 기하상 함께 성립하지 않는다:
      //  cover의 헤더·k 행이 c.id 행 높이를 지난다. 그래서 가로로 c의 왼쪽 일부를 비운다 — progress.md M2 기록)
      table(
        'cover',
        60,
        coverY,
        [col('cover', 'k', 'INT', true), col('cover', 'v', 'INT', false)],
        { physicalName: 'cover_over_the_memo_row_of_c' },
      ),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

const rel = (id: string, child: string, childCol: string): Relationship => ({
  id,
  parentTableId: 'h',
  parentColumnIds: ['h.id'],
  childTableId: child,
  childColumnIds: [childCol],
  ownedChildColumnIds: [childCol],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

/**
 * AC-REL-014 장면: 부모 h의 같은 행(h.id)에서 나가는 관계 셋 r1~r3(같은 옆면·같은 선 모양 → 줄기 하나)과 무관한 테이블 u.
 * 자식 k1~k3은 h의 오른쪽에 위아래로 놓는다
 */
export function rel014Schema(): Schema {
  return columnRows({
    version: 1,
    tables: [
      table('h', 0, 160, [col('h', 'id', 'INT', true)]),
      table('k1', 400, 0, [col('k1', 'kid', 'INT', true), col('k1', 'h_id', 'INT', false)]),
      table('k2', 400, 160, [col('k2', 'kid', 'INT', true), col('k2', 'h_id', 'INT', false)]),
      table('k3', 400, 320, [col('k3', 'kid', 'INT', true), col('k3', 'h_id', 'INT', false)]),
      table('u', 0, 480, [col('u', 'uid', 'INT', true)]),
    ],
    relationships: [
      rel('r1', 'k1', 'k1.h_id'),
      rel('r2', 'k2', 'k2.h_id'),
      rel('r3', 'k3', 'k3.h_id'),
    ],
    groups: [],
    subjectAreas: [],
  });
}

/** DOM 없이 정규화한 입력을 넣는 상호작용 묶음. 화면 상태 기본 x = y = -100, 배율 1 → 화면 = 월드 + 100. 캔버스 1600 × 900 */
export function setupInteraction(
  schema: Schema,
  options: Partial<ControllerOptions> = {},
  viewport0: Viewport = { x: -100, y: -100, zoom: 1 },
) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = viewport0;
  const rejections: { message: string; anchor: RejectionAnchor }[] = [];
  const focusEvents: (FocusValue | null)[] = [];
  const selections: string[][] = [];
  const menus: ContextMenuRequest[] = [];
  const connectRequests: string[] = [];
  const viewActions: string[] = [];
  let invalidations = 0;
  syncStore(store, data, () => undefined);
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: (v) => {
        viewport = v;
      },
      invalidate: () => {
        invalidations++;
      },
      size: () => ({ width: 1600, height: 900 }),
      reject: (message, anchor) => rejections.push({ message, anchor }),
      focusChanged: (focus) => focusEvents.push(focus),
      selectionChanged: (ids) => selections.push(ids),
      // SPEC-REL-001 M3: 메뉴·키보드 목록 요청 알림(REQ-REL-016·017)
      contextMenu: (request) => menus.push(request),
      connectRequest: (tableId) => connectRequests.push(tableId),
      viewAction: (action) => viewActions.push(action),
    },
    { marqueeMode: 'intersect', snap: false, ...options },
  );
  store.subscribe(() => ui.pruneSelection());
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  /** 월드 → 화면 */
  const s = (x: number, y: number) => ({
    x: (x - viewport.x) * viewport.zoom,
    y: (y - viewport.y) * viewport.zoom,
  });
  const p = (pt: { x: number; y: number }, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: pt.x,
    y: pt.y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 행 세로 중심의 월드 y */
  const rowY = (tableId: string, row: number) =>
    rect(tableId).y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2;
  /** 테이블 row번째 행에서 왼쪽 끝으로부터 dx(월드)인 점의 화면 좌표 */
  const rowPoint = (tableId: string, row: number, dx: number) =>
    s(rect(tableId).x + dx, rowY(tableId, row));
  /** 테이블 오른쪽 옆면에서 dxScreen 화면 px(양수 = 바깥) 떨어진 행 세로 중심의 화면 좌표 */
  const rightSide = (tableId: string, row: number, dxScreen: number) => {
    const r = rect(tableId);
    const at = s(r.x + r.w, rowY(tableId, row));
    return { x: at.x + dxScreen, y: at.y };
  };
  const headerPoint = (tableId: string) => {
    const r = rect(tableId);
    return s(r.x + r.w / 2, r.y + HEADER_HEIGHT / 2);
  };
  /** 포인터를 테이블 헤더에 올려 띄운 연결 손잡이(side 1 오른쪽, -1 왼쪽) 가운데의 화면 좌표 */
  const grab = (tableId: string, side: 1 | -1 = 1) => {
    const t = rect(tableId);
    ui.pointerMove(p(s(t.x + t.w / 2, t.y + HEADER_HEIGHT / 2)));
    const h = ui.connectHandles().find((x) => x.tableId === tableId && x.side === side);
    if (!h) throw new Error(`no handle ${tableId}`);
    return s(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
  };
  /** 누르고 points를 차례로 지나 마지막 점에서 놓는다 */
  const gesture = (points: readonly { x: number; y: number }[]) => {
    const [first, ...rest] = points;
    if (!first) return;
    ui.pointerDown(p(first));
    for (const pt of rest) ui.pointerMove(p(pt));
    ui.pointerUp(p(rest[rest.length - 1] ?? first));
  };
  const json = () => JSON.stringify(store.getSchema());
  const relationships = () => store.getSchema().relationships;
  const columnsOf = (id: string) =>
    store
      .getSchema()
      .tables.find((t) => t.id === id)
      ?.columns.map((c) => c.id) ?? [];
  return {
    store,
    data,
    index,
    ui,
    rect,
    s,
    p,
    rowY,
    rowPoint,
    rightSide,
    headerPoint,
    grab,
    gesture,
    json,
    relationships,
    columnsOf,
    rejections,
    focusEvents,
    selections,
    menus,
    connectRequests,
    viewActions,
    invalidations: () => invalidations,
    viewport: () => viewport,
    setViewport: (v: Viewport) => {
      viewport = v;
    },
  };
}
