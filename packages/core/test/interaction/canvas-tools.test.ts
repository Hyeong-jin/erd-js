// 편집 도구 상태·단축키·손바닥·관계 잇기 (SPEC-CANVAS-001 REQ-CAN-016, design.md §4.7, AC-CAN-016).
// 만들기 도구(N·S·X·T)와 손바닥 빈 곳 끌기 일부는 canvas-draw.test.ts가 본다. 여기서는 나머지를 본다.
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Tool } from '../../src/interaction/canvas-object.js';
import { cellFocus } from '../../src/interaction/focus.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';
import { canvasInteraction } from '../support/canvas-interaction.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

const LETTERS = ['v', 'h', 't', 'c', 'n', 's', 'x', 'l'];
const ORDER: Tool[] = ['select', 'hand', 'table', 'relationship', 'note', 'shape', 'text', 'line'];

const relationships = (t: ReturnType<typeof canvasInteraction>) =>
  t.store.getSchema().relationships.filter((r) => r.id !== 'orders_customer');
/** customer·item 몸통 가운데(월드) */
const ITEM = { x: 640, y: 430 };
const CUSTOMER = { x: 40, y: 430 };

/** Tab을 거듭 눌러 id에 초점을 둔다 */
function tabTo(t: ReturnType<typeof canvasInteraction>, id: string): void {
  for (let i = 0; i < 20 && t.ui.focus?.id !== id; i += 1) t.ui.keyDown('Tab');
  expect(t.ui.focus?.id).toBe(id);
}

