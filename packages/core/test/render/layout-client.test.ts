import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { buildLayoutInput } from '../../src/layout/input.js';
import { layoutPending, layoutTables } from '../../src/layout/layout.js';
import { arrangeSelection, overlappingTables, resolveOverlaps } from '../../src/layout/overlap.js';
import type { Schema } from '../../src/model/types.js';
import {
  createLayoutTransport,
  LAYOUT_RUNNER_LOAD_WARNING,
  MAIN_THREAD_LAYOUT_WARNING,
  type LayoutWorkerLike,
} from '../../src/render/layout-client.js';
import { attachLayoutWorker, runLayoutRequest } from '../../src/render/layout-runner.js';
import type { LayoutRequest, LayoutResponse } from '../../src/render/layout-worker.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import {
  createFakeLayoutWorkers,
  relayoutSchema,
  withoutPosition,
} from '../support/relayout-schema.js';

// M7b T-060 배치 워커 클라이언트 (design.md §7, REQ-ENG-020).
//  - 모듈 워커(별도 청크)가 SPEC-CORE-001 배치 모듈만 쓴다. 메인 → 워커: 테이블 크기·관계 끝점·위치를 타입 배열로 transfer.
//    워커 → 메인: 위치 Float32Array(transfer).
//  - 첫 표시: 위치 없는 테이블에 격자 위치를 먼저 주고 그린 뒤, 결과가 오면 Store의 자동 위치로 바꾼다(변경 이벤트 없음).
//  - 워커를 만들 수 없으면 메인 스레드에서 실행하고 console.warn을 한 번 남긴다.

afterEach(() => {
  vi.restoreAllMocks();
});

function requestOf(schema: Schema, kind: LayoutRequest['kind'], tables: number[]): LayoutRequest {
  const input = buildLayoutInput(schema);
  const positions = new Float64Array(2 * schema.tables.length);
  schema.tables.forEach((t, i) => {
    positions[2 * i] = t.position?.x ?? NaN;
    positions[2 * i + 1] = t.position?.y ?? NaN;
  });
  return {
    id: 7,
    kind,
    width: input.width,
    height: input.height,
    edgeParent: input.edgeParent,
    edgeChild: input.edgeChild,
    tables: Int32Array.from(tables),
    positions,
  };
}

describe('워커 쪽 계산(layout-worker.ts)', () => {
  const schema = relayoutSchema(9, { positioned: true });
  const input = buildLayoutInput(schema);
  const positions = requestOf(schema, 'all', []).positions;

  it('all·selection·pending은 layoutTables·arrangeSelection(SPEC-LAYOUT-001 D-24)·layoutPending과 같은 위치를 낸다(ID 없이 길이만 씀)', () => {
    expect(runLayoutRequest(requestOf(schema, 'all', []))).toEqual(layoutTables(input).positions);
    expect(runLayoutRequest(requestOf(schema, 'selection', [1, 2, 5]))).toEqual(
      arrangeSelection(input, [1, 2, 5], positions).positions,
    );
    const partial: Schema = {
      ...schema,
      tables: schema.tables.map((t, i) => (i % 3 === 0 ? withoutPosition(t) : t)),
    };
    const pending = [0, 3, 6];
    expect(runLayoutRequest(requestOf(partial, 'pending', pending))).toEqual(
      layoutPending(
        buildLayoutInput(partial),
        pending,
        requestOf(partial, 'pending', pending).positions,
      ).positions,
    );
  });

  it('overlaps: 겹친 표만(선택이 있으면 그 가운데 겹친 표만) 빼내기로 옮긴다(SPEC-LAYOUT-001 D-21)', () => {
    const req = requestOf(schema, 'overlaps', []);
    // T2를 T1 자리로, T4를 T3 자리로 옮겨 겹친 쌍 둘을 만든다
    req.positions.set([req.positions[0] as number, req.positions[1] as number], 2);
    req.positions.set([req.positions[4] as number, req.positions[5] as number], 6);
    const before = Float64Array.from(req.positions);
    const movable = overlappingTables(before, req.width, req.height, undefined);
    const expected = resolveOverlaps({
      positions: before,
      width: req.width,
      height: req.height,
      movable,
      mode: 'extract',
    }).positions;
    expect(runLayoutRequest({ ...req, positions: Float64Array.from(before) })).toEqual(
      Float32Array.from(expected),
    );
    // 선택이 T2 하나면 T2만 옮긴다
    const only = runLayoutRequest({
      ...req,
      positions: Float64Array.from(before),
      tables: Int32Array.from([1]),
    });
    for (let i = 0; i < 9; i++) {
      if (i === 1) continue;
      expect([only[2 * i], only[2 * i + 1]], `T${i + 1}`).toEqual([
        before[2 * i],
        before[2 * i + 1],
      ]);
    }
    expect([only[2], only[3]]).not.toEqual([before[2], before[3]]);
  });

  it('워커 진입: 요청을 받아 { id, positions }를 위치 버퍼 transfer로 보내고, 계산이 실패하면 { id, error }', () => {
    const sent: { message: LayoutResponse; transfer: Transferable[] }[] = [];
    const scope = {
      onmessage: null as ((event: { data: LayoutRequest }) => void) | null,
      postMessage(message: LayoutResponse, transfer: Transferable[]) {
        sent.push({ message, transfer });
      },
    };
    attachLayoutWorker(scope);
    scope.onmessage?.({ data: requestOf(schema, 'all', []) });
    const ok = sent[0] as (typeof sent)[number];
    expect(ok.message.id).toBe(7);
    expect('positions' in ok.message && ok.message.positions).toBeInstanceOf(Float32Array);
    expect(ok.transfer).toEqual(['positions' in ok.message ? ok.message.positions.buffer : null]);
    const broken = { ...requestOf(schema, 'all', []), width: new Float64Array(1) };
    scope.onmessage?.({ data: broken });
    expect(sent[1]?.message).toEqual({ id: 7, error: expect.stringContaining('inconsistent') });
    expect(sent[1]?.transfer).toEqual([]);
  });
});

