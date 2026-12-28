// 자동 배치 워커 클라이언트 (SPEC-ENGINE-001 T-060·T-061, design.md §7·D-9, REQ-ENG-020).
//
// 전송(createLayoutTransport): 모듈 워커(별도 청크 layout-worker.js)에 타입 배열을 transfer로 넘기고 위치 Float32Array를 받는다.
//   워커를 만들 수 없거나 워커가 오류(스크립트를 못 읽음 등)를 내면 메인 스레드에서 다음 작업(setTimeout 0)에 계산하고
//   console.warn을 한 번 남긴다(공개 알림이 아님, design.md §7).
// 조정(createLayoutCoordinator): 요청 번호와 요청 시점 테이블 ID 배열을 메인 쪽에 두고, 결과가 오면
//   1. 가장 최근 요청이 아니면 결과 전체를 버린다.
//   2. 요청 뒤 지운 테이블과, 요청 뒤 위치가 바뀐 테이블(드래그·방향키·공개 API execute·다른 다시 배치 명령·외부 교체)은 뺀다.
//   3. 요청 뒤 새로 생긴 테이블은 결과에 없으므로 현재 위치를 유지한다.
//   위치 없는 테이블 배치(pending)는 Store의 자동 위치 경로(변경 이벤트·실행 취소 기록 없음, SPEC-CORE-001 REQ-CORE-012)로,
//   다시 배치(all·selection)는 SPEC-CORE-001 relayoutCommand 명령 하나(실행 취소 한 단계)로 적용한다.
// 모듈 최상위에서는 브라우저 전역(Worker 포함)을 건드리지 않는다(REQ-ENG-024). Worker는 마운트 뒤 창 객체에서 꺼낸다.
import { buildLayoutInput, type LayoutInput, type TableSize } from '../layout/input.js';
import { areaRelayoutCommand, relayoutCommand } from '../layout/store.js';
import type { RelayoutTarget } from '../editor/types.js';
import type { ChangeEvent, Store } from '../model/commands/types.js';
import type { Schema, SubjectArea, Table } from '../model/types.js';
import { activeArea, visiblePosition } from './area-position.js';
import {
  layoutRequestTransfer,
  type LayoutKind,
  type LayoutRequest,
  type LayoutResponse,
} from './layout-worker.js';

/** 워커를 쓸 수 없어 메인 스레드에서 배치할 때 한 번 남기는 경고 */
export const MAIN_THREAD_LAYOUT_WARNING =
  'erd-js: Web Worker is unavailable; automatic layout runs on the main thread, and frame-time targets are not guaranteed while it runs.';

/** 메인 스레드 대체에서 실행기 청크(layout-runner.js)를 싣지 못해 결과를 버릴 때 한 번 남기는 경고 */
export const LAYOUT_RUNNER_LOAD_WARNING =
  'erd-js: layout-runner.js failed to load; the layout result was discarded.';

/** 실행기 싣기(시험이 바꾼다). 기본은 같은 폴더의 지연 청크를 동적 import()로 싣는다(SPEC-LAYOUT-001 design.md §14.1) */
export type LayoutRunnerLoader = () => Promise<{
  readonly runLayoutRequest: (request: LayoutRequest) => Float32Array;
}>;

export const loadLayoutRunner = () => import('./layout-runner.js');