describe('AC-CAN-016 도구 상태, 단축키, 손바닥, 관계 잇기', () => {
  it('AC-CAN-016 (1)(2)(9) 에디터: 기본 "select", 글자 키 차례대로 바뀌고 toolchange가 바뀔 때마다 하나, setTool 틀린 값 무시', () => {
    const host = createFakeDomHost();
    let internals: EditorInternals | undefined;
    const editor = createErd(host.container, {
      schema: canvasFixture(),
      fonts: { webFonts: [] },
      instrumentation: createGLRecorder(),
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    host.flush();
    const seen: Tool[] = [];
    editor.on('toolchange', (tool) => seen.push(tool));
    expect(editor.getTool()).toBe('select');
    const tools: Tool[] = [];
    for (const key of LETTERS) {
      (internals as EditorInternals).interaction.keyDown(key);
      tools.push(editor.getTool());
    }
    expect(tools).toEqual(ORDER);
    // V는 이미 select라 알림이 없다
    expect(seen).toEqual(ORDER.slice(1));
    expect(editor.setTool('hand')).toBe(true);
    expect(editor.setTool('nope' as Tool)).toBe(false);
    expect(editor.getTool()).toBe('hand');
    editor.release();
  });

  it.each([true, false])('AC-CAN-016 (2) 맥 %s: 대문자·소문자 글자 키 모두 같은 도구다', (mac) => {
    const t = canvasInteraction(canvasFixture(), { mac });
    const tools: Tool[] = [];
    for (const key of LETTERS) {
      t.ui.keyDown(key.toUpperCase());
      tools.push(t.ui.tool);
    }
    expect(tools).toEqual(ORDER);
    expect(t.tools).toEqual(ORDER.slice(1));
  });

  it('AC-CAN-016 (3) 한글 자판 key "ㅍ", code "KeyV"는 고르기다', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('l');
    expect(t.ui.tool).toBe('line');
    t.ui.keyDown({ key: 'ㅍ', code: 'KeyV' });
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-016 (4) 칸 수준 초점에서 N은 도구를 바꾸지 않고 칸 편집을 연다', () => {
    const t = canvasInteraction(canvasFixture());
    expect(t.ui.setFocus(cellFocus('customer.id', 'customer', 'type'))).toBe(true);
    expect(t.ui.focus).toEqual(cellFocus('customer.id', 'customer', 'type'));
    t.ui.keyDown('n');
    expect(t.ui.tool).toBe('select');
    expect(t.tools).toEqual([]);
    expect(t.edits).toEqual([expect.objectContaining({ type: 'cell', columnId: 'customer.id' })]);
  });

  it('AC-CAN-016 (5) 손바닥: 빈 곳과 테이블 몸통 끌기 모두 화면만 옮기고 선택·자리·단계 그대로', () => {
    const t = canvasInteraction(canvasFixture());
    /** 화면 점으로 끈다(손바닥은 끄는 동안 보기가 옮겨지므로 화면 점이 고정이다) */
    const screenDrag = (from: { x: number; y: number }, dx: number, dy: number): void => {
      const at = (x: number, y: number) => ({ ...t.p(0, 0), x, y });
      t.ui.pointerDown(at(from.x, from.y));
      t.ui.pointerMove(at(from.x + dx / 2, from.y + dy / 2));
      t.ui.pointerMove(at(from.x + dx, from.y + dy));
      t.ui.pointerUp(at(from.x + dx, from.y + dy));
    };
    t.ui.keyDown('h');
    screenDrag({ x: 10, y: 10 }, 100, 50);
    expect(t.viewport()).toMatchObject({ x: -100, y: -50 });
    // customer 몸통의 지금 화면 점에서 같은 만큼
    screenDrag({ x: CUSTOMER.x + 100, y: CUSTOMER.y + 50 }, 100, 50);
    expect(t.viewport()).toMatchObject({ x: -200, y: -100 });
    expect(t.ui.selection.ids()).toEqual([]);
    expect(t.store.getSchema().tables.find((x) => x.id === 'customer')?.position).toEqual({
      x: 0,
      y: 400,
    });
    expect(commandSteps(t.store)).toBe(0);
    // 경계 사례: 손바닥에서 Esc는 고르기로
    t.ui.keyDown('Escape');
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-016 (6) C, item 누름, customer 누름: 관계 하나(부모 item, 자식 customer, 1 : 0..N), 단계 +1, 도구 select', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    t.click(ITEM.x, ITEM.y);
    t.click(CUSTOMER.x, CUSTOMER.y);
    expect(relationships(t)).toEqual([
      expect.objectContaining({
        parentTableId: 'item',
        childTableId: 'customer',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      }),
    ]);
    expect(commandSteps(t.store)).toBe(1);
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-016 (7) 키보드: C, Tab으로 item Enter, Tab으로 customer Enter도 같은 관계 하나', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    tabTo(t, 'item');
    t.ui.keyDown('Enter');
    tabTo(t, 'customer');
    t.ui.keyDown('Enter');
    expect(relationships(t)).toEqual([
      expect.objectContaining({ parentTableId: 'item', childTableId: 'customer' }),
    ]);
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-016 (8) C, item, Esc는 고른 첫 테이블만 버리고, 둘째 Esc는 고르기다. 관계 없음', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    t.click(ITEM.x, ITEM.y);
    t.ui.keyDown('Escape');
    expect(t.ui.tool).toBe('relationship');
    // 첫 테이블을 버렸으므로 customer 한 번 누름은 관계를 만들지 않는다
    t.click(CUSTOMER.x, CUSTOMER.y);
    expect(relationships(t)).toEqual([]);
    t.ui.keyDown('Escape');
    t.ui.keyDown('Escape');
    expect(t.ui.tool).toBe('select');
    expect(relationships(t)).toEqual([]);
  });

  it('경계 사례: 관계 잇기에서 빈 곳·물건을 누르면 아무것도 만들지 않고 고른 첫 테이블은 그대로, 같은 테이블 두 번은 자기 참조', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    t.click(ITEM.x, ITEM.y);
    t.click(900, 50);
    t.click(200, 140);
    expect(relationships(t)).toEqual([]);
    t.click(CUSTOMER.x, CUSTOMER.y);
    expect(relationships(t)).toEqual([
      expect.objectContaining({ parentTableId: 'item', childTableId: 'customer' }),
    ]);
  });

  it('경계 사례: 관계 잇기에서 첫 테이블을 고른 뒤 탭을 바꾸면 그 고름을 버리고 도구는 그대로', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    t.click(ITEM.x, ITEM.y);
    // sales 탭으로(보기 설정 명령, 탭 자리는 바탕 자리 그대로)
    t.store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', subjectAreaId: 'sales' },
    });
    expect(t.data.view.subjectAreaId).toBe('sales');
    expect(t.ui.tool).toBe('relationship');
    // 고른 item을 버렸으므로 customer는 새 첫 테이블이고, 다음 orders에서 관계가 생긴다
    t.click(CUSTOMER.x, CUSTOMER.y);
    expect(relationships(t)).toEqual([]);
    t.click(340, 430);
    expect(relationships(t)).toEqual([
      expect.objectContaining({ parentTableId: 'customer', childTableId: 'orders' }),
    ]);
  });

  it('경계 사례: 관계 잇기에서 같은 테이블을 두 번 누르면 자기 참조 하나', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.keyDown('c');
    t.click(ITEM.x, ITEM.y);
    t.click(ITEM.x, ITEM.y);
    expect(relationships(t)).toEqual([
      expect.objectContaining({ parentTableId: 'item', childTableId: 'item' }),
    ]);
  });
});

describe('AC-CAN-025 (2) 읽기 전용 엔진', () => {
  it('AC-CAN-025 (2) 물건 끌기·Delete·두 번 누르기·그리기 도구를 해도 모델 변경 명령 0, 도구는 select', () => {
    const t = canvasInteraction(canvasFixture(), { readOnly: true });
    const before = t.store.getSchema();
    // note_1 끌기, 고른 뒤 Delete, 두 번 누르기(글 편집 요청 없음)
    t.drag({ x: 200, y: 140 }, { x: 260, y: 200 });
    t.click(200, 140);
    t.ui.keyDown('Delete');
    t.ui.doubleClick(t.p(200, 140));
    // 그리기 도구: 글자 키와 setTool 모두 거절, 빈 곳 끌기도 만들지 않는다
    for (const key of ['n', 's', 'x', 't', 'l', 'c', 'h']) t.ui.keyDown(key);
    expect(t.ui.setTool('note')).toBe(false);
    t.drag({ x: 900, y: 50 }, { x: 1000, y: 120 });
    expect(t.ui.tool).toBe('select');
    expect(t.tools).toEqual([]);
    expect(t.edits).toEqual([]);
    expect(commandSteps(t.store)).toBe(0);
    expect(t.store.getSchema()).toBe(before);
  });
});
