// 저장소: 명령 실행, 트랜잭션, 실행 취소·다시 실행, 변경 이벤트, 외부 스키마 교체, 자동 위치 설정
// (REQ-CORE-010·011·012, design.md §5, §9.3).
import { CommandContext, IndexCache, Rejected, sameValue } from './commands/context.js';
import type { LineTargetBoxes } from './commands/context.js';
import { diffSchema, prepareSchema, withSubjectArea } from './commands/diff.js';
import { summarizeOps } from './commands/events.js';
import { runCommand } from './commands/handlers.js';
import { Draft, IdPositions, invertOps } from './commands/ops.js';
import type { PrimitiveOp } from './commands/ops.js';
import type {
  ChangeCause,
  ChangeEvent,
  ChangeListener,
  Command,
  CommandResult,
  Store,
  Transaction,
} from './commands/types.js';
import type { Schema, ViewSettings } from './types.js';

/** 명령 한 번의 결과: 기록에 오르는 연산과, 기록 밖 활성 주제 영역이 바뀌었는지 */
interface Attempted {
  readonly ops: PrimitiveOp[];
  readonly areaChanged: boolean;
}

/** 탭(활성 주제 영역)만 바꾸는 저장소 안쪽 통로. 공개 Store 타입에는 없다(SPEC-AREA-001 B3: 공개 함수 목록 그대로) */
const areaSetters = new WeakMap<Store, (areaId: string | undefined) => ChangeEvent | null>();

/** 저장소마다 선 끝 대상의 그린 외곽 공급자(엔진이 렌더 데이터로 건다). 공개 Store 타입에는 없다 */
const drawnBoxes = new WeakMap<Store, { current: LineTargetBoxes | null }>();

/**
 * 선 끝을 자유 끝으로 바꿀 때 쓸 "지금 그린 대상 외곽" 공급자를 건다(SPEC-CANVAS-001 design.md §3, M6).
 * null이면 모델 값으로 어림한다(헤드리스)
 */
export function setLineTargetBoxes(store: Store, boxes: LineTargetBoxes | null): void {
  const slot = drawnBoxes.get(store);
  if (slot === undefined) throw new Error('erd-js internal error: not a store from createStore');
  slot.current = boxes;
}

/**
 * 기록 없이 활성 주제 영역을 바꾼다(에디터 setView의 탭 몫, SPEC-AREA-001 design.md §3.1). 바뀌면 cause 'view' 알림 하나를 내고
 * 그 알림을, 같으면 null을 돌려준다. 영역이 모델에 있는지는 부르는 쪽이 본다
 */
export function setActiveSubjectArea(store: Store, areaId: string | undefined): ChangeEvent | null {
  const set = areaSetters.get(store);
  if (set === undefined) throw new Error('erd-js internal error: not a store from createStore');
  return set(areaId);
}

function withoutArea(view: unknown): unknown {
  if (typeof view !== 'object' || view === null || !Object.hasOwn(view, 'subjectAreaId'))
    return view;
  const rest = { ...(view as ViewSettings) };
  delete rest.subjectAreaId;
  return rest;
}

/** 기록에 올릴 연산: 보기 설정 연산에서 subjectAreaId를 빼고, 빼서 같아진 연산은 버린다 */
function historyOps(ops: readonly PrimitiveOp[]): PrimitiveOp[] {
  const out: PrimitiveOp[] = [];
  for (const op of ops) {
    if (op.type !== 'set' || op.target.kind !== 'schema' || op.field !== 'view') {
      out.push(op);
      continue;
    }
    const before = withoutArea(op.before);
    const after = withoutArea(op.after);
    if (!sameValue(before, after)) out.push({ ...op, before, after });
  }
  return out;
}

const viewEvent = (): ChangeEvent => ({ ...summarizeOps('view', []), view: true });

interface OpenTransaction {
  open: boolean;
  readonly ops: PrimitiveOp[];
  /** 명령마다 알림(SPEC-EDIT-001 design.md §5.2): 명령마다 이벤트를 내고, 닫을 때는 기록만 한다 */
  readonly live: boolean | undefined;
}

