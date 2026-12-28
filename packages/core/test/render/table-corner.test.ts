// 테이블 둥근 모서리: 상자 거리 함수(셰이더와 같은 식)와 그림자 덮개가 모서리를 따라간다.
import { describe, expect, it } from 'vitest';
import {
  TABLE_BOX_FS,
  TABLE_RADIUS,
  boxRadius,
  roundedBoxDistance,
  tableShadowAlphaAt,
} from '../../src/render/pipelines/table-box.js';

describe('테이블 둥근 모서리', () => {
  it('모서리 꼭짓점은 상자 밖(버림), 변 가운데와 모서리 안쪽은 상자 안이다', () => {
    const r = boxRadius(200, 120);
    expect(r).toBe(TABLE_RADIUS);
    expect(roundedBoxDistance(0.5, 0.5, 200, 120, r)).toBeGreaterThan(0);
    expect(roundedBoxDistance(199.5, 119.5, 200, 120, r)).toBeGreaterThan(0);
    expect(roundedBoxDistance(100, 0.5, 200, 120, r)).toBeLessThan(0);
    expect(roundedBoxDistance(r, r, 200, 120, r)).toBeLessThan(0);
  });

  it('작은 상자는 반지름을 짧은 변의 절반까지 줄인다', () => {
    expect(boxRadius(8, 40)).toBe(4);
  });

  it('조각 셰이더가 같은 거리 함수로 모서리 밖을 버린다', () => {
    expect(TABLE_BOX_FS).toContain('roundedBoxDistance');
    expect(TABLE_BOX_FS).toContain('discard');
  });

  it('그림자도 둥글다: 옮긴 사각형의 모서리 꼭짓점 쪽은 변 쪽보다 옅다', () => {
    const base = { width: 200, height: 120, opacity: 1 };
    const corner = tableShadowAlphaAt({ ...base, x: 201, y: 123 });
    const edge = tableShadowAlphaAt({ ...base, x: 100, y: 123 });
    expect(corner).toBeLessThan(edge);
  });
});
