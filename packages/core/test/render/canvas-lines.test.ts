// 선분, 경계 점, 화살촉 (SPEC-CANVAS-001 REQ-CAN-023, design.md §3·§5, AC-CAN-023).
// 붙은 끝은 대상 경계 위 점(사각형 변, 타원 식)에 그리고, 화살촉 인스턴스 수는 none 0, start 1, end 1, both 2다.
// 테이블 대상 외곽은 렌더 데이터(line-targets.ts)에서 읽는다: 접힌 그룹의 숨은 소속은 그룹 상자, 숨은 테이블은 null.
import { describe, expect, it } from 'vitest';
import type { CanvasArrow, CanvasLineObject, CanvasObject, Schema } from '../../src/model/types.js';
import {
  ARROW_CODE,
  CANVAS_STRIDE,
  SEGMENT_CODE,
  createCanvasScene,
} from '../../src/render/render-data/canvas-objects.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { lineTargetBoxes, tableTargetBox } from '../../src/render/line-targets.js';
import { LIGHT_THEME } from '../../src/render/theme.js';
import { canvasFixture } from '../support/canvas-fixture.js';

const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
  view: { names: 'logical', notation: 'ie' },
});

const S: CanvasObject = { id: 's', kind: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 60 };
const E = (x = 300, y = 0): CanvasObject => ({
  id: 'e',
  kind: 'shape',
  shape: 'ellipse',
  x,
  y,
  w: 100,
  h: 60,
});
const L = (arrow: CanvasArrow = 'both'): CanvasLineObject => ({
  id: 'l',
  kind: 'line',
  from: { ref: 's' },
  to: { ref: 'e' },
  arrow,
});

/** 선 인스턴스(앞 층) 가운데 그 코드의 수 */
function countCode(front: Float32Array, count: number, code: number): number {
  let n = 0;
  for (let i = 0; i < count; i++) if (front[i * CANVAS_STRIDE + 12] === code) n += 1;
  return n;
}

/** 타원 (cx, cy, rx, ry) 식의 값 − 1 */
const ellipseError = (x: number, y: number, ex: number, ey: number): number => {
  const rx = 50;
  const ry = 30;
  return ((x - (ex + rx)) / rx) ** 2 + ((y - (ey + ry)) / ry) ** 2 - 1;
};

