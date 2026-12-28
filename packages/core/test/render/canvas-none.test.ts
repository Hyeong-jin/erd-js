// SPEC-CANVAS-001 K27(2026-12-09 사용자 결정): 색 값 'none' = 칠하지 않음. 메모 채움 '없음'은 fill: none으로 저장하고
// 그림자·접힌 모서리 없는 투명 메모가 된다(테두리는 정했을 때만, 글은 캔버스 글 색, 뒤 물건 글을 가리지 않는다).
// 도형은 fill이 없으면 이미 칠하지 않으므로 'none'도 같게 본다. .erd·JSON·YAML은 'none'을 글자 그대로 저장한다
import { describe, expect, it } from 'vitest';
import {
  CANVAS_COLOR_NONE,
  CANVAS_STRIDE,
  NOTE_CODE,
  SHAPE_CODE,
  canvasFillOf,
  canvasTextColor,
  createCanvasScene,
} from '../../src/render/render-data/canvas-objects.js';
import type { CanvasBoxObject, CanvasObject, Schema } from '../../src/model/types.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { parseErd, serializeErd } from '../../src/formats/erd/index.js';
import { parseJsonSchema, serializeJsonSchema } from '../../src/formats/json.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';

const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
  view: { names: 'logical', notation: 'ie' },
});
const note = (id: string, extra: Partial<CanvasBoxObject> = {}): CanvasBoxObject => ({
  id,
  kind: 'note',
  x: 0,
  y: 0,
  w: 160,
  h: 80,
  text: id,
  ...extra,
});

