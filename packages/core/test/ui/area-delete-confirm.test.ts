// @vitest-environment happy-dom
// 영역 지우기 확인 (SPEC-CANVAS-001 REQ-CAN-019, design.md §9 F-66, AC-CAN-019 (3)~(5)).
// 물건이 든 영역은 지우기 전에 물건 수 문장으로 묻고, 확인하면 영역과 물건을 한 단계로 지운다. 물건 없는 영역은 이 SPEC 전처럼 바로 지운다.
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

/** C0에 sales 물건 셋(text_1 + 두 메모) */
function salesThree(): Schema {
  const base = canvasFixture();
  const extra: CanvasObject[] = [
    { id: 'note_2', kind: 'note', x: 0, y: 600, w: 120, h: 80, area: 'sales' },
    { id: 'note_3', kind: 'note', x: 200, y: 600, w: 120, h: 80, area: 'sales' },
  ];
  return { ...base, canvasObjects: [...(base.canvasObjects ?? []), ...extra] };
}

async function kit(schema: Schema): Promise<Kit> {
  const k = mountKit({ schema });
  kits.push(k);
  await k.frame();
  return k;
}
const tab = (k: Kit, name: string): HTMLElement => {
  const found = [
    ...k.root.querySelectorAll<HTMLElement>('[data-erd-area-strip] [role="tab"]'),
  ].find((t) => t.textContent === name);
  if (!found) throw new Error(`no tab ${name}`);
  return found;
};
const menuItems = (k: Kit): HTMLElement[] => [
  ...k.root.querySelectorAll<HTMLElement>('[data-erd-area-menu] [role="menuitem"]'),
];
const ask = (k: Kit): HTMLElement | null =>
  k.root.querySelector<HTMLElement>('[data-erd-area-menu] [data-erd-area-ask]');
const openDelete = (k: Kit): void => {
  tab(k, 'sales').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const item = menuItems(k).find((b) => b.textContent === LABELS.areaDelete);
  if (!item) throw new Error('no delete item');
  item.click();
};
const executes = (k: Kit): number => k.calls.filter((c) => c.name === 'execute').length;

describe('AC-CAN-019 영역 지우기 확인 (F-66)', () => {
  it('AC-CAN-019 (3)(4) 확인 글에 물건 3개가 있고, 취소 뒤 모델과 쌓임이 그대로다', async () => {
    const k = await kit(salesThree());
    const before = k.editor.serialize('json');
    openDelete(k);
    expect(ask(k)?.textContent).toBe(
      `${LABELS.areaDeleteAsk} ${LABELS.areaDeleteObjects} 3${LABELS.areaDeleteObjectsUnit}`,
    );
    expect(ask(k)?.textContent).toContain('물건 3개');
    expect(menuItems(k).map((b) => b.textContent)).toEqual([LABELS.areaConfirm, LABELS.areaCancel]);
    expect(executes(k)).toBe(0);
    menuItems(k)
      .find((b) => b.textContent === LABELS.areaCancel)
      ?.click();
    expect(ask(k)).toBeNull();
    expect(executes(k)).toBe(0);
    expect(k.editor.serialize('json')).toBe(before);
    // 쌓임 그대로: 되돌릴 단계가 없다
    expect(k.editor.undo()).toBe(false);
  });

  it('AC-CAN-019 (5) 확인하면 영역과 물건 셋이 한 단계로 지워진다', async () => {
    const k = await kit(salesThree());
    openDelete(k);
    menuItems(k)
      .find((b) => b.textContent === LABELS.areaConfirm)
      ?.click();
    expect(executes(k)).toBe(1);
    const model = modelOf(k.editor);
    expect(model.subjectAreas).toEqual([]);
    expect((model.canvasObjects ?? []).map((o) => o.id)).toEqual(['note_1', 'shape_1', 'line_1']);
    // 한 단계: 되돌리기 한 번에 영역과 물건 셋이 모두 돌아온다
    k.editor.undo();
    const back = modelOf(k.editor);
    expect(back.subjectAreas.map((a) => a.id)).toEqual(['sales']);
    expect((back.canvasObjects ?? []).filter((o) => o.area === 'sales')).toHaveLength(3);
  });

  it('AC-CAN-019 (5) 물건 없는 영역은 이 SPEC 전과 같이 묻지 않고 바로 지운다', async () => {
    const base = canvasFixture();
    const k = await kit({
      ...base,
      canvasObjects: (base.canvasObjects ?? []).filter((o) => o.area !== 'sales'),
    });
    openDelete(k);
    expect(ask(k)).toBeNull();
    expect(executes(k)).toBe(1);
    expect(modelOf(k.editor).subjectAreas).toEqual([]);
  });
});
