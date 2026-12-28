// PNG 내보내기의 계산과 이름 (src/image/plan.ts)
import { describe, expect, it } from 'vitest';
import {
  IMAGE_MARGIN,
  IMAGE_MAX_AREA,
  IMAGE_MAX_SIDE,
  IMAGE_SCALE,
  areaTargets,
  contentBox,
  cropBox,
  imagePlan,
  union,
} from '../../src/image/plan.js';

describe('그릴 자리와 배율', () => {
  it('보통 크기는 두 배로, 둘레에 여유를 두고 그린다', () => {
    expect(imagePlan({ x: 10, y: -20, width: 400, height: 300 })).toEqual({
      x: 10 - IMAGE_MARGIN,
      y: -20 - IMAGE_MARGIN,
      scale: IMAGE_SCALE,
      width: (400 + 2 * IMAGE_MARGIN) * IMAGE_SCALE,
      height: (300 + 2 * IMAGE_MARGIN) * IMAGE_SCALE,
    });
  });

  it('너무 크면 한 변과 넓이의 상한 안으로 배율을 낮춘다', () => {
    for (const [width, height] of [
      [60_000, 500],
      [500, 60_000],
      [20_000, 20_000],
    ] as const) {
      const plan = imagePlan({ x: 0, y: 0, width, height });
      expect(plan.scale).toBeLessThan(IMAGE_SCALE);
      expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(IMAGE_MAX_SIDE);
      expect(plan.width * plan.height).toBeLessThanOrEqual(IMAGE_MAX_AREA);
    }
  });
});

describe('빈 가장자리 자르기', () => {
  /** 8×6 흰 그림에 점을 찍는다 */
  const image = (...dots: [number, number][]): Uint8ClampedArray => {
    const data = new Uint8ClampedArray(8 * 6 * 4).fill(255);
    for (const [x, y] of dots) data[(y * 8 + x) * 4] = 0;
    return data;
  };
  const box = (...dots: [number, number][]) => contentBox(image(...dots), 8, 6, [255, 255, 255]);

  it('바탕과 다른 점을 모두 감싼다. 점이 여러 줄이어도 오른쪽 끝이 밀리지 않는다', () => {
    expect(box([2, 1], [2, 2], [2, 3], [2, 4])).toEqual({ left: 2, top: 1, right: 3, bottom: 5 });
    expect(box([5, 0], [1, 5])).toEqual({ left: 1, top: 0, right: 6, bottom: 6 });
    expect(box([7, 5])).toEqual({ left: 7, top: 5, right: 8, bottom: 6 });
    expect(box()).toBeNull();
  });

  it('칸들의 사각형을 합치고 여백을 두르되 그린 범위를 넘지 않는다', () => {
    const plan = { x: 0, y: 0, scale: 1, width: 100, height: 100 };
    const all = union(union(null, { left: 30, top: 40, right: 50, bottom: 60 }), {
      left: 45,
      top: 10,
      right: 90,
      bottom: 55,
    });
    expect(all).toEqual({ left: 30, top: 10, right: 90, bottom: 60 });
    expect(cropBox(all, plan)).toEqual({ left: 6, top: 0, right: 100, bottom: 84 });
  });
});

describe('주제 영역마다 파일 이름', () => {
  it('파일 이름에 못 쓰는 글자를 바꾸고, 겹치면 번호를 붙인다', () => {
    const areas = ['주문/상품', '주문:상품', 'HR', 'hr', '..', ' 끝. '].map((name, i) => ({
      id: `a${i}`,
      name,
      tableIds: [],
    }));
    expect(areaTargets('shop', areas)).toEqual([
      { subjectAreaId: 'a0', fileName: 'shop.주문_상품.png' },
      { subjectAreaId: 'a1', fileName: 'shop.주문_상품-2.png' },
      { subjectAreaId: 'a2', fileName: 'shop.HR.png' },
      { subjectAreaId: 'a3', fileName: 'shop.hr-2.png' },
      { subjectAreaId: 'a4', fileName: 'shop._.png' },
      { subjectAreaId: 'a5', fileName: 'shop.끝.png' },
    ]);
  });
});
