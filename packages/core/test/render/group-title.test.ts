// 그룹 제목은 배율과 관계없이 화면에서 같은 크기다(2026-12-28 사용자 요청)
import { describe, expect, it } from 'vitest';
import { groupTitleLayout } from '../../src/render/group-title.js';

const ZOOMS = [0.05, 0.2, 0.5, 0.65, 1, 2, 4];

describe('펼친 그룹 제목', () => {
  it('글자·탭 높이·여백·접기 표시가 어느 배율에서나 화면에서 같다', () => {
    for (const zoom of ZOOMS) {
      const at = groupTitleLayout(1 / zoom, 100_000, 60, false);
      expect(at).not.toBeNull();
      if (!at) continue;
      expect(at.size * zoom).toBeCloseTo(13, 6);
      expect(at.plate.h * zoom).toBeCloseTo(26, 6);
      expect(at.left * zoom).toBeCloseTo(27, 6);
      expect(at.scale * zoom).toBeCloseTo(1, 6);
    }
  });

  it('탭은 언제나 상자 윗변 위에 얹히고 상자보다 넓어지지 않는다', () => {
    for (const zoom of ZOOMS) {
      const plate = groupTitleLayout(1 / zoom, 100_000, 60, false)?.plate;
      expect((plate?.y ?? 0) + (plate?.h ?? 0)).toBeCloseTo(0, 9);
    }
    expect(groupTitleLayout(1, 60, 200, false)?.plate.w).toBe(60);
  });

  it('화면에서 너무 좁은 상자에는 그리지 않는다', () => {
    expect(groupTitleLayout(1 / 0.1, 400, 60, false)).toBeNull();
    expect(groupTitleLayout(1 / 0.2, 400, 60, false)).not.toBeNull();
  });
});

describe('접힌 그룹 제목', () => {
  it('어느 배율에서나 글자가 13px이고, 상자는 가운데를 지키며 제목보다 작아지지 않는다', () => {
    for (const zoom of ZOOMS) {
      const at = groupTitleLayout(1 / zoom, 130, 88, true);
      if (!at) throw new Error('no title');
      const { plate } = at;
      const text = (88 * at.size) / 14;
      expect(at.size * zoom).toBeCloseTo(13, 6);
      expect(plate.w).toBeGreaterThanOrEqual(130);
      expect(plate.h * zoom).toBeGreaterThanOrEqual(26 - 1e-9);
      expect(plate.x + plate.w / 2).toBeCloseTo(65, 6);
      expect(plate.y + plate.h / 2).toBeCloseTo(20, 6);
      // 접기 표시와 글자가 상자 안에 든다
      expect(at.chevronX - 5 * at.scale).toBeGreaterThan(plate.x);
      expect(at.left + text).toBeLessThan(plate.x + plate.w);
    }
  });
});
