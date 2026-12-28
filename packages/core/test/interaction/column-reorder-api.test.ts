import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { ErdEditor } from '../../src/editor/types.js';
import type { Column, Schema } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

// SPEC-UI-003 M5 AC-TED-005 (22)(23) startColumnReorder 계약(design.md §16.3, SPEC-ENGINE-001 개정 E11).
// 가짜 DOM 호스트: 캔버스 왼쪽 위 = 클라이언트 (10, 20), 화면 상태 (-40, -60, 배율 1) → 화면 = 월드 + (40, 60).

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

/** S0(design.md §3): member(member_id PK, email), orders(order_id PK, memo, member_id) */
const s0 = (collapsed = false): Schema => ({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      position: { x: 0, y: 0 },
      columns: [
        col('member', 'member_id', 'INT', { primaryKey: true }),
        col('member', 'email', 'VARCHAR', { length: 255 }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      position: { x: 400, y: 0 },
      ...(collapsed ? { collapsed: true } : {}),
      columns: [
        col('orders', 'order_id', 'INT', { primaryKey: true }),
        col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true }),
        col('orders', 'member_id', 'INT'),
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
});

function mount(options: { readOnly?: boolean; schema?: Schema } = {}) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: options.schema ?? s0(),
    readOnly: options.readOnly === true,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  editor.setViewport({ x: -40, y: -60, zoom: 1 });
  host.flush();
  const changes: string[] = [];
  editor.on('change', (e) => changes.push(e.cause));
  const focused: number[] = [];
  const container = host.container as unknown as { focus: (o?: unknown) => void };
  container.focus = () => focused.push(1);
  const canvas = host.canvas() as unknown as {
    send: (type: string, e: Record<string, unknown>) => unknown;
    hasPointerCapture: (id: number) => boolean;
    setPointerCapture: (id: number) => void;
  };
  return { host, editor, internals: internals as EditorInternals, changes, focused, canvas };
}
type M = ReturnType<typeof mount>;

/** 요소 사각형 가운데의 클라이언트 좌표(캔버스 왼쪽 위 = (10, 20)) */
function centerOf(editor: ErdEditor, id: string): { clientX: number; clientY: number } {
  const r = editor.getElementRect(id);
  if (!r) throw new Error(`no rect ${id}`);
  return { clientX: 10 + r.x + r.width / 2, clientY: 20 + r.y + r.height / 2 };
}
/** 손잡이 누름 흉내: 시험 요소의 pointerdown 이벤트(주 버튼, 활성 포인터) */
const pressEvent = (
  at: { clientX: number; clientY: number },
  extra: Record<string, unknown> = {},
): PointerEvent =>
  ({
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    ...at,
    ...extra,
  }) as unknown as PointerEvent;
const pointer = (m: M, type: string, at: { clientX: number; clientY: number }) =>
  m.canvas.send(type, { pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, ...at });
const orderOf = (editor: ErdEditor, tableId: string): string[] =>
  (JSON.parse(editor.serialize('json')) as Schema).tables
    .find((t) => t.id === tableId)
    ?.columns.map((c) => c.physicalName) ?? [];
/** 옆의 직렬화(화면 상태·선택·초점) */
const snapshot = (editor: ErdEditor) => ({
  json: editor.serialize('json'),
  selection: editor.getSelection(),
  focus: editor.getFocus(),
  viewport: editor.getViewport(),
});

