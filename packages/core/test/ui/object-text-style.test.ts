// @vitest-environment happy-dom
// SPEC-CANVAS-001 K32(2026-12-10 사용자 결정): 물건 속성 패널 "글" 섹션의 굵게·기울임·맞춤 세 줄을 "글자 꾸밈" 한 줄로 합친다.
// 줄의 단추 하나가 한 줄 팝업 [B] [I] | [왼쪽] [가운데] [오른쪽]을 열고, 누름 하나 = updateCanvasObject 명령 하나다(열어 둔 채 다시 읽는다)
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/types.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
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
  const panel = k.part('inspector');
  const section = panel.querySelector<HTMLElement>('[data-erd-section="text"]') as HTMLElement;
  const face = section.querySelector<HTMLButtonElement>(
    'button[data-field="textStyle"]',
  ) as HTMLButtonElement;
  const menu = section.querySelector<HTMLElement>('[data-erd-text-style-menu]') as HTMLElement;
  const items = [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  return { k, section, face, menu, items };
}
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const objectOf = (k: Kit, id: string) =>
  (JSON.parse(k.editor.serialize('json')) as Schema).canvasObjects?.find((o) => o.id === id);
const key = (target: Element, name: string): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
  );
};

describe('글자 꾸밈 — 한 줄 단추와 한 줄 팝업', () => {
  it('"글" 섹션에 "글자 꾸밈" 줄 하나, 굵게·기울임·맞춤 줄은 없고 글자 크기·글자색 줄은 그대로', async () => {
    const { section, face } = await open('n1');
    const fields = [...section.querySelectorAll<HTMLElement>('[data-erd-field]')].map(
      (f) => f.dataset.erdField,
    );
    expect(fields).toContain('fontSize');
    expect(fields).toContain('textColor');
    expect(fields).toContain('textStyle');
    expect(fields).not.toContain('bold');
    expect(fields).not.toContain('italic');
    expect(fields).not.toContain('align');
    expect(section.querySelector('[data-erd-field="textStyle"] span')?.textContent).toBe(
      '글자 꾸밈',
    );
    expect(face).not.toBeNull();
    expect(face.getAttribute('aria-haspopup')).not.toBeNull();
    expect(face.getAttribute('aria-expanded')).toBe('false');
  });

  it('단추 겉은 지금 상태: 굵게 켜짐·기울임 꺼짐·오른쪽 맞춤 아이콘', async () => {
    const { face } = await open('t1');
    expect(face.querySelector('[data-erd-face="bold"]')?.getAttribute('data-on')).toBe('true');
    expect(face.querySelector('[data-erd-face="italic"]')?.getAttribute('data-on')).toBe('false');
    expect(face.querySelector('svg[data-erd-icon]')?.getAttribute('data-erd-icon')).toBe(
      'align-right',
    );
  });

  it('누르면 한 줄 팝업(B·I·왼쪽·가운데·오른쪽), 이름은 기존 문구, 지금 값이 눌림', async () => {
    const { face, menu, items } = await open('t1');
    expect(menu.hidden).toBe(true);
    face.click();
    expect(menu.hidden).toBe(false);
    expect(face.getAttribute('aria-expanded')).toBe('true');
    expect(menu.hasAttribute('data-erd-pop')).toBe(true);
    expect(menu.getAttribute('aria-orientation')).toBe('horizontal');
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual([
      '굵게',
      '기울임',
      '왼쪽',
      '가운데',
      '오른쪽',
    ]);
    expect(items.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'true',
    ]);
    expect(document.activeElement).toBe(items[0]);
    // 가로 한 줄 규칙이 공통 팝업 규칙([data-erd-pop] 세로)보다 구체적이다
    const rule =
      UI_STYLE_TEXT.match(/\[data-erd-pop\]\[data-erd-text-style-menu\]\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('flex-direction:row');
    expect(rule).toContain('width:max-content');
  });

  it('B 누름 = 명령 하나(bold: true), 열어 둔 채 눌림·겉을 다시 읽는다. 다시 누르면 bold를 지운다', async () => {
    const { k, face, menu, items } = await open('n1');
    face.click();
    const before = executes(k).length;
    items[0]?.click();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateCanvasObject', objectId: 'n1', set: { bold: true } },
    ]);
    expect(objectOf(k, 'n1')).toMatchObject({ bold: true });
    expect(menu.hidden).toBe(false);
    expect(items[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(face.querySelector('[data-erd-face="bold"]')?.getAttribute('data-on')).toBe('true');
    items[0]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'n1',
      set: { bold: undefined },
    });
    expect(objectOf(k, 'n1')).not.toHaveProperty('bold');
    // 실행 취소는 누름 하나씩
    k.editor.undo();
    expect(objectOf(k, 'n1')).toMatchObject({ bold: true });
  });

  it('가운데 누름 = align center, 기울임 누름 = italic: true', async () => {
    const { k, face, items } = await open('n1');
    face.click();
    items[3]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'n1',
      set: { align: 'center' },
    });
    expect(items.map((b) => b.getAttribute('aria-pressed')).slice(2)).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(face.querySelector('svg[data-erd-icon]')?.getAttribute('data-erd-icon')).toBe(
      'align-center',
    );
    items[1]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'n1',
      set: { italic: true },
    });
  });

  it('키: ArrowDown으로 열고 ←·→·Home·End로 옮기며 Escape는 닫고 단추로 초점. 단추 다시 누름·바깥 누름도 닫는다', async () => {
    const { face, menu, items } = await open('n1');
    face.focus();
    key(face, 'ArrowDown');
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(items[0]);
    key(items[0] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(items[1]);
    key(items[1] as HTMLElement, 'End');
    expect(document.activeElement).toBe(items[4]);
    key(items[4] as HTMLElement, 'Home');
    expect(document.activeElement).toBe(items[0]);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    items[0]?.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(menu.hidden).toBe(true);
    expect(face.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(face);
    face.click();
    expect(menu.hidden).toBe(false);
    face.click();
    expect(menu.hidden).toBe(true);
    face.click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu.hidden).toBe(true);
  });
});
