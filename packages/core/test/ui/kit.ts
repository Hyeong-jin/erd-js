// SPEC-UI-001 M3 내장 부품 단위 시험 도구 (happy-dom).
// happy-dom에는 WebGL2가 없어 createErd가 headless 에디터를 만든다(명령·실행 취소·보기 설정·형식·변경 알림은 실제로 동작).
// 화면이 필요한 공개 API(선택, 이름 사각형, 화면 상태, 알림 selectionchange·hover·focuschange·viewportchange)는 이 도구가
// 같은 에디터 객체 위에 흉내 낸다. 부품은 공개 API만 쓰므로 흉내 낸 값으로 부품 동작을 볼 수 있다. 실제 브라우저 동작은 e2e가 본다.
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type {
  CellRect,
  EditTransaction,
  EditorEventMap,
  EditorEventName,
  FocusValue,
  ScreenRect,
} from '../../src/editor/types.js';
import type { Schema } from '../../src/model/types.js';
import { mountUi, type UiHandle, type UiOptions } from '../../src/ui/index.js';

/** design.md §3 기준 상태 S0의 모델(단위 시험용) */
export function s0Schema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: '회원',
        position: { x: 0, y: 0 },
        columns: [
          {
            id: 'member.member_id',
            physicalName: 'member_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'member.email',
            physicalName: 'email',
            dataType: 'VARCHAR',
            length: 255,
            nullable: false,
            primaryKey: false,
            comment: '로그인 이메일',
          },
        ],
      },
      {
        id: 'orders',
        physicalName: 'orders',
        logicalName: '주문',
        position: { x: 400, y: 0 },
        columns: [
          {
            id: 'orders.order_id',
            physicalName: 'order_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'orders.memo',
            physicalName: 'memo',
            dataType: 'VARCHAR',
            length: 100,
            nullable: true,
            primaryKey: false,
            comment: '메모',
          },
          {
            id: 'orders.member_id',
            physicalName: 'member_id',
            dataType: 'INT',
            nullable: false,
            primaryKey: false,
          },
        ],
      },
    ],
    relationships: [
      {
        id: 'r1',
        name: '주문자',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        childColumnIds: ['orders.member_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [
      { id: 'sa1', name: 'sa1', tableIds: ['member'] },
      { id: 'sa2', name: 'sa2', tableIds: [] },
    ],
  };
}

export interface Kit {
  readonly root: HTMLElement;
  readonly host: HTMLElement;
  readonly editor: ErdEditor;
  readonly ui: UiHandle;
  /** 공개 API 호출 기록(이름, 인자). 시험이 부르는 흉내 함수(select 등)는 기록하지 않는다 */
  readonly calls: { name: string; args: unknown[] }[];
  /** 선택을 바꾸고 selectionchange를 낸다(엔진의 포인터·키보드 선택 흉내) */
  select(ids: string[]): void;
  emit<K extends EditorEventName>(type: K, value: EditorEventMap[K]): void;
  /** getNameRect가 돌려줄 사각형(없으면 null) */
  readonly nameRects: Map<string, ScreenRect>;
  /**
   * SPEC-UI-003 M2: getCellRect가 돌려줄 사각형. 키는 `컬럼 ID|칸`. 없으면 이름 칸(name)은 nameRects의 사각형(virtual false), 그 밖은 null
   */
  readonly cellRects: Map<string, CellRect>;
  /** SPEC-UI-003 M2: getElementRect가 돌려줄 사각형(없으면 null) */
  readonly elementRects: Map<string, ScreenRect>;
  /**
   * SPEC-EDIT-001 M1: 마지막으로 연 편집 묶음이 열려 있는가. 손잡이 호출은 calls에 `tx.execute`·`tx.commit`·`tx.cancel`로 남는다
   */
  openTransaction(): boolean;
  /** SPEC-EDIT-001 M1: 실행 취소 단계 수. 모두 되돌려 세고 다시 실행해 원래대로 둔다(열린 묶음이 있으면 먼저 기록된다) */
  undoDepth(): number;
  /** 다음 프레임까지 기다린다(부품의 프레임 묶음 반영) */
  frame(): Promise<void>;
  /**
   * SPEC-UI-005: 상자 대역(boxes 옵션)을 쓸 때 kit이 대신한 ResizeObserver 콜백을 모두 부른다(크기 변화 흉내).
   * 상자 대역이 없으면 아무것도 하지 않는다
   */
  resize(): void;
  part(name: string): HTMLElement;
  destroy(): void;
}

/** 캔버스 호스트 1000×700 흉내(happy-dom은 배치를 계산하지 않는다) */
function sizeHost(host: HTMLElement): void {
  Object.defineProperty(host, 'clientWidth', { value: 1000, configurable: true });
  Object.defineProperty(host, 'clientHeight', { value: 700, configurable: true });
}