describe('전송(layout-client.ts createLayoutTransport)', () => {
  const schema = relayoutSchema(5);
  const request = (): LayoutRequest => requestOf(schema, 'pending', [0, 1, 2, 3, 4]);

  it('워커가 있으면 요청의 타입 배열 버퍼 여섯 개를 transfer로 넘기고, 워커 답의 위치를 돌려준다', () => {
    const fake = createFakeLayoutWorkers();
    const transport = createLayoutTransport({
      createWorker: fake.factory,
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      warn: () => undefined,
    });
    const got: (Float32Array | null)[] = [];
    const req = request();
    transport.post(req, (p) => got.push(p));
    expect(transport.mode).toBe('worker');
    expect(fake.workers[0]?.transfers[0]).toEqual([
      req.width.buffer,
      req.height.buffer,
      req.edgeParent.buffer,
      req.edgeChild.buffer,
      req.tables.buffer,
      req.positions.buffer,
    ]);
    expect(got).toEqual([]);
    const positions = fake.respond(0);
    expect(got).toEqual([positions]);
  });

  it('워커를 만들 수 없으면 메인 스레드에서 다음 작업(setTimeout 0)에 실행기 청크를 싣고 계산하며, console.warn은 전송마다 한 번만', async () => {
    const timers: (() => void)[] = [];
    const warn = vi.fn();
    const transport = createLayoutTransport({
      createWorker: () => null,
      setTimeout: (fn, ms) => {
        expect(ms).toBe(0);
        return timers.push(fn);
      },
      clearTimeout: () => undefined,
      warn,
    });
    const got: (Float32Array | null)[] = [];
    transport.post(request(), (p) => got.push(p));
    transport.post(request(), (p) => got.push(p));
    expect(transport.mode).toBe('main');
    expect(got).toEqual([]);
    for (const t of timers.splice(0)) t();
    // 실행기는 동적 import()로 싣는 지연 청크다(SPEC-LAYOUT-001 design.md §14.1)
    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got).toEqual([runLayoutRequest(request()), runLayoutRequest(request())]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(MAIN_THREAD_LAYOUT_WARNING);
  });

  it('메인 스레드 대체에서 실행기 청크를 싣지 못하면 경고 한 줄(한 번만)을 내고 결과를 버린다(null)', async () => {
    const timers: (() => void)[] = [];
    const warn = vi.fn();
    const transport = createLayoutTransport({
      createWorker: () => null,
      setTimeout: (fn) => timers.push(fn),
      clearTimeout: () => undefined,
      warn,
      loadRunner: () => Promise.reject(new Error('chunk load failed')),
    });
    const got: (Float32Array | null)[] = [];
    transport.post(request(), (p) => got.push(p));
    transport.post(request(), (p) => got.push(p));
    for (const t of timers.splice(0)) t();
    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got).toEqual([null, null]);
    expect(warn.mock.calls).toEqual([[MAIN_THREAD_LAYOUT_WARNING], [LAYOUT_RUNNER_LOAD_WARNING]]);
  });

  it('선택 배치·겹침 풀기 요청은 탭 문맥 배열(물건·뒤 층·그룹 접힘·제목 상자)도 transfer로 넘긴다', () => {
    const fake = createFakeLayoutWorkers();
    const transport = createLayoutTransport({
      createWorker: fake.factory,
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      warn: () => undefined,
    });
    const req: LayoutRequest = {
      ...requestOf(schema, 'selection', [0, 1]),
      cluster: new Int32Array(5).fill(-1),
      obstacles: Float64Array.from([0, 0, 10, 10]),
      obstacleBack: Uint8Array.from([1]),
      groupCollapsed: new Uint8Array(0),
      groupTitle: new Float64Array(0),
    };
    transport.post(req, () => undefined);
    expect(fake.workers[0]?.transfers[0]).toEqual([
      req.width.buffer,
      req.height.buffer,
      req.edgeParent.buffer,
      req.edgeChild.buffer,
      req.tables.buffer,
      req.positions.buffer,
      req.cluster?.buffer,
      req.obstacles?.buffer,
      req.obstacleBack?.buffer,
      req.groupCollapsed?.buffer,
      req.groupTitle?.buffer,
    ]);
  });

  it('워커 생성이 예외를 던져도 메인 스레드로 간다', () => {
    const warn = vi.fn();
    const transport = createLayoutTransport({
      createWorker: () => {
        throw new Error('SecurityError');
      },
      setTimeout: () => 1,
      clearTimeout: () => undefined,
      warn,
    });
    transport.post(request(), () => undefined);
    expect(transport.mode).toBe('main');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('워커 오류(스크립트를 못 읽음 등)면 기다리던 요청은 null로 끝내고, 이후는 메인 스레드(경고 한 번)', async () => {
    const fake = createFakeLayoutWorkers();
    const timers: (() => void)[] = [];
    const warn = vi.fn();
    const transport = createLayoutTransport({
      createWorker: fake.factory,
      setTimeout: (fn) => timers.push(fn),
      clearTimeout: () => undefined,
      warn,
    });
    const got: (Float32Array | null)[] = [];
    transport.post(request(), (p) => got.push(p));
    fake.workers[0]?.onerror?.({});
    expect(got).toEqual([null]);
    expect(fake.workers[0]?.terminated).toBe(true);
    expect(transport.mode).toBe('main');
    transport.post(request(), (p) => got.push(p));
    for (const t of timers.splice(0)) t();
    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got[1]).toEqual(runLayoutRequest(request()));
    expect(warn).toHaveBeenCalledTimes(1);
    // 워커가 계산 오류로 답하면 그 요청만 null
    const fake2 = createFakeLayoutWorkers();
    const t2 = createLayoutTransport({
      createWorker: fake2.factory,
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      warn,
    });
    const got2: (Float32Array | null)[] = [];
    t2.post(request(), (p) => got2.push(p));
    fake2.fail(0);
    expect(got2).toEqual([null]);
    expect(t2.mode).toBe('worker');
  });

  it('dispose: 워커를 끝내고 걸린 타이머를 지우며, 그 뒤 도착한 답·요청은 무시한다', () => {
    const fake = createFakeLayoutWorkers();
    const transport = createLayoutTransport({
      createWorker: fake.factory,
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      warn: () => undefined,
    });
    const got: unknown[] = [];
    transport.post(request(), (p) => got.push(p));
    transport.dispose();
    expect(fake.workers[0]?.terminated).toBe(true);
    fake.respond(0);
    transport.post(request(), (p) => got.push(p));
    expect(got).toEqual([]);
    expect(fake.posted).toHaveLength(1);

    const cleared: number[] = [];
    const main = createLayoutTransport({
      createWorker: () => null,
      setTimeout: () => 42,
      clearTimeout: (id) => cleared.push(id),
      warn: () => undefined,
    });
    main.post(request(), () => got.push('late'));
    main.dispose();
    expect(cleared).toEqual([42]);
  });
});

