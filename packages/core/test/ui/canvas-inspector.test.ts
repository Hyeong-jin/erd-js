// @vitest-environment happy-dom
// 캔버스 물건 속성 카드 (SPEC-CANVAS-001 REQ-CAN-018, design.md §9 F-61~F-64, AC-CAN-018).
// 카드마다 조작 칸(data-erd-field) 목록을 표와 맞춘다. 굵게·기울임·맞춤은 "글자 꾸밈" 한 줄(K32, object-text-style.test.ts),
// 아이콘 단추 줄의 누름 동작(K33)은 inspector-icon-choices.test.ts가 본다. 여기서는 어느 카드에 어떤 칸이 있는지와 (2)를 본다.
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
  { id: 's1', kind: 'shape', x: 200, y: 0, w: 120, h: 80 },
  { id: 't1', kind: 'text', x: 0, y: 200, w: 160, text: 'hi' },
  { id: 'l1', kind: 'line', from: { x: 0, y: 400 }, to: { x: 100, y: 400 } },
];
const schema = (): Schema => ({ ...s0Schema(), canvasObjects: objects });

async function fieldsOf(id: string): Promise<{ k: Kit; fields: string[] }> {
  const k = mountKit({ schema: schema() });
  kits.push(k);
  k.select([id]);
  await k.frame();
  const fields = [...k.part('inspector').querySelectorAll<HTMLElement>('[data-erd-field]')].map(
    (f) => f.dataset.erdField ?? '',
  );
  return { k, fields };
}

/** F-61 메모 카드: 채움, 테두리 굵기·점선·색, 글 크기·색, 글자 꾸밈(굵게·기울임·맞춤), 층, 잠금 */
const NOTE = [
  'fill',
  'borderWidth',
  'dashed',
  // 테두리 색(물건의 color 키)
  'color',
  'fontSize',
  'textColor',
  'textStyle',
  'layer',
  'locked',
];

describe('AC-CAN-018 속성 카드', () => {
  it('AC-CAN-018 (1) 메모 카드(F-61)', async () => {
    const { fields } = await fieldsOf('n1');
    expect(fields.filter((f) => NOTE.includes(f)).sort()).toEqual([...NOTE].sort());
    expect(fields).not.toContain('shape');
    expect(fields).not.toContain('arrow');
  });

  it('AC-CAN-018 (1) 도형 카드(F-62) = 메모 카드 + 모양', async () => {
    const { fields } = await fieldsOf('s1');
    expect(fields.filter((f) => [...NOTE, 'shape'].includes(f)).sort()).toEqual(
      [...NOTE, 'shape'].sort(),
    );
  });

  it('AC-CAN-018 (1) 글자 카드(F-63): 글 크기·색, 글자 꾸밈, 층, 잠금. 채움·테두리·모양 없음', async () => {
    const { fields } = await fieldsOf('t1');
    for (const f of ['fontSize', 'textColor', 'textStyle', 'layer', 'locked'])
      expect(fields).toContain(f);
    for (const f of ['fill', 'borderWidth', 'color', 'shape', 'arrow'])
      expect(fields).not.toContain(f);
  });

  it('AC-CAN-018 (1) 선 카드(F-64): 색, 굵기, 점선, 화살표, 층, 잠금. 채움·글 없음', async () => {
    const { fields } = await fieldsOf('l1');
    for (const f of ['color', 'borderWidth', 'dashed', 'arrow', 'layer', 'locked'])
      expect(fields).toContain(f);
    for (const f of ['fill', 'fontSize', 'textStyle', 'shape']) expect(fields).not.toContain(f);
  });

  it('AC-CAN-018 (2) 도형 카드에서 모양 "타원" = shape ellipse 명령 하나', async () => {
    const { k } = await fieldsOf('s1');
    const ellipse = k
      .part('inspector')
      .querySelector<HTMLButtonElement>(
        '[data-erd-field="shape"] [role="radio"][aria-label="타원"]',
      );
    expect(ellipse).not.toBeNull();
    ellipse?.click();
    const executes = k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
    expect(executes).toEqual([
      { type: 'updateCanvasObject', objectId: 's1', set: { shape: 'ellipse' } },
    ]);
    const shape = (JSON.parse(k.editor.serialize('json')) as Schema).canvasObjects?.find(
      (o) => o.id === 's1',
    );
    expect(shape).toMatchObject({ shape: 'ellipse' });
  });
});