/** 이 시험 파일의 기본 배치(옵션 ui가 이긴다). 안 부르면 제품의 기본값(붙박이)이다 */
let arrangement: UiOptions = {};
export const preferFloating = (): void => {
  arrangement = { arrangement: 'floating' };
};

const SPY_SKIP = new Set(['on', 'release']);

export function mountKit(
  options: {
    schema?: Schema;
    readOnly?: boolean;
    ui?: UiOptions;
    /** SPEC-UI-002 M2: 루트·캔버스 호스트를 문서에 넣은 뒤, mount 전에 더할 옵션을 만든다(예: 루트 앞·안의 툴바 컨테이너) */
    prepare?: (root: HTMLElement, host: HTMLElement) => UiOptions;
    /**
     * SPEC-UI-005 (나): happy-dom은 배치를 하지 않으므로 getBoundingClientRect를 프로토타입 수준에서 대신한다. 키는 부품 이름
     * (`[data-erd-part]` 값) 또는 'canvas'(캔버스 호스트). 붙이는 도중에 재므로 요소별이 아니라 프로토타입 대역이다. 시험이 맵을 고치면
     * 다음 재기부터 그 값을 쓴다. 이 옵션을 주면 ResizeObserver도 kit 대역(resize()로 콜백을 부름)으로 바꾼다. 둘 다 destroy에서 되돌린다
     */
    boxes?: Map<string, BoxStub>;
    /** SPEC-UI-005 (다): 감시를 건 뒤, 붙이기 전에 엔진을 받는다(예: 붙이기 전 setViewInsets) */
    beforeMount?: (editor: ErdEditor) => void;
  } = {},
): Kit {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  sizeHost(host);
  const editor = createErd(host, {
    schema: options.schema ?? s0Schema(),
    readOnly: options.readOnly === true,
  });
  // WebGL2가 있는 엔진은 캔버스 호스트를 탭 순서 한 자리로 둔다(design.md §1). 미지원 경로인 happy-dom에서는 직접 둔다
  if (!host.hasAttribute('tabindex')) host.tabIndex = 0;
  const calls: { name: string; args: unknown[] }[] = [];
  let selection: string[] = [];
  const listeners = new Map<EditorEventName, Set<(v: never) => void>>();
  const nameRects = new Map<string, ScreenRect>();
  const cellRects = new Map<string, CellRect>();
  const elementRects = new Map<string, ScreenRect>();
  let viewport = { x: -200, y: -250, zoom: 1 };
  // 엔진 키보드 초점 흉내(SPEC-ENGINE-001 design.md §6.3): ID를 받으면 테이블은 테이블 수준, 컬럼은 그 테이블 안,
  // 관계는 자식 테이블 안. 초점 값을 받으면 그대로 쓴다. 선택은 바꾸지 않는다
  let focus: FocusValue | null = null;
  const realOn = editor.on.bind(editor);
  const emit = <K extends EditorEventName>(type: K, value: EditorEventMap[K]): void => {
    for (const fn of [...(listeners.get(type) ?? [])])
      (fn as (v: EditorEventMap[K]) => void)(value);
  };
  const fake: Partial<ErdEditor> = {
    getSelection: () => [...selection],
    clearSelection() {
      if (selection.length === 0) return;
      selection = [];
      emit('selectionchange', []);
    },
    getNameRect: (id) => nameRects.get(id) ?? null,
    getCellRect(id, field) {
      const cell = cellRects.get(`${id}|${field}`);
      if (cell) return { ...cell };
      const name = field === 'name' ? nameRects.get(id) : undefined;
      return name ? { ...name, virtual: false } : null;
    },
    getElementRect: (id) => elementRects.get(id) ?? null,
    getViewport: () => ({ ...viewport }),
    setViewport(v) {
      viewport = { x: v.x, y: v.y, zoom: v.zoom };
      emit('viewportchange', { ...viewport });
    },
    zoomBy(f) {
      const cx = viewport.x + 500 / viewport.zoom;
      const cy = viewport.y + 350 / viewport.zoom;
      const zoom = viewport.zoom * f;
      fake.setViewport?.({ x: cx - 500 / zoom, y: cy - 350 / zoom, zoom });
    },
    focusElement(id) {
      selection = [id];
      emit('selectionchange', [id]);
      return true;
    },
    getFocus: () => (focus ? { ...focus } : null),
    setFocus(target) {
      if (typeof target !== 'string') focus = { ...target };
      else {
        const schema = JSON.parse(editor.serialize('json')) as Schema;
        const rel = schema.relationships.find((r) => r.id === target);
        const table = schema.tables.find((t) => t.columns.some((c) => c.id === target));
        focus = rel
          ? { kind: 'relationship', id: target, level: 'inner', tableId: rel.childTableId }
          : table
            ? { kind: 'column', id: target, level: 'inner', tableId: table.id }
            : { kind: 'table', id: target, level: 'table', tableId: null };
      }
      emit('focuschange', { ...focus });
    },
    describeSelection: () => (selection.length === 0 ? 'none' : `selected ${selection.join(',')}`),
    drawOverview: (rect) =>
      rect ? { x: -100, y: -100, width: rect.width * 2, height: rect.height * 2 } : null,
    on: ((type: EditorEventName, listener: (v: never) => void) => {
      if (type === 'change') return realOn('change', listener as never);
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(listener);
      return () => set.delete(listener);
    }) as ErdEditor['on'],
  };
  Object.assign(editor, fake);
  // 공개 API 감시: 부품이 부른 호출을 차례로 기록한다
  for (const name of Object.keys(editor) as (keyof ErdEditor)[]) {
    if (SPY_SKIP.has(name)) continue;
    const original = editor[name] as (...a: unknown[]) => unknown;
    (editor as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      calls.push({ name, args });
      return original.apply(editor, args);
    };
  }
  // SPEC-EDIT-001 M1: 편집 묶음 손잡이 호출도 기록한다(내장 UI가 같은 손잡이 객체를 쓰도록 감싼 객체를 돌려준다)
  let lastTx: EditTransaction | null = null;
  const begin = editor.beginTransaction;
  editor.beginTransaction = () => {
    const t = begin();
    lastTx = t;
    return {
      get open() {
        return t.open;
      },
      execute(command) {
        calls.push({ name: 'tx.execute', args: [command] });
        return t.execute(command);
      },
      commit() {
        calls.push({ name: 'tx.commit', args: [] });
        return t.commit();
      },
      cancel() {
        calls.push({ name: 'tx.cancel', args: [] });
        return t.cancel();
      },
    };
  };
  const restoreBoxes = options.boxes ? stubBoxes(options.boxes, host) : null;
  options.beforeMount?.(editor);
  const ui = mountUi(editor, { ...arrangement, ...options.ui, ...options.prepare?.(root, host) });
  let destroyed = false;
  return {
    root,
    host,
    editor,
    ui,
    calls,
    nameRects,
    cellRects,
    elementRects,
    openTransaction: () => lastTx?.open === true,
    undoDepth() {
      let n = 0;
      while (editor.undo()) n++;
      for (let i = 0; i < n; i++) editor.redo();
      return n;
    },
    select(ids) {
      selection = [...ids];
      emit('selectionchange', [...ids]);
    },
    emit,
    frame: () => new Promise((r) => window.requestAnimationFrame(() => r())),
    resize() {
      for (const cb of [...observerCallbacks]) cb();
    },
    part(name) {
      const found = root.querySelector<HTMLElement>(`[data-erd-part="${name}"]`);
      if (!found) throw new Error(`no part ${name}`);
      return found;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try {
        ui.destroy();
        editor.release();
        root.remove();
      } finally {
        restoreBoxes?.();
      }
    },
  };
}