describe('첫 프레임 임시 격자 (render-data)', () => {
  it('위치 없는 테이블 k개를 ⌈√k⌉열 격자로, 위치 있는 테이블들 아래(왼쪽 끝 맞춤)에 겹치지 않게 둔다', () => {
    const base = relayoutSchema(7, { positioned: true });
    const schema: Schema = {
      ...base,
      tables: base.tables.map((t, i) => (i >= 2 ? withoutPosition(t) : t)),
    };
    const rd = createRenderData(schema);
    const rects = schema.tables.map((t) => rd.tables.rect(rd.tables.indexOf(t.id)));
    const unplaced = rects.slice(2);
    // k = 5 → 3열: 첫 줄 3개, 둘째 줄 2개
    const rowsY = [...new Set(unplaced.map((r) => r.y))];
    expect(rowsY).toHaveLength(2);
    expect(unplaced.filter((r) => r.y === rowsY[0])).toHaveLength(3);
    expect(unplaced.filter((r) => r.y === rowsY[1])).toHaveLength(2);
    const placedBottom = Math.max(...rects.slice(0, 2).map((r) => r.y + r.h));
    expect(Math.min(...unplaced.map((r) => r.y))).toBeGreaterThan(placedBottom);
    expect(unplaced[0]?.x).toBe(Math.min(...rects.slice(0, 2).map((r) => r.x)));
    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const p = rects[a] as (typeof rects)[number];
        const q = rects[b] as (typeof rects)[number];
        const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
        expect(overlap, `${a} ${b}`).toBe(false);
      }
    }
  });
});

