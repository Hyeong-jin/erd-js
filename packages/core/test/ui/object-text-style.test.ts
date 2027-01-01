// @vitest-environment happy-dom
// SPEC-CANVAS-001 K32(2026-12-10 사용자 결정): 물건 속성 패널 "글" 섹션의 굵게·기울임·맞춤 세 줄을 "글자 꾸밈" 한 줄로 합친다.
// 2027-01-01 시안: 팝업 없이 [B] [I] | [왼쪽] [가운데] [오른쪽]을 줄에 펼친다. 누름 하나 = updateCanvasObject 명령 하나다
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/types.js';
import { mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const objects: CanvasObject[] = [
  { id: 'n1', kind: 'note', x: 0, y: 0, w: 160, h: 80, text: 'memo' },
  { id: 't1', kind: 'text', x: 0, y: 200, w: 160, text: 'hi', bold: true, align: 'right' },
];
const schema = (): Schema => ({ ...s0Schema(), canvasObjects: objects });

async function open(id: string) {
  const k = mountKit({ schema: schema() });
  kits.push(k);
  k.select([id]);
  await k.frame();
  const section = k
    .part('inspector')
    .querySelector<HTMLElement>('[data-erd-section="text"]') as HTMLElement;
  const row = section.querySelector<HTMLElement>('[data-erd-text-style]') as HTMLElement;
  /** 지금 줄의 [이름, 켜짐] 다섯 */
  const shown = () =>
    [...row.querySelectorAll('button')].map((b) => [
      b.getAttribute('aria-label'),
      (b.getAttribute('aria-pressed') ?? b.getAttribute('aria-checked')) === 'true',
    ]);
  const button = (label: string): HTMLButtonElement =>
    row.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) as HTMLButtonElement;
  return { k, section, shown, button };
}
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const objectOf = (k: Kit, id: string) =>
  (JSON.parse(k.editor.serialize('json')) as Schema).canvasObjects?.find((o) => o.id === id);

describe('글자 꾸밈 — 펼친 한 줄', () => {
  it('"글" 섹션에 "글자 꾸밈" 줄 하나: 굵게·기울임은 누름 단추, 맞춤은 하나 고르기이고 지금 값이 켜져 있다', async () => {
    const { section, shown } = await open('t1');
    const fields = [...section.querySelectorAll<HTMLElement>('[data-erd-field]')].map(
      (f) => f.dataset.erdField,
    );
    expect(fields).toEqual(expect.arrayContaining(['fontSize', 'textColor', 'textStyle']));
    expect(section.textContent).toContain('글자 꾸밈');
    expect(shown()).toEqual([
      ['굵게', true],
      ['기울임', false],
      ['왼쪽', false],
      ['가운데', false],
      ['오른쪽', true],
    ]);
  });

  it('굵게 누름 = 명령 하나(bold: true), 눌림을 다시 읽는다. 다시 누르면 bold를 지우고, 실행 취소는 누름 하나씩', async () => {
    const { k, button } = await open('n1');
    const before = executes(k).length;
    button('굵게').click();
    await k.frame();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateCanvasObject', objectId: 'n1', set: { bold: true } },
    ]);
    expect(button('굵게').getAttribute('aria-pressed')).toBe('true');
    button('굵게').click();
    await k.frame();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'n1',
      set: { bold: undefined },
    });
    expect(objectOf(k, 'n1')).not.toHaveProperty('bold');
    k.editor.undo();
    expect(objectOf(k, 'n1')).toMatchObject({ bold: true });
  });

  it('가운데 누름 = align center, 기울임 누름 = italic: true', async () => {
    const { k, shown, button } = await open('n1');
    button('가운데').click();
    button('기울임').click();
    await k.frame();
    expect(executes(k).slice(-2)).toEqual([
      { type: 'updateCanvasObject', objectId: 'n1', set: { align: 'center' } },
      { type: 'updateCanvasObject', objectId: 'n1', set: { italic: true } },
    ]);
    expect(shown().filter(([, on]) => on)).toEqual([
      ['기울임', true],
      ['가운데', true],
    ]);
  });
});
