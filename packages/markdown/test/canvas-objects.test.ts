// @vitest-environment happy-dom
// 마크다운 erd 블록의 캔버스 물건 (SPEC-CANVAS-001 REQ-CAN-025, design.md §10, AC-CAN-025 (1)).
// 블록 원문(C0 .erd)을 읽은 스키마가 물건 넷을 그대로 엔진에 넘기는지 본다. 엔진은 가짜(happy-dom에 WebGL2가 없음)이고,
// 그릴 장면은 core 장면 빌더로 탭마다 센다("전체" 탭 셋 + sales 탭 text_1 하나).
import { serializeErd, type CreateErdOptions, type ErdEditor } from '@erd-js/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvasScene } from '../../core/src/render/render-data/canvas-objects.js';
import { LIGHT_THEME } from '../../core/src/render/theme.js';
import { canvasFixture } from '../../core/test/support/canvas-fixture.js';
import { renderErdBlocks } from '../src/render-blocks.js';

/** 붙은 엔진에 넘긴 옵션 */
const created: CreateErdOptions[] = [];
const createEditor = (container: HTMLElement, options: CreateErdOptions): ErdEditor => {
  created.push(options);
  container.append(container.ownerDocument.createElement('canvas'));
  return {
    on: () => () => undefined,
    serialize: () => '',
    readFrame: () => null,
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport: () => undefined,
    release: () => undefined,
  } as unknown as ErdEditor;
};

let observe: ((target: Element) => void) | null = null;
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  document.body.replaceChildren();
  created.length = 0;
  frames = [];
  // 보이자마자 알린다(IntersectionObserver), 프레임은 손으로 돌린다
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(readonly callback: IntersectionObserverCallback) {
        observe = (target) =>
          this.callback(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AC-CAN-025 (1) 마크다운 erd 블록', () => {
  it('AC-CAN-025 (1) C0 블록을 붙이면 엔진이 받은 스키마에 물건 넷이 있고, 그릴 장면의 물건도 넷이다', () => {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.className = 'language-erd';
    code.textContent = serializeErd(canvasFixture());
    pre.append(code);
    document.body.append(pre);
    renderErdBlocks(document.body, { createEditor, height: 300 });
    const frame = document.querySelector('.erd-js-frame') as HTMLElement;
    Object.defineProperty(frame, 'getBoundingClientRect', {
      value: () => ({ top: 0, bottom: 300, left: 0, right: 100, width: 100, height: 300 }),
    });
    observe?.(frame);
    for (let i = 0; i < 10 && frames.length > 0; i++) frames.splice(0).forEach((f) => f(0));
    expect(created).toHaveLength(1);
    const schema = created[0]?.schema;
    if (!schema) throw new Error('no schema');
    expect((schema.canvasObjects ?? []).map((o) => o.id)).toEqual([
      'note_1',
      'shape_1',
      'text_1',
      'line_1',
    ]);
    const scene = createCanvasScene();
    const drawn: string[] = [];
    for (const area of [null, 'sales']) {
      scene.update(schema, area, LIGHT_THEME);
      drawn.push(...scene.items.map((item) => item.object.id));
    }
    expect(drawn.sort()).toEqual(['line_1', 'note_1', 'shape_1', 'text_1']);
  });
});
