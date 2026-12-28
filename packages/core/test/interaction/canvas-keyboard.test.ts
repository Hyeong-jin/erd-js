// @vitest-environment happy-dom
// 캔버스 물건 키보드 (SPEC-CANVAS-001 REQ-CAN-017, design.md §7.1·§7.2, AC-CAN-017 (1)~(4)).
// Tab 차례는 테이블들 → 그룹 → 물건(뒤 층 먼저, 층 안 배열 차례). 방향키는 화면 1 px, Shift는 10 px. Delete는 물건을 지운다.
// (3) 알림은 내장 UI의 알림 영역(aria-live)에서 읽는다(happy-dom, test/ui/kit.ts). (4) 이름은 가짜 DOM 호스트 위 엔진의
// describeSelection()으로 읽는다. 엔진은 전역 window·document를 읽지 않으므로 happy-dom에서도 가짜 호스트로 돈다.
import { afterEach, describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { deleteCommands } from '../../src/interaction/shortcuts.js';
import type { CanvasBoxObject, CanvasObject, Schema } from '../../src/model/types.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';
import { canvasInteraction } from '../support/canvas-interaction.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { modelOf, mountKit, type Kit } from '../ui/kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

/** 가짜 DOM 호스트 위 엔진(test/editor/api-overlay.test.ts와 같은 짜임). 선택은 상호작용 제어기로 바꾼다 */
function mountEngine(schema: Schema) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const nameOf = (id: string): string => {
    (internals as EditorInternals).interaction.select([{ kind: 'canvasObject', id }]);
    return editor.describeSelection();
  };
  return { editor, nameOf };
}

/** C0에서 물건 하나의 값을 바꾼 문서 */
const withObject = (id: string, change: (o: CanvasObject) => CanvasObject): Schema => {
  const schema = canvasFixture();
  return {
    ...schema,
    canvasObjects: (schema.canvasObjects ?? []).map((o) => (o.id === id ? change(o) : o)),
  };
};

describe('AC-CAN-017 키보드', () => {
  it('AC-CAN-017 (1) Tab 차례: 테이블들 → 그룹 → shape_1 → note_1 → line_1', () => {
    const t = canvasInteraction(canvasFixture());
    t.ui.focusIn();
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      t.ui.keyDown('Tab');
      const id = t.ui.focus?.id;
      if (id === undefined || seen.includes(id)) break;
      seen.push(id);
    }
    const objects = seen.filter((id) => ['shape_1', 'note_1', 'line_1', 'text_1'].includes(id));
    expect(objects).toEqual(['shape_1', 'note_1', 'line_1']);
    const firstObject = seen.indexOf('shape_1');
    expect(seen.slice(0, firstObject)).toEqual(
      expect.arrayContaining(['customer', 'orders', 'item', 'g1']),
    );
    expect(seen.indexOf('g1')).toBeLessThan(firstObject);
  });

  it('AC-CAN-017 (2) ArrowRight는 1, Shift+ArrowDown은 10 옮긴다', () => {
    const t = canvasInteraction(canvasFixture());
    t.click(200, 140);
    // 방향키 옮기기는 키를 뗄 때 명령으로 남는다
    t.ui.keyDown('ArrowRight');
    t.ui.keyUp('ArrowRight');
    t.ui.keyDown({ key: 'ArrowDown', shift: true });
    t.ui.keyUp('ArrowDown');
    expect(t.object('note_1') as CanvasBoxObject).toMatchObject({ x: 121, y: 90 });
  });

  it('AC-CAN-017 (3) Delete는 고른 물건을 한 단계로 지운다', () => {
    const t = canvasInteraction(canvasFixture());
    t.click(200, 140);
    t.ui.keyDown('Delete');
    expect(t.object('note_1')).toBeUndefined();
    expect(commandSteps(t.store)).toBe(1);
  });

  it('AC-CAN-017 (3) note_1을 고르고 Delete로 지우면 알림 영역이 "메모를 지웠습니다"다', async () => {
    const k = mountKit({ schema: canvasFixture() });
    kits.push(k);
    const live = (): string | null | undefined =>
      k.part('inspector').parentElement?.querySelector('[aria-live="polite"]')?.textContent;
    k.select(['note_1']);
    await k.frame();
    // kit 엔진은 WebGL이 없어 키보드 처리가 없다. 제어기의 Delete(deleteSelection)와 같은 명령을 같은 방식(편집 묶음 하나)으로 낸다
    const tx = k.editor.beginTransaction();
    for (const command of deleteCommands([{ kind: 'canvasObject', id: 'note_1' }])) {
      expect(tx.execute(command).ok).toBe(true);
    }
    tx.commit();
    await k.frame();
    expect(modelOf(k.editor).canvasObjects?.some((o) => o.id === 'note_1')).toBe(false);
    expect(live()).toBe('메모를 지웠습니다');
  });

  it('AC-CAN-017 (4) describeSelection() 이름이 design.md §7.2 표와 같다', () => {
    const c0 = mountEngine(canvasFixture());
    expect(c0.nameOf('note_1')).toBe('메모: 할 일');
    expect(c0.nameOf('shape_1')).toBe('도형 원통: 주문 DB');
    expect(c0.nameOf('text_1')).toBe('글자: 1단계 — 주문 받기');
    // 붙은 끝은 대상 이름(shape_1), 자유 끝은 "점"
    expect(c0.nameOf('line_1')).toBe('선: 도형 원통: 주문 DB → 점');
    c0.editor.release();

    const empty = mountEngine(
      withObject('note_1', (o) => {
        // 빈 글의 바른 꼴은 text 키가 없다(design.md §2.3.2)
        const copy = { ...o } as CanvasBoxObject;
        delete copy.text;
        return copy;
      }),
    );
    expect(empty.nameOf('note_1')).toBe('메모: (빈 글)');
    empty.editor.release();

    const locked = mountEngine(withObject('shape_1', (o) => ({ ...o, locked: true })));
    expect(locked.nameOf('shape_1')).toBe('도형 원통: 주문 DB, 잠김');
    locked.editor.release();
  });
});
