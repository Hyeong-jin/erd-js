// @vitest-environment happy-dom
// 캔버스 메뉴의 물건 항목 (SPEC-CANVAS-001 REQ-CAN-019, design.md §9 U-86~U-95·§13.6, AC-CAN-019 (1)(2)).
// 메뉴 항목 하나 = 명령 하나(execute 한 번)이고 결과는 U-86~U-95 경로와 같다.
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject } from '../../src/model/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

async function kit(): Promise<Kit> {
  const k = mountKit({ schema: canvasFixture() });
  kits.push(k);
  await k.frame();
  return k;
}
const items = (k: Kit): HTMLButtonElement[] => [
  ...k.root.querySelectorAll<HTMLButtonElement>('[data-erd-menu] [role="menuitem"]'),
];
const labels = (k: Kit): (string | null)[] => items(k).map((b) => b.textContent);
const pick = (k: Kit, label: string): void => {
  const item = items(k).find((b) => b.textContent === label);
  if (!item) throw new Error(`no menu item ${label}: ${labels(k).join(', ')}`);
  item.click();
};
const executes = (k: Kit): number => k.calls.filter((c) => c.name === 'execute').length;
const objects = (k: Kit): CanvasObject[] => modelOf(k.editor).canvasObjects ?? [];
const note = (k: Kit): CanvasObject | undefined => objects(k).find((o) => o.id === 'note_1');
/** 뒤 층 물건 ID 차례(배열 차례 = 그리는 차례) */
const backIds = (k: Kit): string[] =>
  objects(k)
    .filter((o) => (o.layer ?? (o.kind === 'shape' ? 'back' : 'front')) === 'back')
    .map((o) => o.id);

describe('AC-CAN-019 캔버스 메뉴 (U-86~U-95)', () => {
  it('AC-CAN-019 (1) 빈 곳 메뉴는 메모·도형·글자 셋 뒤에 배치 셋(0.1.6)이고, "여기에 메모"는 메뉴를 연 점에 메모 하나(명령 하나)', async () => {
    const k = await kit();
    const v = k.editor.getViewport();
    k.emit('contextmenu', { id: null, x: 700, y: 120, source: 'pointer' });
    expect(labels(k)).toEqual([
      LABELS.menuNoteHere,
      LABELS.menuShapeHere,
      LABELS.menuTextHere,
      LABELS.layoutAll,
      LABELS.layoutSelection,
      LABELS.layoutOverlaps,
    ]);
    const before = objects(k).map((o) => o.id);
    pick(k, LABELS.menuNoteHere);
    expect(executes(k)).toBe(1);
    const added = objects(k).filter((o) => !before.includes(o.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      kind: 'note',
      x: v.x + 700 / v.zoom,
      y: v.y + 120 / v.zoom,
    });
  });

  it('AC-CAN-019 (2) note_1 메뉴: 뒤로 보내기·맨 앞으로·맨 뒤로·잠그기·다른 탭으로 옮기기 ▸ sales·삭제가 하나에 한 단계', async () => {
    const k = await kit();
    const open = (): void =>
      k.emit('contextmenu', { id: 'note_1', x: 200, y: 140, source: 'pointer' });

    // U-89 뒤로 보내기: layer back
    open();
    expect(labels(k)[0]).toBe(LABELS.menuLayerBack);
    pick(k, LABELS.menuLayerBack);
    expect(executes(k)).toBe(1);
    expect(note(k)).toMatchObject({ layer: 'back' });

    // C0에서 note_1은 배열 첫 자리라 뒤 층에 들어가자마자 이미 맨 뒤다: "맨 뒤로"가 없고 "앞으로 가져오기"·"맨 앞으로"가 있다
    open();
    expect(labels(k)).toContain(LABELS.menuLayerFront);
    expect(labels(k)).toContain(LABELS.menuToTop);
    expect(labels(k)).not.toContain(LABELS.menuToBottom);
    // U-91 맨 앞으로: 뒤 층 안에서 shape_1 뒤로
    pick(k, LABELS.menuToTop);
    expect(executes(k)).toBe(2);
    expect(backIds(k)).toEqual(['shape_1', 'note_1']);

    // U-92 맨 뒤로: 뒤 층 배열 맨 앞 자리
    open();
    pick(k, LABELS.menuToBottom);
    expect(executes(k)).toBe(3);
    expect(backIds(k)).toEqual(['note_1', 'shape_1']);
    expect(note(k)).toMatchObject({ layer: 'back' });

    // U-93 잠그기
    open();
    pick(k, LABELS.menuLock);
    expect(executes(k)).toBe(4);
    expect(note(k)).toMatchObject({ locked: true });
    open();
    expect(labels(k)).toContain(LABELS.menuUnlock);

    // U-94 다른 탭으로 옮기기 ▸ sales
    pick(k, LABELS.menuMoveToTab);
    expect(executes(k)).toBe(4);
    expect(labels(k)).toEqual(['sales']);
    pick(k, 'sales');
    expect(executes(k)).toBe(5);
    expect(note(k)).toMatchObject({ area: 'sales' });

    // U-95 삭제
    open();
    pick(k, LABELS.menuDelete);
    expect(executes(k)).toBe(6);
    expect(note(k)).toBeUndefined();
  });

  it('AC-CAN-019 (2) 앞 층 물건의 첫 항목은 "뒤로 보내기", 뒤 층 물건(shape_1)은 "앞으로 가져오기"(U-90) = layer front 한 단계', async () => {
    const k = await kit();
    k.emit('contextmenu', { id: 'shape_1', x: 480, y: 110, source: 'pointer' });
    expect(labels(k)[0]).toBe(LABELS.menuLayerFront);
    pick(k, LABELS.menuLayerFront);
    expect(executes(k)).toBe(1);
    expect(objects(k).find((o) => o.id === 'shape_1')).toMatchObject({ layer: 'front' });
  });

  it('탭 이동 하위 목록: 탭에 든 물건(text_1)은 "전체"로 옮길 수 있다(area 지움)', async () => {
    const k = await kit();
    k.emit('contextmenu', { id: 'text_1', x: 60, y: 30, source: 'pointer' });
    pick(k, LABELS.menuMoveToTab);
    expect(labels(k)).toEqual([LABELS.areaAll]);
    pick(k, LABELS.areaAll);
    const text = objects(k).find((o) => o.id === 'text_1');
    expect(text).toBeDefined();
    expect(text && 'area' in text).toBe(false);
  });
});