/** 상자 대역 값(CSS px, 뷰포트 기준) */
export interface BoxStub {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** kit 대역 ResizeObserver의 콜백(resize()가 부른다) */
const observerCallbacks = new Set<() => void>();

/** getBoundingClientRect·ResizeObserver 대역을 건다. 되돌리는 함수를 돌려준다 */
function stubBoxes(boxes: Map<string, BoxStub>, canvasHost: HTMLElement): () => void {
  const proto = Element.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'getBoundingClientRect');
  const originalObserver = window.ResizeObserver;
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: Element): DOMRect {
      const key = this === canvasHost ? 'canvas' : this.getAttribute('data-erd-part');
      const b = (key && boxes.get(key)) || { top: 0, left: 0, width: 0, height: 0 };
      return {
        x: b.left,
        y: b.top,
        top: b.top,
        left: b.left,
        width: b.width,
        height: b.height,
        right: b.left + b.width,
        bottom: b.top + b.height,
        toJSON: () => ({}),
      } as DOMRect;
    },
  });
  class KitResizeObserver {
    private readonly cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
    }
    observe(): void {
      observerCallbacks.add(this.cb);
    }
    unobserve(): void {}
    disconnect(): void {
      observerCallbacks.delete(this.cb);
    }
  }
  window.ResizeObserver = KitResizeObserver as unknown as typeof ResizeObserver;
  return () => {
    if (original) Object.defineProperty(proto, 'getBoundingClientRect', original);
    window.ResizeObserver = originalObserver;
    observerCallbacks.clear();
  };
}

/** 지금 모델(JSON) */
export const modelOf = (editor: ErdEditor): Schema =>
  JSON.parse(editor.serialize('json')) as Schema;

/** 키 이벤트를 보낸다(isComposing·keyCode·수정 키를 정할 수 있다) */
export function key(
  target: HTMLElement,
  keyName: string,
  init: {
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
  } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: keyName,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  target.dispatchEvent(event);
  return event;
}

/** 입력칸 값을 바꾸고 input 이벤트를 보낸다 */
export function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
