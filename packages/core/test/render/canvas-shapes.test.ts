// 캔버스 도형 모양과 테두리 (SPEC-CANVAS-001 REQ-CAN-008, design.md §6.1, AC-CAN-008).
// 렌더 데이터 인스턴스(모양 번호·테두리 굵기·점선 비트)와, 셰이더가 쓰는 장치 굵기 식·대시 맞춤을 본다.
// 모양마다 기준 그림과 같은지(1)는 실제 GL이 필요해 e2e/canvas-shapes.spec.ts가 본다.
import { describe, expect, it } from 'vitest';
import { SHAPE_KINDS } from '../../src/model/canvas-objects.js';
import type { CanvasBoxObject, Schema, ShapeKind } from '../../src/model/types.js';
import { fitDash, outlineSides } from '../../src/render/dash-pattern.js';
import { deviceWidth } from '../../src/render/line-rule.js';
import {
  CANVAS_DASHED,
  CANVAS_STRIDE,
  SHAPE_CODE,
  createCanvasScene,
} from '../../src/render/render-data/canvas-objects.js';
import { LIGHT_THEME } from '../../src/render/theme.js';

const shape = (
  id: string,
  kind: ShapeKind,
  extra: Partial<CanvasBoxObject> = {},
): CanvasBoxObject => ({
  id,
  kind: 'shape',
  shape: kind,
  x: 0,
  y: 0,
  w: 120,
  h: 80,
  ...extra,
});
const schemaOf = (objects: CanvasBoxObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
});
/** 뒤 층(도형 기본 층) 인스턴스 k의 값 i */
function sceneOf(objects: CanvasBoxObject[]) {
  const scene = createCanvasScene();
  scene.update(schemaOf(objects), null, LIGHT_THEME);
  return (k: number, i: number): number | undefined => scene.back[k * CANVAS_STRIDE + i];
}

describe('AC-CAN-008 모양과 테두리', () => {
  it('AC-CAN-008 (1) 모양 다섯이 저마다 다른 모양 번호로 뒤 층에 들어간다', () => {
    const at = sceneOf(SHAPE_KINDS.map((k) => shape(k, k)));
    expect(SHAPE_KINDS.map((_, i) => at(i, 12))).toEqual(SHAPE_KINDS.map((k) => SHAPE_CODE[k]));
    expect(new Set(SHAPE_KINDS.map((k) => SHAPE_CODE[k])).size).toBe(5);
  });

  it('AC-CAN-008 (2) 테두리 1·2·4 실선과 2 점선: 인스턴스 굵기(CSS px)와 점선 비트', () => {
    const at = sceneOf([
      shape('w1', 'rect', { borderWidth: 1 }),
      shape('w2', 'rect', { borderWidth: 2 }),
      shape('w4', 'rect', { borderWidth: 4 }),
      shape('d2', 'rect', { borderWidth: 2, dashed: true }),
    ]);
    expect([0, 1, 2, 3].map((k) => at(k, 11))).toEqual([1, 2, 4, 2]);
    expect([0, 1, 2, 3].map((k) => ((at(k, 13) ?? 0) & CANVAS_DASHED) !== 0)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it('AC-CAN-008 (2) 장치 굵기는 deviceWidth(w, r): DPR 1·1.25·1.5·2에서 정수 장치 px', () => {
    const expected: Record<number, number[]> = {
      1: [1, 2, 4],
      1.25: [1, 3, 5],
      1.5: [2, 3, 6],
      2: [2, 4, 8],
    };
    for (const r of [1, 1.25, 1.5, 2]) {
      expect(
        [1, 2, 4].map((w) => deviceWidth(w, r)),
        `DPR ${r}`,
      ).toEqual(expected[r]);
    }
  });

  it('AC-CAN-008 (3) 점선의 가로·세로 대시 길이가 같다(변 길이가 달라도 기본 대시 그대로)', () => {
    for (const [w, h] of [
      [120, 80],
      [200, 40],
      [60, 160],
    ] as const) {
      const [top, right] = outlineSides(SHAPE_CODE.rect, w, h);
      const across = fitDash(top ?? 0, 2);
      const down = fitDash(right ?? 0, 2);
      expect(across.dash, `${w}x${h}`).toBe(down.dash);
      expect(across.count).toBeGreaterThan(0);
      expect(down.count).toBeGreaterThan(0);
    }
  });
});