describe('AC-CAN-023 선분, 경계 점, 화살촉', () => {
  it('AC-CAN-023 (1) 시작점은 사각형 s의 오른쪽 변 위, 끝점은 타원 e 위다', () => {
    const scene = createCanvasScene();
    scene.update(schemaOf([S, E(), L()]), null, LIGHT_THEME);
    const seg = scene.items.find((i) => i.object.id === 'l')?.segment;
    expect(seg).toBeTruthy();
    expect(seg?.x0).toBeCloseTo(100, 6);
    expect(seg?.y0).toBeGreaterThanOrEqual(0);
    expect(seg?.y0).toBeLessThanOrEqual(60);
    expect(Math.abs(ellipseError(seg?.x1 ?? 0, seg?.y1 ?? 0, 300, 0))).toBeLessThanOrEqual(1 / 64);
  });

  it('AC-CAN-023 (2) e를 (40, 80)까지 옮기는 프레임마다 끝점이 그 자리 e의 경계 점이다', () => {
    const scene = createCanvasScene();
    for (let step = 0; step <= 4; step++) {
      const ex = 300 + step * 10;
      const ey = step * 20;
      scene.update(schemaOf([S, E(ex, ey), L()]), null, LIGHT_THEME);
      const seg = scene.items.find((i) => i.object.id === 'l')?.segment;
      expect(Math.abs(ellipseError(seg?.x1 ?? 0, seg?.y1 ?? 0, ex, ey))).toBeLessThanOrEqual(
        1 / 64,
      );
    }
  });

  it('AC-CAN-023 (2) 미리보기로 옮겨도 끝점이 미리보기 자리의 경계 점이다', () => {
    const scene = createCanvasScene();
    const schema = schemaOf([S, E(), L()]);
    scene.setPreview(new Map([['e', { x: 340, y: 80 }]]));
    scene.update(schema, null, LIGHT_THEME);
    const seg = scene.items.find((i) => i.object.id === 'l')?.segment;
    expect(Math.abs(ellipseError(seg?.x1 ?? 0, seg?.y1 ?? 0, 340, 80))).toBeLessThanOrEqual(1 / 64);
    expect(scene.targetBox('e')).toMatchObject({ x: 340, y: 80 });
  });

  it('AC-CAN-023 (3) 화살촉 인스턴스 수: none 0, start 1, end 1, both 2', () => {
    const want: Array<[CanvasArrow, number]> = [
      ['none', 0],
      ['start', 1],
      ['end', 1],
      ['both', 2],
    ];
    for (const [arrow, n] of want) {
      const scene = createCanvasScene();
      scene.update(schemaOf([S, E(), L(arrow)]), null, LIGHT_THEME);
      expect(countCode(scene.front, scene.frontCount, ARROW_CODE)).toBe(n);
      expect(countCode(scene.front, scene.frontCount, SEGMENT_CODE)).toBeGreaterThanOrEqual(1);
    }
  });

  it('대상이 지금 탭에 없으면 선을 그리지 못한다(segment null)', () => {
    const scene = createCanvasScene();
    const line: CanvasLineObject = {
      id: 'l',
      kind: 'line',
      from: { ref: 'gone' },
      to: { x: 10, y: 10 },
    };
    scene.update(schemaOf([line]), null, LIGHT_THEME);
    const item = scene.items.find((i) => i.object.id === 'l');
    expect(item?.segment ?? null).toBeNull();
  });

  it('꺾은선·곡선은 점 여럿의 길을 만든다', () => {
    for (const route of ['elbow', 'curve'] as const) {
      const scene = createCanvasScene();
      scene.update(schemaOf([S, E(300, 200), { ...L(), route }]), null, LIGHT_THEME);
      const path = scene.items.find((i) => i.object.id === 'l')?.path;
      expect(path?.points.length ?? 0).toBeGreaterThan(2);
    }
  });
});

describe('line-targets: 렌더 데이터 기준 선 끝 대상 외곽', () => {
  it('지금 탭의 메모·도형은 모델 상자, 글자·선·다른 탭 물건은 null', () => {
    const data = createRenderData(canvasFixture());
    const boxOf = lineTargetBoxes(data);
    expect(boxOf('note_1')).toEqual({ x: 120, y: 80, w: 200, h: 120, shape: 'rect' });
    expect(boxOf('shape_1')).toEqual({ x: 400, y: 60, w: 160, h: 100, shape: 'cylinder' });
    expect(boxOf('line_1')).toBeNull();
    expect(boxOf('text_1')).toBeNull();
    expect(boxOf('nope')).toBeNull();
  });

  it('over가 값을 주면 그 값을 먼저 쓴다', () => {
    const data = createRenderData(canvasFixture());
    const over = { x: 1, y: 2, w: 3, h: 4, shape: 'rect' as const };
    const boxOf = lineTargetBoxes(data, (id) => (id === 'note_1' ? over : undefined));
    expect(boxOf('note_1')).toBe(over);
  });

  it('테이블은 그린 사각형, 접힌 그룹의 소속은 그룹 상자', () => {
    const schema = canvasFixture();
    const data = createRenderData(schema);
    const box = tableTargetBox(data, 'customer');
    expect(box).toMatchObject({ x: 0, y: 400, shape: 'rect' });
    expect(box?.w ?? 0).toBeGreaterThan(0);
    const collapsed = canvasFixture();
    collapsed.groups = [{ id: 'g1', name: 'g1', collapsed: true }];
    const folded = createRenderData(collapsed);
    const g = folded.groups.indexOf('g1');
    const r = folded.groups.rect(g);
    expect(tableTargetBox(folded, 'orders')).toEqual({
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      shape: 'rect',
    });
  });

  it('지금 탭에 없는 테이블은 null', () => {
    const schema = canvasFixture();
    schema.view = { names: 'logical', notation: 'ie', subjectAreaId: 'sales' };
    const data = createRenderData(schema);
    expect(tableTargetBox(data, 'item')).toBeNull();
    expect(tableTargetBox(data, 'ghost')).toBeNull();
    expect(tableTargetBox(data, 'customer')).not.toBeNull();
  });
});
