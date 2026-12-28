// SPEC-CANVAS-001 캔버스 물건 깊이 매기기 (2026-12-09 사용자 보고: 아래 물건 글이 위 물건 바탕 위에 보임 / 초점 물건을 맨 위로).
// 층(그리는 차례) 안에서 뒤에 그리는 물건일수록 가깝다(깊이 칸 수가 작다). 물건 글은 제 바탕 바로 위(칸 수 − 1)라
// 뒤에 그린 칠한 물건이 앞 물건 글을 픽셀 단위로 가린다. 칠하지 않은 도형은 가리지 않는다. 초점 물건은 앞 층 맨 뒤(가장 가까움)로 올린다.
import { describe, expect, it } from 'vitest';
import {
  canvasDepths,
  createCanvasScene,
  occludes,
  CANVAS_STRIDE,
  type CanvasDepth,
} from '../../src/render/render-data/canvas-objects.js';
import type { CanvasBoxObject, CanvasObject, Schema } from '../../src/model/types.js';
import { LIGHT_THEME } from '../../src/render/theme.js';

const item = (id: string, layer: 'back' | 'front', opaque = true) => ({ id, layer, opaque });
const get = (m: Map<string, CanvasDepth>, id: string): CanvasDepth => m.get(id) as CanvasDepth;

describe('canvasDepths — 층 안 차례', () => {
  it('뒤에 그리는 물건일수록 깊이 칸 수가 작고(가깝고), 글은 제 바탕 바로 위다', () => {
    const m = canvasDepths([item('a', 'front'), item('b', 'front'), item('c', 'front')], null);
    expect([get(m, 'a').fill, get(m, 'b').fill, get(m, 'c').fill]).toEqual([6, 4, 2]);
    for (const id of ['a', 'b', 'c']) expect(get(m, id).text).toBe(get(m, id).fill - 1);
    // 모든 깊이는 1 이상(0은 비워 둔다)
    expect(Math.min(...[...m.values()].map((d) => d.text))).toBe(1);
  });

  it('층마다 따로 센다(뒤 층과 앞 층은 서로 가리지 않는다)', () => {
    const m = canvasDepths([item('b1', 'back'), item('f1', 'front'), item('b2', 'back')], null);
    expect(get(m, 'b1')).toMatchObject({ pass: 'back', fill: 4 });
    expect(get(m, 'b2')).toMatchObject({ pass: 'back', fill: 2 });
    expect(get(m, 'f1')).toMatchObject({ pass: 'front', fill: 2 });
    expect(occludes(get(m, 'f1'), get(m, 'b1'))).toBe(false);
  });

  it('뒤에 그린 칠한 물건은 앞 물건 글을 가리고, 앞 물건은 뒤 물건 글을 가리지 않는다', () => {
    const m = canvasDepths([item('a', 'front'), item('b', 'front')], null);
    expect(occludes(get(m, 'b'), get(m, 'a'))).toBe(true);
    expect(occludes(get(m, 'a'), get(m, 'b'))).toBe(false);
    // 자기 바탕은 제 글을 가리지 않는다
    expect(occludes(get(m, 'a'), get(m, 'a'))).toBe(false);
  });

  it('칠하지 않은 도형(과 글자 물건)은 가리지 않는다', () => {
    const m = canvasDepths(
      [item('a', 'back'), item('hollow', 'back', false), item('label', 'back', false)],
      null,
    );
    expect(occludes(get(m, 'hollow'), get(m, 'a'))).toBe(false);
    expect(occludes(get(m, 'label'), get(m, 'a'))).toBe(false);
    expect(get(m, 'hollow').opaque).toBe(false);
  });
});

describe('canvasDepths — 초점 물건 올리기', () => {
  it('초점 물건은 층과 상관없이 앞 층 맨 위(가장 가까움)이고 나머지 차례는 그대로다', () => {
    const list = [
      item('b1', 'back'),
      item('raised', 'back'),
      item('f1', 'front'),
      item('f2', 'front'),
    ];
    const m = canvasDepths(list, 'raised');
    expect(get(m, 'raised')).toMatchObject({ pass: 'front', fill: 2, text: 1 });
    expect(get(m, 'f1').fill).toBeGreaterThan(get(m, 'f2').fill);
    expect(get(m, 'f2').fill).toBeGreaterThan(get(m, 'raised').fill);
    expect(get(m, 'b1')).toMatchObject({ pass: 'back', fill: 2 });
    for (const id of ['f1', 'f2']) expect(occludes(get(m, 'raised'), get(m, id))).toBe(true);
  });

  it('올린 물건이 없거나 지금 목록에 없으면 차례 그대로', () => {
    const list = [item('a', 'front'), item('b', 'front')];
    expect(canvasDepths(list, 'gone')).toEqual(canvasDepths(list, null));
  });
});

// ── 장면: 인스턴스 배열과 글 항목이 깊이·층을 따른다 ──

const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
  view: { names: 'logical', notation: 'ie' },
});
const shape = (id: string, extra: Partial<CanvasBoxObject> = {}): CanvasBoxObject => ({
  id,
  kind: 'shape',
  shape: 'rect',
  x: 0,
  y: 0,
  w: 100,
  h: 60,
  fill: 'blue',
  text: id,
  ...extra,
});

describe('createCanvasScene — 깊이와 올리기', () => {
  it('상자 인스턴스 16번째 값 = 바탕 깊이 칸 수, 글 항목은 제 깊이를 단다', () => {
    const scene = createCanvasScene();
    scene.update(schemaOf([shape('a'), shape('b')]), null, LIGHT_THEME);
    expect(scene.backCount).toBe(2);
    expect([scene.back[15], scene.back[CANVAS_STRIDE + 15]]).toEqual([4, 2]);
    expect(scene.texts.map((t) => [t.id, t.layer, t.depth])).toEqual([
      ['a', 'back', 3],
      ['b', 'back', 1],
    ]);
  });

  it('올린 뒤 층 물건은 앞 층 배열 맨 끝으로 가고 글도 앞 층이다. 내리면 제자리', () => {
    const scene = createCanvasScene();
    const schema = schemaOf([
      shape('a'),
      shape('b'),
      { id: 'n', kind: 'note', x: 0, y: 0, w: 80, h: 80, text: 'n' },
    ]);
    scene.update(schema, null, LIGHT_THEME);
    expect([scene.backCount, scene.frontCount]).toEqual([2, 1]);
    scene.setRaised('a');
    scene.update(schema, null, LIGHT_THEME);
    expect([scene.backCount, scene.frontCount]).toEqual([1, 2]);
    // 앞 층 배열: 메모 다음 올린 a(마지막 = 가장 가까움)
    expect(scene.front[CANVAS_STRIDE + 15]).toBe(2);
    expect(scene.front[15]).toBe(4);
    expect(scene.texts.find((t) => t.id === 'a')).toMatchObject({ layer: 'front', depth: 1 });
    scene.setRaised(null);
    scene.update(schema, null, LIGHT_THEME);
    expect([scene.backCount, scene.frontCount]).toEqual([2, 1]);
    expect(scene.texts.find((t) => t.id === 'a')).toMatchObject({ layer: 'back', depth: 3 });
  });

  it('칠하지 않은 도형은 가리지 않음으로 매긴다(채움 없음)', () => {
    const scene = createCanvasScene();
    const hollow = { ...shape('h') };
    Reflect.deleteProperty(hollow, 'fill');
    scene.update(schemaOf([shape('a'), hollow as CanvasObject]), null, LIGHT_THEME);
    expect(scene.back[CANVAS_STRIDE + 7]).toBe(0);
  });
});