describe("K27 색 'none' — 칠하지 않음", () => {
  it("예약 값은 'none'이다", () => {
    expect(CANVAS_COLOR_NONE).toBe('none');
  });

  for (const theme of [LIGHT_THEME, DARK_THEME]) {
    it(`채움: 메모 none → 없음, 메모 채움 없음 → 노랑(새 메모 기본 그대로), 도형 none·없음 → 없음 (${theme === DARK_THEME ? '어둠' : '밝음'})`, () => {
      expect(canvasFillOf(note('a', { fill: 'none' }), theme)).toBeNull();
      expect(canvasFillOf(note('a'), theme)).toEqual(
        canvasFillOf(note('a', { fill: 'yellow' }), theme),
      );
      expect(canvasFillOf(note('a'), theme)).not.toBeNull();
      const shape: CanvasBoxObject = { ...note('s'), kind: 'shape', shape: 'rect' };
      expect(canvasFillOf(shape, theme)).toBeNull();
      expect(canvasFillOf({ ...shape, fill: 'none' }, theme)).toBeNull();
    });

    it('글 색: 투명 메모는 캔버스 글 색, 글 색을 정하면 그 색', () => {
      expect(canvasTextColor(note('a', { fill: 'none' }), theme)).toEqual(theme.textLogical);
      expect(canvasTextColor(note('a', { fill: 'none', textColor: '#FF0000' }), theme)).toEqual([
        1, 0, 0,
      ]);
      // 글 색 none은 "자동"과 같다
      expect(canvasTextColor(note('a', { fill: 'none', textColor: 'none' }), theme)).toEqual(
        theme.textLogical,
      );
    });
  }

  it('장면: 투명 메모 인스턴스는 채움 불투명도 0·그림자 0·접힌 모서리 없는 사각형, 테두리는 정했을 때만', () => {
    const scene = createCanvasScene();
    scene.update(
      schemaOf([
        note('plain'),
        note('clear', { fill: 'none' }),
        note('framed', { fill: 'none', borderWidth: 2 }),
      ]),
      null,
      LIGHT_THEME,
    );
    // 메모는 기본 앞 층
    const at = (k: number, i: number) => scene.front[k * CANVAS_STRIDE + i];
    // 보통 메모: 노랑 채움·그림자·메모 모양
    expect([at(0, 7), at(0, 12)]).toEqual([1, NOTE_CODE]);
    expect(at(0, 14)).toBeGreaterThan(0);
    // 투명 메모
    expect([at(1, 7), at(1, 11), at(1, 12), at(1, 14)]).toEqual([0, 0, SHAPE_CODE.rect, 0]);
    // 테두리를 정한 투명 메모는 테두리만
    expect([at(2, 7), at(2, 11), at(2, 12), at(2, 14)]).toEqual([0, 2, SHAPE_CODE.rect, 0]);
    // 글은 캔버스 글 색
    expect(scene.texts.find((t) => t.id === 'clear')?.color).toEqual(LIGHT_THEME.textLogical);
  });

  it('장면: 투명 메모는 칠하지 않은 도형과 같은 인스턴스(채움 0)라 뒤에 그려도 앞 물건 글을 가리지 않는다', () => {
    const scene = createCanvasScene();
    const shape: CanvasBoxObject = {
      ...note('s'),
      kind: 'shape',
      shape: 'rect',
      color: 'none',
      layer: 'front',
    };
    scene.update(schemaOf([note('over', { fill: 'none' }), shape]), null, LIGHT_THEME);
    expect(scene.frontCount).toBe(2);
    const a = [...scene.front.subarray(0, 15)];
    const b = [...scene.front.subarray(CANVAS_STRIDE, CANVAS_STRIDE + 15)];
    expect(a).toEqual(b);
  });

  it('K29: 테두리 색 none은 모든 도형 모양·메모에서 테두리 굵기 0 인스턴스(굵기 값은 모델에 그대로)', () => {
    const scene = createCanvasScene();
    const kinds = ['rect', 'rounded', 'ellipse', 'diamond', 'cylinder'] as const;
    const objects: CanvasObject[] = [
      ...kinds.map((shape) => ({
        ...note(shape),
        kind: 'shape' as const,
        shape,
        color: 'none',
        borderWidth: 4 as const,
      })),
      ...kinds.map((shape) => ({
        ...note(`${shape}_d`),
        kind: 'shape' as const,
        shape,
        color: 'none',
        layer: 'front' as const,
      })),
      note('note_n', { color: 'none', borderWidth: 2 }),
    ];
    scene.update(schemaOf(objects), null, LIGHT_THEME);
    expect(scene.backCount + scene.frontCount).toBe(objects.length);
    for (let k = 0; k < scene.backCount; k++) expect(scene.back[k * CANVAS_STRIDE + 11]).toBe(0);
    for (let k = 0; k < scene.frontCount; k++) expect(scene.front[k * CANVAS_STRIDE + 11]).toBe(0);
    expect((objects[0] as CanvasBoxObject).borderWidth).toBe(4);
  });

  it('테두리 색 none은 테두리를 긋지 않는다', () => {
    const scene = createCanvasScene();
    scene.update(schemaOf([note('n', { color: 'none', borderWidth: 2 })]), null, LIGHT_THEME);
    expect(scene.front[11]).toBe(0);
  });

  it(".erd·JSON·YAML이 'none'을 글자 그대로 저장하고 다시 읽는다", () => {
    const schema = schemaOf([
      note('n1', { fill: 'none', color: 'none', textColor: 'none', borderWidth: 1 }),
      { ...note('s1'), kind: 'shape', shape: 'ellipse', fill: 'none' },
    ]);
    const erd = serializeErd(schema);
    expect(erd).toContain('fill: "none"');
    const back = parseErd(erd);
    expect(back.errors).toEqual([]);
    expect(back.schema.canvasObjects).toEqual(schema.canvasObjects);
    expect(serializeErd(back.schema)).toBe(erd);
    expect(parseJsonSchema(serializeJsonSchema(schema)).canvasObjects).toEqual(
      schema.canvasObjects,
    );
    expect(parseYamlSchema(serializeYamlSchema(schema)).canvasObjects).toEqual(
      schema.canvasObjects,
    );
  });
});
