import { describe, expect, it } from 'vitest';
import { createErd, type InternalCreateErdOptions } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { fitBounds } from '../../src/render/view.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeLayoutWorkers, relayoutSchema } from '../support/relayout-schema.js';

// 위치 없는 테이블은 임시 격자에 먼저 그리고 배치 결과가 오면 옮긴다. 그 사이의 화면 맞춤은 결과에 다시 맞춘다.

const W = 1000;
const H = 700;

function mount(schema: Schema) {
  const host = createFakeDomHost();
  const box = host.containerEvents as unknown as { clientWidth: number; clientHeight: number };
  box.clientWidth = W;
  box.clientHeight = H;
  const fake = createFakeLayoutWorkers();
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    layoutWorker: fake.factory,
  } as InternalCreateErdOptions);
  const fitted = () => {
    const b = editor.getContentBounds();
    return fitBounds(b && { x: b.x, y: b.y, w: b.width, h: b.height }, W, H);
  };
  /** 마지막 배치 요청의 결과가 온다 */
  const arrive = () => fake.respond(fake.requests().length - 1);
  return { editor, fitted, arrive };
}

describe('배치 결과를 기다리는 동안의 화면 맞춤', () => {
  it('load 바로 뒤에 부른 fitAll은 배치 결과가 오면 새 자리에 다시 맞춘다', () => {
    const m = mount(relayoutSchema(1, { positioned: true }));
    m.editor.load({ format: 'json', text: JSON.stringify(relayoutSchema(9)) });
    m.editor.fitAll();
    const before = m.editor.getViewport();
    m.arrive();
    expect(m.fitted()).not.toEqual(before);
    expect(m.editor.getViewport()).toEqual(m.fitted());
  });

  it('처음 맞춤도 배치 결과에 다시 맞춘다. 그 뒤 첫 여백 변경은 그대로 한 번 다시 맞춘다', () => {
    const m = mount(relayoutSchema(9));
    m.arrive();
    expect(m.editor.getViewport()).toEqual(m.fitted());
    const before = m.editor.getViewport();
    m.editor.setViewInsets({ left: 200 });
    expect(m.editor.getViewport()).not.toEqual(before);
  });

  it('결과가 오기 전에 화면을 옮겼으면 그 화면을 지킨다', () => {
    const m = mount(relayoutSchema(9));
    m.editor.fitAll();
    m.editor.setViewport({ x: 5, y: 6, zoom: 0.5 });
    m.arrive();
    expect(m.editor.getViewport()).toEqual({ x: 5, y: 6, zoom: 0.5 });
  });

  it('모두 자리가 있을 때 맞춘 화면은 뒤에 들어온 테이블의 배치로 옮기지 않는다', () => {
    const m = mount(relayoutSchema(3, { positioned: true }));
    m.editor.fitAll();
    const before = m.editor.getViewport();
    m.editor.execute({
      type: 'addTable',
      table: { id: 'later', physicalName: 'later', columns: [] },
    });
    m.arrive();
    expect(m.editor.getViewport()).toEqual(before);
  });
});
