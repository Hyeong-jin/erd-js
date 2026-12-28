// SPEC-LAYOUT-001 AC-LAY-030 편집기 겹침 풀기 relayout('overlaps') (REQ-LAY-030, design.md §13.1·§13.3).
// 배치 워커는 가짜(test/support/relayout-schema.ts)로 붙잡았다가 실제 실행기 계산으로 돌려준다.
// 겹침 판정은 요청에 실린 크기·문맥(물건·그룹)으로 결과 자리에 overlappingTables를 다시 돌려 본다(엔진과 같은 판정).
// 실행 취소 단계는 change 알림 중 cause 'command'의 수로 잰다.
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { OVERLAP_GAP, overlappingTables } from '../../src/layout/overlap.js';
import type { CanvasObject, Schema, SubjectArea, Table } from '../../src/model/types.js';
import type { LayoutRequest } from '../../src/render/layout-worker.js';
import { recordChanges } from '../support/area-schema.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeLayoutWorkers } from '../support/relayout-schema.js';

const table = (id: string, x: number, y: number, groupId?: string): Table => ({
  id,
  physicalName: id,
  columns: [
    { id: `${id}.id`, physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
  ],
  position: { x, y },
  ...(groupId === undefined ? {} : { groupId }),
});

/**
 * 시험 문서(acceptance.md AC-LAY-030 Given): 전체 탭에 겹친 쌍 셋(p1·p2·p3)과 홀로 선 표 둘(lone1·lone2),
 * 앞 층 메모 n1이 표 c1에 걸침. 영역 sales는 s1·s2를 같은 탭 자리에 두어 겹친 쌍 하나(바탕 자리는 겹치지 않음)
 */
function doc(): Schema {
  const note: CanvasObject = { id: 'n1', kind: 'note', x: 6010, y: 10, w: 100, h: 60 };
  const sales: SubjectArea = {
    id: 'sales',
    name: 'Sales',
    tableIds: ['s1', 's2'],
    positions: { s1: { x: 0, y: 0 }, s2: { x: 0, y: 0 } },
  };
  return {
    version: 1,
    tables: [
      table('p1a', 0, 0),
      table('p1b', 0, 0),
      table('p2a', 2000, 0),
      table('p2b', 2030, 20),
      table('p3a', 4000, 0),
      table('p3b', 4000, 10),
      table('lone1', 0, 3000),
      table('lone2', 3000, 3000),
      table('c1', 6000, 0),
      table('s1', 8000, 0),
      table('s2', 8000, 2000),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [sales],
    canvasObjects: [note],
  };
}

/** 겹침이 없는 문서 */
function clean(): Schema {
  return {
    version: 1,
    tables: [table('a', 0, 0), table('b', 1000, 0), table('c', 0, 1000)],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/**
 * (e) 그룹 G(소속 g1·g2·g3을 간격 40으로 한 줄)를 겹치지 않는 표 고리(r0…, G 상자에서 1 px 밖)가 둘러싸고,
 * 앞 층 메모 n1이 g3에 걸친다. g3만 옮기면 어디로 가든 G 상자가 늘어나 고리의 표를 덮으므로 혼자 놓을 자리가 없다.
 * 선택 없는 겹침 풀기에서는 겹친 표가 모두 움직일 수 있어, 겹친 짝이 표라면 그 표가 먼저 빠진다(엔진 차례 규칙).
 * 그래서 g3이 걸친 상대를 고정인 물건(메모)으로 두었다. 표 크기는 편집기가 쓰는 크기(w, h)로 놓는다
 */
function grouped(w: number, h: number): Schema {
  const members = [
    table('g1', 0, 0, 'G'),
    table('g2', w + 40, 0, 'G'),
    table('g3', 2 * (w + 40), 0, 'G'),
  ];
  // G 상자: 옆·아래 여백 16, 위 제목 띠 48(overlap.ts GROUP_SIDE·GROUP_TOP)
  const bx0 = -16;
  const by0 = -48;
  const bx1 = 3 * w + 80 + 16;
  const by1 = h + 16;
  const ring: Table[] = [];
  const add = (x: number, y: number) => ring.push(table(`r${ring.length}`, x, y));
  for (let x = bx0 - w - 1; x <= bx1 + 1; x += w + 1) {
    add(x, by0 - h - 1);
    add(x, by1 + 1);
  }
  for (let y = by0; y + h <= by1; y += h + 1) {
    add(bx0 - w - 1, y);
    add(bx1 + 1, y);
  }
  const note: CanvasObject = { id: 'n1', kind: 'note', x: 2 * (w + 40) + 5, y: 5, w: 40, h: 40 };
  return {
    version: 1,
    tables: [...members, ...ring],
    relationships: [],
    groups: [{ id: 'G', name: 'G' }],
    subjectAreas: [],
    canvasObjects: [note],
  };
}

function mount(schema: Schema) {
  const host = createFakeDomHost();
  const fake = createFakeLayoutWorkers();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    layoutWorker: fake.factory,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const store = (internals as EditorInternals).store;
  const changes = recordChanges((listener) => editor.on('change', listener));
  return { editor, store, fake, changes, internals: internals as EditorInternals };
}

type Mounted = ReturnType<typeof mount>;

const positions = (m: Mounted) =>
  Object.fromEntries(m.store.getSchema().tables.map((t) => [t.id, t.position]));
const areaPositions = (m: Mounted, id: string) =>
  m.store.getSchema().subjectAreas.find((a) => a.id === id)?.positions;
/** 탭(보기 설정)을 뺀 모델: 실행 취소 비교용 */
const model = (s: Schema) => ({
  tables: s.tables,
  relationships: s.relationships,
  groups: s.groups,
  subjectAreas: s.subjectAreas,
  canvasObjects: s.canvasObjects,
});

/** 요청 k를 답하고, 결과 자리에 같은 판정을 돌려 겹친 표 수와 결과를 낸다 */
function respondChecked(m: Mounted, k: number) {
  const request = m.fake.requests()[k] as LayoutRequest;
  const result = m.fake.respond(k);
  const flags = overlappingTables(result, request.width, request.height, request.cluster, {
    obstacles: request.obstacles,
    obstacleBack: request.obstacleBack,
    groupCollapsed: request.groupCollapsed,
    groupTitle: request.groupTitle,
  });
  return { request, result, overlapping: flags.reduce((n, f) => n + f, 0) };
}

/** 두 사각형 사이 간격(겹치면 음수) */
function gapBetween(request: LayoutRequest, result: Float32Array, i: number, j: number): number {
  const ax = result[2 * i] as number;
  const ay = result[2 * i + 1] as number;
  const bx = result[2 * j] as number;
  const by = result[2 * j + 1] as number;
  const dx = Math.max(
    bx - (ax + (request.width[i] as number)),
    ax - (bx + (request.width[j] as number)),
  );
  const dy = Math.max(
    by - (ay + (request.height[i] as number)),
    ay - (by + (request.height[j] as number)),
  );
  return Math.max(dx, dy);
}

describe('AC-LAY-030 편집기 겹침 풀기', () => {
  it('(a) 선택 없이 전체 탭: 탭 안 겹침 0, 겹친 표만 옮겨지고 홀로 선 표·물건·영역 자리는 그대로, 실행 취소 한 번', () => {
    const m = mount(doc());
    const before = positions(m);
    const k = m.fake.requests().length;
    m.changes.clear();
    m.editor.relayout('overlaps');
    expect(m.fake.requests()).toHaveLength(k + 1);
    const request = m.fake.requests()[k] as LayoutRequest;
    expect(request.kind).toBe('overlaps');
    expect([...request.tables]).toEqual([]);
    const { result, overlapping } = respondChecked(m, k);
    expect(overlapping).toBe(0);
    const after = positions(m);
    for (const id of ['lone1', 'lone2', 's1', 's2']) expect(after[id], id).toEqual(before[id]);
    const moved = Object.keys(after).filter(
      (id) => after[id]?.x !== before[id]?.x || after[id]?.y !== before[id]?.y,
    );
    expect(moved.length).toBeGreaterThan(0);
    for (const id of moved) expect(['p1a', 'p1b', 'p2a', 'p2b', 'p3a', 'p3b', 'c1']).toContain(id);
    expect(m.store.getSchema().canvasObjects).toEqual(doc().canvasObjects);
    expect(areaPositions(m, 'sales')).toEqual(doc().subjectAreas[0]?.positions);
    expect(m.changes.commandSteps()).toBe(1);
    // 옮긴 표마다 다른 표와 간격 ≥ 40
    const ids = m.store.getSchema().tables.map((t) => t.id);
    for (const id of moved) {
      const i = ids.indexOf(id);
      for (let j = 0; j < ids.length; j++) {
        if (j === i || ['s1', 's2'].includes(ids[j] as string)) continue;
        expect(gapBetween(request, result, i, j), `${id}-${ids[j]}`).toBeGreaterThanOrEqual(
          OVERLAP_GAP,
        );
      }
    }
    expect(m.editor.undo()).toBe(true);
    expect(model(m.store.getSchema())).toEqual(model(doc()));
  });

  it('(b) 겹친 쌍의 한 표만 선택: 그 표만 옮겨지고 짝 표는 그대로, 실행 취소 한 번', () => {
    const m = mount(doc());
    expect(m.editor.focusElement('p2b')).toBe(true);
    const before = positions(m);
    const k = m.fake.requests().length;
    m.changes.clear();
    m.editor.relayout('overlaps');
    const request = m.fake.requests()[k] as LayoutRequest;
    expect(request.kind).toBe('overlaps');
    expect([...request.tables]).toEqual([3]);
    m.fake.respond(k);
    const after = positions(m);
    expect(after['p2b']).not.toEqual(before['p2b']);
    for (const id of Object.keys(before)) {
      if (id !== 'p2b') expect(after[id], id).toEqual(before[id]);
    }
    expect(m.changes.commandSteps()).toBe(1);
    expect(m.editor.undo()).toBe(true);
    expect(model(m.store.getSchema())).toEqual(model(doc()));
  });

  it('(c) 영역 탭에서 선택 없이: 영역 자리만 바뀌고 Table.position은 그대로, 실행 취소 한 번', () => {
    const m = mount(doc());
    expect(m.editor.setView({ subjectAreaId: 'sales' })).toEqual({ ok: true });
    const before = positions(m);
    const k = m.fake.requests().length;
    m.changes.clear();
    m.editor.relayout('overlaps');
    const { overlapping } = respondChecked(m, k);
    expect(overlapping).toBe(0);
    expect(positions(m)).toEqual(before);
    const area = areaPositions(m, 'sales');
    expect(area).not.toEqual(doc().subjectAreas[0]?.positions);
    expect(Object.keys(area ?? {}).sort()).toEqual(['s1', 's2']);
    expect(m.changes.commandSteps()).toBe(1);
    expect(m.editor.undo()).toBe(true);
    expect(model(m.store.getSchema())).toEqual(model(doc()));
  });

  it('(d) 겹침이 없는 문서: 모델 그대로, 실행 취소 목록 그대로', () => {
    const m = mount(clean());
    const k = m.fake.requests().length;
    m.changes.clear();
    m.editor.relayout('overlaps');
    if (m.fake.requests().length > k) m.fake.respond(k);
    expect(model(m.store.getSchema())).toEqual(model(clean()));
    expect(m.changes.commandSteps()).toBe(0);
    expect(m.store.canUndo()).toBe(false);
  });

  it('(e) 혼자 놓을 자리가 없는 그룹 소속: G의 소속 셋이 같은 거리만큼 옮겨지고 G 밖의 표는 그대로, 겹침 0, 실행 취소 한 번', () => {
    // 편집기가 쓰는 표 크기를 먼저 잰다(같은 꼴의 표라 크기가 같다)
    const probe = mount(grouped(200, 100));
    probe.editor.relayout('overlaps');
    const sized = probe.fake.requests().at(-1) as LayoutRequest;
    const w = Math.ceil(Math.max(...sized.width));
    const h = Math.ceil(Math.max(...sized.height));
    const scene = grouped(w, h);
    const m = mount(scene);
    const before = positions(m);
    const k = m.fake.requests().length;
    m.changes.clear();
    m.editor.relayout('overlaps');
    const { overlapping } = respondChecked(m, k);
    expect(overlapping).toBe(0);
    const after = positions(m);
    const d = (id: string) => [
      (after[id]?.x ?? 0) - (before[id]?.x ?? 0),
      (after[id]?.y ?? 0) - (before[id]?.y ?? 0),
    ];
    expect(d('g1')).not.toEqual([0, 0]);
    expect(d('g2')).toEqual(d('g1'));
    expect(d('g3')).toEqual(d('g1'));
    for (const id of Object.keys(before).filter((id) => id.startsWith('r'))) {
      expect(after[id], id).toEqual(before[id]);
    }
    expect(m.changes.commandSteps()).toBe(1);
    expect(m.editor.undo()).toBe(true);
    expect(model(m.store.getSchema())).toEqual(model(scene));
  });

  it('(f) 결과를 기다리는 사이 옮겨질 표를 사용자가 옮기면 결과 전체를 버린다(D-26)', () => {
    const m = mount(doc());
    const k = m.fake.requests().length;
    m.editor.relayout('overlaps');
    m.editor.execute({ type: 'updateTable', tableId: 'p1b', set: { position: { x: 1, y: 1 } } });
    const before = positions(m);
    m.changes.clear();
    m.fake.respond(k);
    expect(positions(m)).toEqual(before);
    expect(m.changes.commandSteps()).toBe(0);
    expect(m.internals.layoutStats()).toMatchObject({ discarded: 1 });
    expect(m.editor.undo()).toBe(true); // 사용자의 이동만 되돌린다
    expect(m.editor.undo()).toBe(false);
  });

  it('읽기 전용 편집기에서도 공개 API는 같은 요청을 보낸다(진입점만 숨김)', () => {
    const m = mount(doc());
    const k = m.fake.requests().length;
    m.editor.relayout('overlaps');
    expect(m.fake.requests()[k]?.kind).toBe('overlaps');
  });
});
