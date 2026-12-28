// @vitest-environment happy-dom
// 캔버스 물건 글 편집 칸 (SPEC-CANVAS-001 REQ-CAN-015, design.md §4.4). e2e(canvas-edit.spec.ts)가 실제 엔진으로 보고,
// 여기서는 편집 칸 자체의 규칙을 대역 에디터로 본다: 여는 조건, 글 크기·정렬·굵게, 자리, Esc·blur로 끝내기, 바뀐 글만 명령 하나.
import { afterEach, describe, expect, it } from 'vitest';
import type { ErdEditor } from '../../src/editor/types.js';
import type { CanvasObject, Command, Schema } from '../../src/model/index.js';
import { canvasTextEditor, type CanvasTextEditor } from '../../src/ui/canvas-text-editor.js';
import { canvasFixture } from '../support/canvas-fixture.js';

interface Fake {
  editor: ErdEditor;
  commands: Command[];
  rects: Map<string, { x: number; y: number; width: number; height: number }>;
  zoom: number;
}

function fakeEditor(schema: Schema): Fake {
  const fake: Fake = {
    commands: [],
    rects: new Map(),
    zoom: 1,
    editor: undefined as unknown as ErdEditor,
  };
  fake.editor = {
    serialize: () => JSON.stringify(schema),
    getElementRect: (id: string) => fake.rects.get(id) ?? null,
    getViewport: () => ({ x: 0, y: 0, zoom: fake.zoom }),
    getTheme: () => 'light',
    execute: (command: Command) => {
      fake.commands.push(command);
      return { ok: true };
    },
  } as unknown as ErdEditor;
  return fake;
}

let parts: HTMLElement[] = [];
afterEach(() => {
  for (const p of parts) p.remove();
  parts = [];
});

function setup(objects?: CanvasObject[]): {
  fake: Fake;
  part: HTMLElement;
  host: HTMLElement;
  ed: CanvasTextEditor;
} {
  const schema = canvasFixture();
  if (objects) schema.canvasObjects = objects;
  const fake = fakeEditor(schema);
  const part = document.createElement('div');
  const host = document.createElement('div');
  host.tabIndex = 0;
  document.body.append(part, host);
  parts.push(part, host);
  const ed = canvasTextEditor(
    part,
    fake.editor,
    () => ({ x: 10, y: 20 }),
    () => host,
    '글 편집',
  );
  return { fake, part, host, ed };
}

const input = (part: HTMLElement): HTMLTextAreaElement | null =>
  part.querySelector('textarea[data-erd-canvas-text]');