// @MX:ANCHOR: [AUTO] 저장소 진입점 — 엔진(편집·드래그·배치 결과), UI(속성 패널·실행 취소 버튼), 호스트(외부 교체·구독)가 모두 이 객체를 통해 모델을 바꾸고 읽는다.
// @MX:REASON: 실행 취소 기록·변경 이벤트·자동 위치 상태가 이 클로저 하나에 모여 있다. 순서 규칙(열린 트랜잭션 먼저 닫기, 이벤트 대기열)을 바꾸면 모든 호출자의 관찰 순서가 바뀐다.
// @MX:WARN: [AUTO] 재진입 — 구독자가 이벤트 안에서 다시 명령을 실행할 수 있다. 상태는 즉시 바뀌지만 이벤트는 대기열로 도착 순서대로 전달한다.
// @MX:REASON: 대기열 없이 바로 부르면 바깥 이벤트를 아직 받지 못한 구독자가 안쪽 이벤트를 먼저 받아, 변경 순서를 거꾸로 보게 된다.
export function createStore(initial: Schema): Store {
  const positions = new IdPositions();
  const indexCache = new IndexCache();
  let current = prepareSchema(initial);
  const undoStack: PrimitiveOp[][] = [];
  const redoStack: PrimitiveOp[][] = [];
  const listeners: ChangeListener[] = [];
  const pending: ChangeEvent[] = [];
  let emitting = false;
  let openTx: OpenTransaction | null = null;
  // @MX:NOTE: [AUTO] 자동 위치 상태 — 위치가 자동 위치 설정 경로로만 정해진 테이블. 사용자 명령·실행 취소·교체가 그 테이블의 위치나
  // 존재를 건드리면 빠진다. 위치가 없거나 이 집합에 있는 테이블만 자동 위치를 받는다(늦게 도착한 배치 결과가 사용자 이동을 덮지 않음).
  const autoPlaced = new Set<string>();
  const boxes: { current: LineTargetBoxes | null } = { current: null };

  function context(): { draft: Draft; ctx: CommandContext } {
    const draft = new Draft(current, positions);
    return { draft, ctx: new CommandContext(draft, positions, indexCache, boxes.current) };
  }

  // @MX:WARN: [AUTO] 활성 주제 영역(view.subjectAreaId)은 스키마 안에 있지만 실행 취소 기록 밖이다(SPEC-AREA-001 design.md §3.1).
  // 명령은 연산을 다 적용한 뒤 그 값을 기록 없이 남기고(historyOps가 기록 몫에서 뺌), 실행 취소·다시 실행·취소는 연산을 적용한 뒤
  // 적용 전 값을 다시 덧씌운다(applyOps). 그 뒤 영역이 없어졌으면 settleArea가 지우고 'view' 알림을 낸다
  // @MX:REASON: 기록 연산에 subjectAreaId가 남으면 실행 취소가 탭을 되돌리고(REQ-AREA-004 위반), 덧씌우기를 빼면 보기 설정 실행 취소가
  // 탭을 지운다. 탭만 바꾼 명령이 기록 단계를 만들거나 다시 실행 목록을 비우면 AC-AREA-004 (1)(4)(17)이 깨진다
  /** 명령을 적용해 본다. 거부되면 상태를 바꾸지 않고 이유를 돌려준다 */
  function attempt(command: Command): Attempted | Rejected {
    const { draft, ctx } = context();
    try {
      runCommand(ctx, command);
    } catch (error) {
      if (error instanceof Rejected) return error;
      throw error;
    }
    const areaBefore = current.view?.subjectAreaId;
    current = draft.schema;
    forgetAutoPlaced(ctx.ops);
    return {
      ops: historyOps(ctx.ops),
      areaChanged: current.view?.subjectAreaId !== areaBefore,
    };
  }

  function applyOps(ops: readonly PrimitiveOp[]): void {
    const area = current.view?.subjectAreaId;
    const draft = new Draft(current, positions);
    for (const op of ops) draft.apply(op);
    current = withSubjectArea(draft.schema, area);
    forgetAutoPlaced(ops);
  }

  /** 활성 영역이 모델에 없으면(예: 영역 추가를 실행 취소) 기록 없이 지우고 'view' 알림을 낸다 */
  function settleArea(): void {
    const area = current.view?.subjectAreaId;
    if (area === undefined || current.subjectAreas.some((a) => a.id === area)) return;
    current = withSubjectArea(current, undefined);
    emit(viewEvent());
  }

  function forgetAutoPlaced(ops: readonly PrimitiveOp[]): void {
    if (autoPlaced.size === 0) return;
    for (const op of ops) {
      if (op.type === 'set') {
        if (op.target.kind === 'table' && op.field === 'position') autoPlaced.delete(op.target.id);
        else if (op.target.kind === 'schema' && op.field === 'tables') autoPlaced.clear();
      } else if ((op.type === 'add' || op.type === 'remove') && op.collection.kind === 'tables') {
        autoPlaced.delete(op.value.id);
      }
    }
  }

  function record(ops: PrimitiveOp[], cause: ChangeCause): ChangeEvent {
    undoStack.push(ops);
    redoStack.length = 0;
    const event = summarizeOps(cause, ops);
    emit(event);
    return event;
  }

  function emit(event: ChangeEvent): void {
    pending.push(event);
    if (emitting) return;
    emitting = true;
    let failure: { error: unknown } | null = null;
    try {
      for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
        for (const listener of listeners.slice()) {
          try {
            listener(next);
          } catch (error) {
            failure ??= { error };
          }
        }
      }
    } finally {
      emitting = false;
    }
    if (failure !== null) throw failure.error;
  }

  // @MX:NOTE: [AUTO] 도착 순서 규칙(REQ-CORE-011) — 열린 트랜잭션이 있을 때 다른 동작(명령·실행 취소·다시 실행·교체·새 트랜잭션)이 오면
  // 그 트랜잭션을 먼저 닫아(이벤트 하나, 기록 한 단계) 그 동작보다 앞에 둔다. 닫힌 트랜잭션 핸들의 execute는 TRANSACTION_CLOSED로 거부된다.
  function closeOpenTransaction(): void {
    if (openTx !== null) commit(openTx);
  }

  function commit(tx: OpenTransaction): ChangeEvent | null {
    if (!tx.open) return null;
    tx.open = false;
    openTx = null;
    if (tx.ops.length === 0) return null;
    if (!tx.live) return record(tx.ops, 'command');
    // 명령마다 알림을 이미 냈으므로 기록만 한다(다시 실행 목록은 명령 때 비웠다)
    undoStack.push(tx.ops);
    return summarizeOps('command', tx.ops);
  }

  const store: Store = {
    getSchema: () => current,
    getIndex: () => indexCache.get(current),

    execute(command) {
      closeOpenTransaction();
      const result = attempt(command);
      if (result instanceof Rejected) return { ok: false, reason: result.reason };
      // 기록 몫이 없으면(탭만 바뀜) 기록·'command' 알림 없이 'view' 알림만 낸다. 다시 실행 목록도 그대로다
      const event = result.ops.length === 0 ? null : record(result.ops, 'command');
      if (result.areaChanged) emit(viewEvent());
      return { ok: true, event };
    },

    beginTransaction(live): Transaction {
      closeOpenTransaction();
      const tx: OpenTransaction = { open: true, ops: [], live };
      openTx = tx;
      return {
        get open() {
          return tx.open;
        },
        execute(command): CommandResult {
          if (!tx.open) {
            return {
              ok: false,
              reason: { code: 'TRANSACTION_CLOSED', message: 'The transaction is already closed' },
            };
          }
          const result = attempt(command);
          if (result instanceof Rejected) return { ok: false, reason: result.reason };
          tx.ops.push(...result.ops);
          let event: ChangeEvent | null = null;
          if (tx.live && result.ops.length > 0) {
            redoStack.length = 0;
            event = summarizeOps('command', result.ops);
            emit(event);
          }
          if (result.areaChanged) emit(viewEvent());
          return { ok: true, event };
        },
        commit: () => commit(tx),
        cancel() {
          if (!tx.open) return;
          tx.open = false;
          openTx = null;
          const inverse = invertOps(tx.ops);
          applyOps(inverse);
          if (tx.live && inverse.length > 0) emit(summarizeOps('command', inverse));
          settleArea();
        },
      };
    },

    undo() {
      closeOpenTransaction();
      const ops = undoStack.pop();
      if (ops === undefined) return null;
      const inverse = invertOps(ops);
      applyOps(inverse);
      redoStack.push(ops);
      const event = summarizeOps('undo', inverse);
      emit(event);
      settleArea();
      return event;
    },

    redo() {
      closeOpenTransaction();
      const ops = redoStack.pop();
      if (ops === undefined) return null;
      applyOps(ops);
      undoStack.push(ops);
      const event = summarizeOps('redo', ops);
      emit(event);
      settleArea();
      return event;
    },

    // 열린 트랜잭션은 닫히기 전까지 실행 취소 기록에 오르지 않는다(design.md §5.1).
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,

    setSchema(schema, keepPositions = false) {
      const next = prepareSchema(schema);
      closeOpenTransaction();
      const { draft, ctx } = context();
      diffSchema(ctx, next, (tableId) => keepPositions || autoPlaced.has(tableId));
      // 차이가 없으면 교체할 것이 없다. 기록도 그대로 둔다(같은 내용을 다시 넣는 호스트 왕복이 실행 취소를 지우지 않게).
      if (ctx.ops.length === 0) return null;
      current = draft.schema;
      forgetAutoPlaced(ctx.ops);
      undoStack.length = 0;
      redoStack.length = 0;
      const event = summarizeOps('replace', ctx.ops);
      emit(event);
      return event;
    },

    setAutoPositions(entries) {
      const applied = new Set<string>();
      const draft = new Draft(current, positions);
      for (const entry of entries) {
        const { tableId, x, y } = entry;
        if (typeof tableId !== 'string' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const index = positions.indexOf(draft.schema.tables, tableId);
        const table = draft.schema.tables[index];
        if (table === undefined) continue;
        if (table.position !== undefined && !autoPlaced.has(tableId)) continue;
        draft.apply({
          type: 'set',
          target: { kind: 'table', id: tableId },
          field: 'position',
          before: table.position,
          after: { x, y },
        });
        autoPlaced.add(tableId);
        applied.add(tableId);
      }
      current = draft.schema;
      return [...applied];
    },

    subscribe(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
  };
  drawnBoxes.set(store, boxes);
  areaSetters.set(store, (areaId) => {
    closeOpenTransaction();
    const next = withSubjectArea(current, areaId);
    if (next === current) return null;
    current = next;
    const event = viewEvent();
    emit(event);
    return event;
  });
  return store;
}