describe('AC-TED-005 (22)(23) startColumnReorder', () => {
  it('(22) 시험 요소의 pointerdown으로 시작해 캔버스에서 T2.member_id 줄까지 끌어 놓으면 moveColumn 하나(order_id, member_id, memo). 시작 때 선택·초점 그대로, 캡처·컨테이너 초점', () => {
    const m = mount();
    m.editor.setFocus('orders.order_id');
    const before = { selection: m.editor.getSelection(), focus: m.editor.getFocus() };
    const ok = m.editor.startColumnReorder(
      'orders.memo',
      pressEvent(centerOf(m.editor, 'orders.memo')),
    );
    expect(ok).toBe(true);
    expect(m.editor.getSelection()).toEqual(before.selection);
    expect(m.editor.getFocus()).toEqual(before.focus);
    expect(m.canvas.hasPointerCapture(1)).toBe(true);
    expect(m.focused.length).toBe(1);
    expect(m.internals.interaction.state.mode).toBe('reordering');
    const target = centerOf(m.editor, 'orders.member_id');
    pointer(m, 'pointermove', target);
    pointer(m, 'pointerup', target);
    expect(m.changes).toEqual(['command']);
    expect(orderOf(m.editor, 'orders')).toEqual(['order_id', 'member_id', 'memo']);
    expect(m.canvas.hasPointerCapture(1)).toBe(false);
    // 같은 스키마에서 캔버스 안 순서 구역(행 왼쪽 끝 + 16px)에서 같은 끌기를 한 에디터와 직렬화가 같다
    const n = mount();
    const row = n.editor.getElementRect('orders.memo');
    if (!row) throw new Error('no row');
    const zone = { clientX: 10 + row.x + 16, clientY: 20 + row.y + row.height / 2 };
    pointer(n, 'pointerdown', zone);
    pointer(n, 'pointermove', target);
    pointer(n, 'pointerup', target);
    expect(n.editor.serialize('json')).toBe(m.editor.serialize('json'));
    m.editor.undo();
    expect(orderOf(m.editor, 'orders')).toEqual(['order_id', 'memo', 'member_id']);
  });

  it('(19) 움직이지 않고 놓으면 명령 0개이고 초점·선택 그대로(칸 누름으로 보지 않음)', () => {
    const m = mount();
    const at = centerOf(m.editor, 'orders.memo');
    const before = snapshot(m.editor);
    expect(m.editor.startColumnReorder('orders.memo', pressEvent(at))).toBe(true);
    pointer(m, 'pointerup', at);
    expect(m.changes).toEqual([]);
    expect(snapshot(m.editor)).toEqual(before);
  });

  it('(19) 키 영역으로 끌어 놓으면 명령 0개(영역 제한)', () => {
    const m = mount();
    expect(
      m.editor.startColumnReorder('orders.memo', pressEvent(centerOf(m.editor, 'orders.memo'))),
    ).toBe(true);
    const key = centerOf(m.editor, 'orders.order_id');
    pointer(m, 'pointermove', key);
    pointer(m, 'pointerup', key);
    expect(m.changes).toEqual([]);
  });

  it('(19) 끄는 동안 Escape는 명령 없이 끝내고 그 뒤 포인터를 움직여도 끌기가 이어지지 않는다', () => {
    const m = mount();
    m.editor.startColumnReorder('orders.memo', pressEvent(centerOf(m.editor, 'orders.memo')));
    const target = centerOf(m.editor, 'orders.member_id');
    pointer(m, 'pointermove', target);
    m.host.containerEvents.send('keydown', { key: 'Escape' });
    expect(m.internals.interaction.state.mode).toBe('idle');
    pointer(m, 'pointermove', target);
    pointer(m, 'pointerup', target);
    expect(m.changes).toEqual([]);
    expect(orderOf(m.editor, 'orders')).toEqual(['order_id', 'memo', 'member_id']);
  });

  // SPEC-CANVAS-001 후속: 웹뷰는 마우스 놓음 대신 pointercancel을 보내기도 해서, 마우스·펜의 pointercancel은 마지막 점에서 놓는다
  // (controller.ts pointerCancel). 터치만 되돌린다. 끝난 뒤 포인터를 움직여도 끌기가 이어지지 않는 것은 그대로다
  it('(19) 끄는 동안 마우스 pointercancel은 마지막 점에서 놓아 명령 하나로 끝내고, 그 뒤 끌기는 이어지지 않는다', () => {
    const m = mount();
    m.editor.startColumnReorder('orders.memo', pressEvent(centerOf(m.editor, 'orders.memo')));
    const target = centerOf(m.editor, 'orders.member_id');
    pointer(m, 'pointermove', target);
    pointer(m, 'pointercancel', target);
    expect(m.internals.interaction.state.mode).toBe('idle');
    expect(m.changes).toEqual(['command']);
    pointer(m, 'pointermove', centerOf(m.editor, 'orders.order_id'));
    pointer(m, 'pointerup', centerOf(m.editor, 'orders.order_id'));
    expect(m.changes).toEqual(['command']);
  });

  it('(23) 시작할 수 없는 경우는 모두 false, 명령 0개, 상태·선택·초점·화면 그대로이고 예외가 없다', () => {
    const cases: [string, () => { m: M; call: () => boolean }][] = [
      [
        '읽기 전용',
        () => {
          const m = mount({ readOnly: true });
          return {
            m,
            call: () =>
              m.editor.startColumnReorder(
                'orders.memo',
                pressEvent(centerOf(m.editor, 'orders.memo')),
              ),
          };
        },
      ],
      [
        'release() 뒤',
        () => {
          const m = mount();
          const at = centerOf(m.editor, 'orders.memo');
          m.editor.release();
          return { m, call: () => m.editor.startColumnReorder('orders.memo', pressEvent(at)) };
        },
      ],
      [
        '모르는 ID',
        () => {
          const m = mount();
          return {
            m,
            call: () =>
              m.editor.startColumnReorder('nope', pressEvent(centerOf(m.editor, 'orders.memo'))),
          };
        },
      ],
      [
        '배율 0.3(줄을 그리지 않음)',
        () => {
          const m = mount();
          const at = centerOf(m.editor, 'orders.memo');
          m.editor.setViewport({ x: -40, y: -60, zoom: 0.3 });
          m.host.flush();
          return { m, call: () => m.editor.startColumnReorder('orders.memo', pressEvent(at)) };
        },
      ],
      [
        'T2를 접은 스키마',
        () => {
          const m = mount({ schema: s0(true) });
          return {
            m,
            call: () =>
              m.editor.startColumnReorder(
                'orders.memo',
                pressEvent({ clientX: 500, clientY: 100 }),
              ),
          };
        },
      ],
      [
        '보조 버튼',
        () => {
          const m = mount();
          return {
            m,
            call: () =>
              m.editor.startColumnReorder(
                'orders.memo',
                pressEvent(centerOf(m.editor, 'orders.memo'), { button: 2 }),
              ),
          };
        },
      ],
      [
        '다른 끌기(테이블 끌기)가 진행 중',
        () => {
          const m = mount();
          const head = m.editor.getElementRect('member');
          if (!head) throw new Error('no table');
          const at = { clientX: 10 + head.x + head.width / 2, clientY: 20 + head.y + 8 };
          m.canvas.send('pointerdown', {
            pointerId: 2,
            pointerType: 'mouse',
            button: 0,
            shiftKey: false,
            ...at,
          });
          m.canvas.send('pointermove', {
            pointerId: 2,
            pointerType: 'mouse',
            button: 0,
            shiftKey: false,
            clientX: at.clientX + 40,
            clientY: at.clientY + 40,
          });
          return {
            m,
            call: () =>
              m.editor.startColumnReorder(
                'orders.memo',
                pressEvent(centerOf(m.editor, 'orders.memo')),
              ),
          };
        },
      ],
      [
        '캡처할 수 없는 포인터(setPointerCapture가 예외)',
        () => {
          const m = mount();
          // 감사 N1: happy-dom·가짜 호스트의 동작에 기대지 않고 캔버스 캡처가 예외를 내게 한다(활성 포인터가 아닌 합성 이벤트)
          m.canvas.setPointerCapture = () => {
            throw new Error('NotFoundError: not an active pointer');
          };
          return {
            m,
            call: () =>
              m.editor.startColumnReorder(
                'orders.memo',
                pressEvent(centerOf(m.editor, 'orders.memo')),
              ),
          };
        },
      ],
    ];
    for (const [name, make] of cases) {
      const { m, call } = make();
      const released = name === 'release() 뒤';
      const before = released ? null : snapshot(m.editor);
      const mode = m.internals.interaction.state.mode;
      let result: boolean | undefined;
      expect(() => (result = call()), name).not.toThrow();
      expect(result, name).toBe(false);
      expect(m.changes, name).toEqual([]);
      expect(m.internals.interaction.state.mode, name).toBe(mode);
      if (before) expect(snapshot(m.editor), name).toEqual(before);
      if (name !== '다른 끌기(테이블 끌기)가 진행 중')
        expect(m.canvas.hasPointerCapture(1), name).toBe(false);
    }
  });

  it('WebGL2가 없는 에디터의 startColumnReorder는 false', () => {
    const host = createFakeDomHost({ webgl2: false });
    const editor = createErd(host.container, { schema: s0(), fonts: { webFonts: [] } });
    expect(editor.startColumnReorder('orders.memo', pressEvent({ clientX: 0, clientY: 0 }))).toBe(
      false,
    );
    editor.release();
  });
});