interface Mounted {
  host: ReturnType<typeof createFakeDomHost>;
  editor: ReturnType<typeof createErd>;
  internals: EditorInternals;
  changes: unknown[];
}

function mount(schema: Schema, layoutWorker?: () => LayoutWorkerLike | null): Mounted {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
    ...(layoutWorker ? { layoutWorker } : {}),
  } as InternalCreateErdOptions);
  const changes: unknown[] = [];
  editor.on('change', (e) => changes.push(e));
  return { host, editor, internals: internals as EditorInternals, changes };
}

const rectOf = (m: Mounted, id: string) =>
  m.internals.renderData.tables.rect(m.internals.renderData.tables.indexOf(id));

describe('createErd 자동 배치 연결', () => {
  it('위치 없는 테이블: 첫 프레임은 격자, 마운트 때 위치 없는 테이블 전부로 요청 하나를 워커에 보낸다', () => {
    const fake = createFakeLayoutWorkers();
    const m = mount(relayoutSchema(6), fake.factory);
    expect(fake.requests()).toHaveLength(1);
    const req = fake.requests()[0] as LayoutRequest;
    expect(req.kind).toBe('pending');
    expect([...req.tables]).toEqual([0, 1, 2, 3, 4, 5]);
    // 크기는 렌더링 데이터의 내용 맞춤 크기
    expect(req.width[2]).toBe(rectOf(m, 'T3').w);
    expect(req.height[2]).toBe(rectOf(m, 'T3').h);
    m.host.flush();
    expect(m.internals.renderData.tables.count).toBe(6);
    expect(m.internals.store.getSchema().tables.every((t) => t.position === undefined)).toBe(true);
    expect(m.internals.layoutStats()).toMatchObject({
      requests: 1,
      inFlight: 1,
      applied: 0,
      mode: 'worker',
    });
  });

  it('결과는 자동 위치로 적용한다: 변경 이벤트 0, 실행 취소 기록 없음, 렌더링 데이터 위치 갱신과 다음 프레임 예약', () => {
    const fake = createFakeLayoutWorkers();
    const m = mount(relayoutSchema(6), fake.factory);
    m.host.flush();
    const version = m.internals.renderData.version;
    const positions = fake.respond(0);
    const tables = m.internals.store.getSchema().tables;
    tables.forEach((t, i) => {
      expect(t.position).toEqual({ x: positions[2 * i], y: positions[2 * i + 1] });
      expect(rectOf(m, t.id)).toMatchObject({ x: positions[2 * i], y: positions[2 * i + 1] });
    });
    expect(m.changes).toEqual([]);
    expect(m.internals.store.canUndo()).toBe(false);
    expect(m.internals.renderData.version).toBeGreaterThan(version);
    expect(m.host.pendingFrames()).toBeGreaterThan(0);
    expect(m.internals.layoutStats()).toMatchObject({ applied: 1, inFlight: 0 });
    // 공간 인덱스도 새 위치를 안다
    const t = tables[3];
    const hit = m.internals.hitTest((t?.position?.x ?? 0) + 5, (t?.position?.y ?? 0) + 5);
    expect(hit).toMatchObject({ tableId: 'T4' });
  });

  it('위치가 모두 있으면 요청하지 않고 워커도 만들지 않는다', () => {
    const factory = vi.fn(() => null);
    mount(relayoutSchema(4, { positioned: true }), factory);
    expect(factory).not.toHaveBeenCalled();
  });

  it('창에 Worker가 없으면 메인 스레드에서 다음 작업에 배치하고 console.warn을 한 번 남긴다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const m = mount(relayoutSchema(6));
    m.host.flush();
    expect(m.internals.store.getSchema().tables.every((t) => t.position === undefined)).toBe(true);
    m.host.advance(0);
    // 실행기 청크를 동적 import()로 싣고 계산한다
    await vi.waitFor(() =>
      expect(m.internals.store.getSchema().tables.every((t) => t.position !== undefined)).toBe(
        true,
      ),
    );
    expect(m.changes).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(MAIN_THREAD_LAYOUT_WARNING);
    expect(m.internals.layoutStats().mode).toBe('main');
  });
});