/** 엔진이 쓰는 워커의 부분(시험이 가짜·붙잡는 래퍼로 바꾼다) */
export interface LayoutWorkerLike {
  postMessage(message: LayoutRequest, transfer: Transferable[]): void;
  onmessage: ((event: { readonly data: LayoutResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  terminate(): void;
}

/** 워커를 만든다. 만들 수 없으면 null(또는 예외) → 메인 스레드 */
export type LayoutWorkerFactory = () => LayoutWorkerLike | null;

/** 창의 Worker로 모듈 워커(별도 청크)를 연다. 창에 Worker가 없으면 null */
export function defaultLayoutWorkerFactory(
  win: { readonly Worker?: unknown } | null | undefined,
): LayoutWorkerFactory {
  return () => {
    const WorkerCtor = win?.Worker as
      (new (url: URL, options: { type: 'module' }) => LayoutWorkerLike) | undefined;
    if (typeof WorkerCtor !== 'function') return null;
    // 번들러(Vite·webpack 등)가 알아보는 형태 그대로 둔다: 빌드 결과물에서 이 파일과 같은 폴더의 layout-worker.js
    return new WorkerCtor(new URL('./layout-worker.js', import.meta.url), { type: 'module' });
  };
}

export interface LayoutTransportOptions {
  readonly createWorker: LayoutWorkerFactory;
  readonly setTimeout: (fn: () => void, ms: number) => number;
  readonly clearTimeout: (id: number) => void;
  readonly warn: (message: string) => void;
  /** 메인 스레드 대체의 실행기 싣기. 없으면 동적 import('./layout-runner.js') */
  readonly loadRunner?: LayoutRunnerLoader | undefined;
}

export interface LayoutTransport {
  /** 아직 보낸 적 없으면 null */
  readonly mode: 'worker' | 'main' | null;
  /** 요청을 보낸다. done은 결과 위치(실패면 null)로 한 번 불린다. 해제 뒤에는 불리지 않는다 */
  post(request: LayoutRequest, done: (positions: Float32Array | null) => void): void;
  dispose(): void;
}

export function createLayoutTransport(options: LayoutTransportOptions): LayoutTransport {
  let mode: 'worker' | 'main' | null = null;
  let worker: LayoutWorkerLike | null = null;
  let warned = false;
  let disposed = false;
  const waiting = new Map<number, (positions: Float32Array | null) => void>();
  const timers = new Set<number>();

  const toMain = (): void => {
    mode = 'main';
    if (!warned) {
      warned = true;
      options.warn(MAIN_THREAD_LAYOUT_WARNING);
    }
  };

  const open = (): void => {
    let created: LayoutWorkerLike | null = null;
    try {
      created = options.createWorker();
    } catch {
      created = null;
    }
    if (created === null) {
      toMain();
      return;
    }
    worker = created;
    mode = 'worker';
    created.onmessage = (event) => {
      const data = event.data;
      const done = waiting.get(data.id);
      if (disposed || done === undefined) return;
      waiting.delete(data.id);
      done('positions' in data ? data.positions : null);
    };
    created.onerror = () => {
      // 워커를 쓸 수 없다(스크립트를 못 읽음 등): 기다리던 요청은 실패로 끝내고 이후는 메인 스레드
      if (disposed) return;
      created.terminate();
      worker = null;
      toMain();
      const pending = [...waiting.values()];
      waiting.clear();
      for (const done of pending) done(null);
    };
  };

  let loadWarned = false;
  const runOnMain = (request: LayoutRequest, done: (p: Float32Array | null) => void): void => {
    // 다음 작업에서 계산한다: 그 전 프레임(첫 프레임의 임시 격자)은 그려진다.
    // 실행기는 지연 청크라 처음 한 번 싣는다. 싣기가 실패하면 경고 한 줄을 내고 결과를 버린다(design.md §13.3)
    const id = options.setTimeout(() => {
      timers.delete(id);
      if (disposed) return;
      (options.loadRunner ?? loadLayoutRunner)().then(
        (runner) => {
          if (disposed) return;
          let positions: Float32Array | null;
          try {
            positions = runner.runLayoutRequest(request);
          } catch {
            positions = null;
          }
          done(positions);
        },
        () => {
          if (disposed) return;
          if (!loadWarned) {
            loadWarned = true;
            options.warn(LAYOUT_RUNNER_LOAD_WARNING);
          }
          done(null);
        },
      );
    }, 0);
    timers.add(id);
  };

  return {
    get mode() {
      return mode;
    },
    post(request, done) {
      if (disposed) return;
      if (mode === null) open();
      if (mode === 'worker' && worker !== null) {
        waiting.set(request.id, done);
        worker.postMessage(request, layoutRequestTransfer(request));
        return;
      }
      runOnMain(request, done);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      worker?.terminate();
      worker = null;
      waiting.clear();
      for (const id of timers) options.clearTimeout(id);
      timers.clear();
    },
  };
}

/** 배치 연동 상태(개발·시험 빌드 내부 연결용) */
export interface LayoutStats {
  /** 보낸 요청 수 */
  readonly requests: number;
  /** 적용한 결과 수(자동 위치 또는 다시 배치 명령) */
  readonly applied: number;
  /** 버린 결과 수(더 새로운 요청이 있었거나 실패) */
  readonly discarded: number;
  /** 결과를 기다리는 요청 수 */
  readonly inFlight: number;
  readonly mode: 'worker' | 'main' | null;
}

export interface LayoutCoordinatorOptions {
  readonly store: Store;
  readonly transport: LayoutTransport;
  /** 테이블의 그린 크기(내용 맞춤). 없으면 SPEC-CORE-001 추정값 */
  readonly sizeOf: (tableId: string) => TableSize | undefined;
  /** 지금 모델의 테이블(ID로, O(1)). 지워졌으면 undefined */
  readonly tableOf: (tableId: string) => Table | undefined;
  /** 자동 위치를 넣은 테이블 ID(렌더링 데이터 반영은 호출자 몫. 자동 위치는 변경 이벤트가 없다) */
  readonly autoApplied: (tableIds: readonly string[]) => void;
  /**
   * 선택 배치·겹침 풀기 요청에 싣는 탭 문맥(SPEC-LAYOUT-001 design.md §13.3): 지금 탭의 캔버스 물건 사각형·뒤 층 여부,
   * 그룹마다(schema.groups 차례) 접힘과 접힌 제목 상자. 없으면 문맥 없이 보낸다(편집기는 늘 준다, create-erd.ts)
   */
  readonly contextOf?:
    ((schema: Schema, area: SubjectArea | undefined) => LayoutTabContext) | undefined;
  /** 전체 다시 배치의 결과를 받아 적용한 뒤. changed는 자리가 바뀐 테이블이 있었는가 */
  readonly arranged?: ((changed: boolean) => void) | undefined;
}

/** 요청에 싣는 탭 문맥(타입 배열, transfer) */
export interface LayoutTabContext {
  readonly obstacles: Float64Array;
  readonly obstacleBack: Uint8Array;
  readonly groupCollapsed: Uint8Array;
  readonly groupTitle: Float64Array;
}

export interface LayoutCoordinator {
  /** 위치 없는 테이블이 있으면 그 테이블 전부로 배치를 요청한다. 요청했으면 true */
  placePending(): boolean;
  /** 다시 배치: null이면 모든 테이블, 아니면 그 ID의 테이블. 요청했으면 true */
  relayout(tableIds: readonly string[] | null): boolean;
  /**
   * 겹침 풀기(SPEC-LAYOUT-001 REQ-LAY-030): null이면 지금 탭의 겹친 표 모두, 아니면 그 ID 가운데 겹친 표만 빼낸다.
   * 결과는 다시 배치와 같이 명령 하나(통째 판정 D-26). 요청했으면 true
   */
  fixOverlaps(tableIds: readonly string[] | null): boolean;
  stats(): LayoutStats;
  dispose(): void;
}

interface InFlight {
  readonly id: number;
  readonly kind: LayoutKind;
  /** 결과에는 ids만 읽는다(타입 배열은 transfer로 넘어가 비었을 수 있다) */
  readonly input: LayoutInput;
  readonly targets: readonly number[];
  /** pending 요청이 맡은 테이블 번호(새로 생긴 위치 없는 테이블이 이미 요청에 들었는지 볼 때) */
  readonly targetSet: ReadonlySet<number>;
  readonly index: ReadonlyMap<string, number>;
  /** 요청 시점 위치(위치 없으면 NaN). 이벤트 때 비교해 옮긴 테이블을 모은다 */
  readonly before: Float64Array;
  readonly moved: Set<string>;
  /** 요청 시점 테이블마다 그룹 ID(선택 배치·겹침 풀기의 통째 판정, D-26) */
  readonly groupAt: readonly (string | undefined)[];
  /** 요청 뒤 캔버스 물건·그룹·그룹 소속이 바뀌었는가(선택 배치·겹침 풀기는 결과 전체를 버린다, D-26) */
  contextChanged: boolean;
  /** 영역 탭의 다시 배치면 그 영역 ID: 입력은 소속만, 위치는 보이는 자리, 결과는 탭 자리(SPEC-AREA-001 design.md §3.3) */
  readonly areaId?: string;
}

// @MX:ANCHOR: [AUTO] 배치 결과 무효화 규칙(D-9) — 위치 없는 테이블 자동 배치(마운트·외부 교체·붙여넣기)와 relayout 공개 API가 모두 거친다
// @MX:REASON: 요청 번호·옮긴 테이블 집합의 판정 순서를 바꾸면 늦게 온 낡은 좌표가 사용자 이동·삭제·외부 교체를 덮는다(AC-ENG-020 (2)~(4))
export function createLayoutCoordinator(options: LayoutCoordinatorOptions): LayoutCoordinator {
  const { store, transport } = options;
  let seq = 0;
  let latest = 0;
  let requests = 0;
  let applied = 0;
  let discarded = 0;
  /** 연달아 실패한 수: 실패 뒤 위치 없는 테이블 다시 요청은 한 번만(계속 실패하면 멈춤) */
  let failures = 0;
  let disposed = false;
  const inflight = new Map<number, InFlight>();

  /** 영역 탭이면 그 영역의 소속만(모델 순서) 둔 스키마. 소속 사이 관계만 입력에 남는다(buildLayoutInput) */
  const scoped = (schema: Schema, area: SubjectArea | undefined): Schema => {
    if (area === undefined) return schema;
    const members = new Set(area.tableIds);
    return { ...schema, tables: schema.tables.filter((t) => members.has(t.id)) };
  };

  const request = (kind: LayoutKind, targets: number[], area?: SubjectArea): void => {
    const whole = store.getSchema();
    const schema = scoped(whole, area);
    const input = buildLayoutInput(schema, { sizeOf: (table) => options.sizeOf(table.id) });
    const n = input.ids.length;
    const positions = new Float64Array(2 * n);
    schema.tables.forEach((table, i) => {
      const at = visiblePosition(table, area);
      positions[2 * i] = at?.x ?? NaN;
      positions[2 * i + 1] = at?.y ?? NaN;
    });
    const id = ++seq;
    latest = id;
    requests++;
    inflight.set(id, {
      id,
      kind,
      input,
      targets,
      targetSet: new Set(targets),
      index: new Map(input.ids.map((tableId, i) => [tableId, i])),
      before: positions.slice(),
      moved: new Set(),
      groupAt: schema.tables.map((t) => t.groupId),
      contextChanged: false,
      ...(area === undefined ? {} : { areaId: area.id }),
    });
    // 선택 배치·겹침 풀기는 탭 문맥(물건·그룹 접힘·제목 상자)을 더 싣는다(design.md §13.3)
    const context =
      kind === 'selection' || kind === 'overlaps' ? options.contextOf?.(whole, area) : undefined;
    transport.post(
      {
        id,
        kind,
        width: input.width,
        height: input.height,
        edgeParent: input.edgeParent,
        edgeChild: input.edgeChild,
        cluster: input.cluster,
        tables: Int32Array.from(targets),
        positions,
        ...context,
      },
      (result) => finish(id, result),
    );
  };

  const unplacedIndices = (): number[] => {
    const out: number[] = [];
    store.getSchema().tables.forEach((t, i) => {
      if (t.position === undefined) out.push(i);
    });
    return out;
  };

  const placePending = (): boolean => {
    if (disposed) return false;
    const pending = unplacedIndices();
    if (pending.length === 0) return false;
    request('pending', pending);
    return true;
  };

  const finish = (id: number, positions: Float32Array | null): void => {
    const req = inflight.get(id);
    inflight.delete(id);
    if (disposed || req === undefined) return;
    if (id !== latest) {
      // 1. 더 새로운 요청이 시작된 뒤 도착한 결과는 버린다
      discarded++;
      return;
    }
    if (positions === null) {
      discarded++;
      failures++;
      if (failures === 1) placePending();
      return;
    }
    failures = 0;
    const ids = req.input.ids;
    const live = (i: number): boolean => {
      const tableId = ids[i] as string;
      return !req.moved.has(tableId) && options.tableOf(tableId) !== undefined;
    };
    let usable: number[];
    if (req.kind === 'selection' || req.kind === 'overlaps') {
      // D-26: 표마다 거르지 않고 통째로 판정한다. 옮긴 표(결과가 요청 위치와 다른 표)·대상 표 가운데 하나라도
      // 요청 뒤 옮겨졌거나 지워졌으면, 또는 물건·그룹·그룹 소속이 바뀌었으면 결과 전체를 버린다(다시 요청 없음)
      // 결과는 Float32Array라 요청 위치를 같은 정밀도로 바꿔 비교한다(정수 아닌 옛 위치가 "옮김"으로 잡히지 않게). NaN끼리는 같다
      const same = (k: number): boolean => {
        const a = Math.fround(req.before[k] as number);
        const b = positions[k] as number;
        return a === b || (a !== a && b !== b);
      };
      usable = ids.map((_, i) => i).filter((i) => !same(2 * i) || !same(2 * i + 1));
      if (req.contextChanged || ![...usable, ...req.targets].every(live)) {
        discarded++;
        usable = [];
      } else applied++;
    } else {
      applied++;
      // 2·3. 지금 있고 요청 뒤 옮기지 않은 테이블만
      usable = (req.kind === 'all' ? ids.map((_, i) => i) : req.targets).filter(live);
    }
    if (req.kind === 'pending') {
      const entries = usable.map((i) => ({
        tableId: ids[i] as string,
        x: positions[2 * i] as number,
        y: positions[2 * i + 1] as number,
      }));
      const placed = store.setAutoPositions(entries);
      if (placed.length > 0) options.autoApplied(placed);
    } else if (req.areaId !== undefined) {
      // 영역 탭 결과: 그 영역이 아직 있을 때만 탭 자리로 쓴다(지워졌으면 버림)
      const area = store.getSchema().subjectAreas.find((a) => a.id === req.areaId);
      if (area && usable.length > 0)
        store.execute(areaRelayoutCommand(req.input, positions, usable, area));
    } else if (usable.length > 0) {
      store.execute(relayoutCommand(req.input, positions, usable));
    }
    if (req.kind === 'all') {
      options.arranged?.(
        usable.some((i) =>
          [2 * i, 2 * i + 1].some((k) => Math.fround(req.before[k] as number) !== positions[k]),
        ),
      );
    }
    // 결과를 기다리는 사이 다른 요청에 밀려 남은 위치 없는 테이블(선택 다시 배치 등)
    if (inflight.size === 0) placePending();
  };

  // 요청 뒤 위치가 바뀐 테이블을 모은다(명령·실행 취소·외부 교체 모두 변경 이벤트로 온다. 자동 위치는 이벤트가 없다).
  // 위치 없는 테이블이 새로 생기면(외부 교체·붙여넣기·명령) 지금 요청에 없으면 다시 요청한다
  const unsubscribe = store.subscribe((event: ChangeEvent) => {
    if (disposed) return;
    // 선택 배치·겹침 풀기: 물건·그룹(접힘 포함)·그룹 소속이 바뀌면 결과 전체를 버린다(D-26)
    const contextTouched = [event.canvasObjects, event.groups].some(
      (c) => c.added.length + c.updated.length + c.removed.length > 0,
    );
    for (const req of inflight.values()) {
      if (req.kind !== 'selection' && req.kind !== 'overlaps') continue;
      req.contextChanged ||=
        contextTouched ||
        event.tables.updated.some((tableId) => {
          const i = req.index.get(tableId);
          return i !== undefined && options.tableOf(tableId)?.groupId !== req.groupAt[i];
        });
    }
    // 영역 탭 요청은 보이는 자리로 비교한다: 탭 자리 변경(updateSubjectArea)은 테이블 변경 이벤트가 아니므로 소속을 모두 본다
    for (const req of inflight.values()) {
      if (req.areaId === undefined) continue;
      const area = store.getSchema().subjectAreas.find((a) => a.id === req.areaId);
      for (const [tableId, i] of req.index) {
        const table = options.tableOf(tableId);
        if (req.moved.has(tableId) || table === undefined) continue;
        const now = visiblePosition(table, area);
        const bx = req.before[2 * i] as number;
        const by = req.before[2 * i + 1] as number;
        if (now === undefined ? !Number.isNaN(bx) : now.x !== bx || now.y !== by)
          req.moved.add(tableId);
      }
    }
    const touched = [...event.tables.added, ...event.tables.updated];
    if (touched.length === 0) return;
    for (const req of inflight.values()) {
      if (req.areaId !== undefined) continue;
      for (const tableId of event.tables.updated) {
        const i = req.index.get(tableId);
        if (i === undefined || req.moved.has(tableId)) continue;
        const now = options.tableOf(tableId)?.position;
        const bx = req.before[2 * i] as number;
        const by = req.before[2 * i + 1] as number;
        const same = now === undefined ? Number.isNaN(bx) : now.x === bx && now.y === by;
        if (!same) req.moved.add(tableId);
      }
    }
    const current = inflight.get(latest);
    const covered = (tableId: string): boolean => {
      if (current?.kind !== 'pending') return false;
      const i = current.index.get(tableId);
      return i !== undefined && current.targetSet.has(i);
    };
    const fresh = (tableId: string): boolean => {
      const table = options.tableOf(tableId);
      return table !== undefined && table.position === undefined && !covered(tableId);
    };
    if (touched.some(fresh)) placePending();
  });

  /** 다시 배치·겹침 풀기 공통: 영역 탭이면 소속만 넣고 결과는 탭 자리로(SPEC-AREA-001 REQ-AREA-007). 번호는 소속만 둔 입력의 번호다 */
  const scopedRequest = (kind: RelayoutTarget, tableIds: readonly string[] | null): boolean => {
    if (disposed) return false;
    const area = activeArea(store.getSchema());
    const schema = scoped(store.getSchema(), area);
    if (tableIds === null) {
      if (schema.tables.length === 0) return false;
      request(kind, [], area);
      return true;
    }
    const wanted = new Set(tableIds);
    const targets: number[] = [];
    schema.tables.forEach((t, i) => {
      if (wanted.has(t.id)) targets.push(i);
    });
    if (targets.length === 0) return false;
    request(kind, targets, area);
    return true;
  };

  return {
    placePending,
    relayout: (tableIds) => scopedRequest(tableIds === null ? 'all' : 'selection', tableIds),
    fixOverlaps: (tableIds) => scopedRequest('overlaps', tableIds),
    stats: () => ({ requests, applied, discarded, inFlight: inflight.size, mode: transport.mode }),
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      inflight.clear();
      transport.dispose();
    },
  };
}
