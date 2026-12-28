// @vitest-environment happy-dom
// SPEC-EDIT-001 M3 읽기 전용(REQ-EDIT-004, AC-EDIT-004 (6)): 그룹 접기 메뉴·체크 상자가 모델을 바꾸지 않는다.
// 삼각형 누름의 읽기 전용은 test/interaction/collapsed-group-interaction.test.ts "AC-EDIT-004 (6)"이 본다
import { afterEach, describe, expect, it } from 'vitest';
import { groupSchema } from '../support/group-schema.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

describe('AC-EDIT-004 읽기 전용', () => {
  it('(6) 캔버스 메뉴는 열리지 않고, 그룹 카드 접기 체크 상자는 disabled, 눌러도 직렬화 같음', async () => {
    const k = mountKit({ schema: groupSchema(), readOnly: true });
    kits.push(k);
    const before = k.editor.serialize('json');
    k.emit('contextmenu', { id: 'g1', x: 120, y: 80, source: 'pointer' });
    expect(k.root.querySelector<HTMLElement>('[data-erd-menu]')?.hidden ?? true).toBe(true);
    k.select(['g1']);
    await k.frame();
    const box = k.part('inspector').querySelector<HTMLInputElement>('[data-field="collapsed"]');
    expect(box?.disabled).toBe(true);
    if (box) {
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await k.frame();
    expect(k.calls.filter((c) => c.name === 'execute')).toEqual([]);
    expect(k.editor.serialize('json')).toBe(before);
  });
});