describe('AC-CAN-015 글 편집 칸(단위)', () => {
  it('그려진 메모에 칸을 열고 글·이름·글꼴을 물건과 맞춘다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('note_1', { x: 100, y: 50, width: 200, height: 120 });
    expect(ed.open('note_1')).toBe(true);
    const box = input(part);
    expect(box?.value).toBe('할 일\n색인 보기');
    expect(box?.getAttribute('aria-label')).toBe('글 편집');
    expect(box?.style.fontWeight).toBe('700');
    expect(box?.style.fontStyle).toBe('normal');
    expect(box?.style.textAlign).toBe('left');
    expect(box?.style.left).toBe('110px');
    expect(box?.style.top).toBe('70px');
    expect(box?.style.width).toBe('200px');
    expect(box?.style.fontSize).toBe('16px');
    expect(document.activeElement).toBe(box);
    // 같은 물건을 다시 열면 그대로
    expect(ed.open('note_1')).toBe(true);
    expect(part.querySelectorAll('textarea')).toHaveLength(1);
  });

  it('선·없는 물건·그려지지 않은 물건은 열지 않는다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('line_1', { x: 0, y: 0, width: 10, height: 10 });
    expect(ed.open('line_1')).toBe(false);
    expect(ed.open('ghost')).toBe(false);
    expect(ed.open('note_1')).toBe(false);
    expect(input(part)).toBeNull();
  });

  it('Esc로 끝내면 바뀐 글을 명령 하나로 쓰고 초점을 캔버스로 돌린다', () => {
    const { fake, part, host, ed } = setup();
    fake.rects.set('note_1', { x: 0, y: 0, width: 200, height: 120 });
    ed.open('note_1');
    const box = input(part) as HTMLTextAreaElement;
    box.value = '새 글';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(input(part)).toBeNull();
    expect(fake.commands).toEqual([
      { type: 'updateCanvasObject', objectId: 'note_1', set: { text: '새 글' } },
    ]);
    expect(document.activeElement).toBe(host);
  });

  it('조합 중 Esc는 끝내지 않는다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('note_1', { x: 0, y: 0, width: 200, height: 120 });
    ed.open('note_1');
    const box = input(part) as HTMLTextAreaElement;
    box.dispatchEvent(new CompositionEvent('compositionstart'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(input(part)).not.toBeNull();
    box.dispatchEvent(new CompositionEvent('compositionend'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(input(part)).not.toBeNull();
    ed.close(false);
    expect(fake.commands).toEqual([]);
  });

  it('글을 다 지우면 text 키를 없애고, 바뀌지 않았으면 명령이 없다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('note_1', { x: 0, y: 0, width: 200, height: 120 });
    fake.rects.set('shape_1', { x: 0, y: 0, width: 160, height: 100 });
    ed.open('note_1');
    (input(part) as HTMLTextAreaElement).value = '';
    // 다른 물건을 열면 앞 편집을 확정한다
    ed.open('shape_1');
    expect(fake.commands).toEqual([
      { type: 'updateCanvasObject', objectId: 'note_1', set: { text: undefined } },
    ]);
    ed.close(true);
    expect(fake.commands).toHaveLength(1);
  });

  it('blur로 끝내면 확정하고 초점은 그대로 둔다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('note_1', { x: 0, y: 0, width: 200, height: 120 });
    ed.open('note_1');
    const box = input(part) as HTMLTextAreaElement;
    box.value = 'x';
    const other = document.createElement('button');
    document.body.append(other);
    parts.push(other);
    other.focus();
    box.dispatchEvent(new FocusEvent('blur'));
    expect(input(part)).toBeNull();
    expect(fake.commands).toHaveLength(1);
  });

  it('도형은 가운데 맞춤·세로 가운데, 글자 물건은 글에 맞춰 높이가 는다', () => {
    const { fake, part, ed } = setup();
    fake.rects.set('shape_1', { x: 0, y: 0, width: 160, height: 100 });
    ed.open('shape_1');
    const shapeBox = input(part) as HTMLTextAreaElement;
    expect(shapeBox.style.textAlign).toBe('center');
    expect(shapeBox.style.height).toBe('100px');
    expect(shapeBox.style.paddingTop).not.toBe('');
    ed.close(true);
    fake.rects.set('text_1', { x: 0, y: 0, width: 240, height: 40 });
    fake.zoom = 2;
    ed.open('text_1');
    const textBox = input(part) as HTMLTextAreaElement;
    expect(textBox.style.textAlign).toBe('center');
    expect(textBox.style.fontSize).toBe('48px');
    expect(parseFloat(textBox.style.height)).toBeGreaterThanOrEqual(40);
    textBox.dispatchEvent(new Event('input'));
    expect(parseFloat(textBox.style.height)).toBeGreaterThanOrEqual(40);
  });

  it('place: 물건이 사라지면 확정하고 닫는다. 열린 칸이 없으면 아무것도 안 한다', () => {
    const { fake, part, ed } = setup();
    ed.place();
    fake.rects.set('note_1', { x: 0, y: 0, width: 200, height: 120 });
    ed.open('note_1');
    fake.rects.delete('note_1');
    ed.place();
    expect(input(part)).toBeNull();
    ed.close(true);
  });

  it('기울임·글 크기 기본값(14)·오른쪽 맞춤도 그대로 옮긴다', () => {
    const { fake, part, ed } = setup([
      {
        id: 'n',
        kind: 'note',
        x: 0,
        y: 0,
        w: 100,
        h: 60,
        italic: true,
        align: 'right',
        textColor: '#112233',
      },
    ]);
    fake.rects.set('n', { x: 0, y: 0, width: 100, height: 60 });
    ed.open('n');
    const box = input(part) as HTMLTextAreaElement;
    expect(box.value).toBe('');
    expect(box.style.fontStyle).toBe('italic');
    expect(box.style.textAlign).toBe('right');
    expect(box.style.fontSize).toBe('14px');
    expect(box.style.color).toMatch(/17.*34.*51/);
  });
});
