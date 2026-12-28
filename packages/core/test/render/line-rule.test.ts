// SPEC-VIEW-001 M1 선 규칙 CPU 쌍둥이 시험 (design.md §5.1·§5.3, AC-VIEW-015·016·018 단위 부분).
// 반올림은 CPU·GLSL 모두 floor(x + 0.5)다. DPR 1.5의 1 CSS px 선(정확히 1.5)이 이 동점에 걸린다.
import { describe, expect, it } from 'vitest';
import {
  EDGE_SNAP,
  LINE_RULE_GLSL,
  SNAP_CSS_GLSL,
  discDiameter,
  deviceWidth,
  drawnCenter,
  edgeWidths,
  lineSpan,
  roundHalfUp,
  snapCss,
} from '../../src/render/line-rule.js';
import * as tableBox from '../../src/render/pipelines/table-box.js';
import { NOTATION } from '../../src/render/notation.config.js';
import { edgeWidthAt } from '../../src/render/renderer.js';

/** 판의 장치 비율(DPR)과 1001×801·DPR 1.5 캔버스의 축별 비율(버퍼 1502×1202) */
const RATIOS = [1, 1.25, 1.5, 2, 1502 / 1001, 1202 / 801];
/** CSS 굵기 표(테두리 1·2, 관계선 굵기 범위 1~3의 소수 포함) */
const WIDTHS = [0.5, 1, 1.3, 1.5, 2, 2.6, 3];
/** 중심 위치(CSS px): 화면 이동 0·0.25·0.5·0.75와 화면 아래쪽 */
const CENTERS = [0, 0.25, 0.5, 0.75, 10, 10.25, 10.5, 10.75, 700.25, 799.5];

describe('AC-VIEW-015 선 규칙', () => {
  it('반올림은 floor(x + 0.5): 0.5 동점은 늘 위로', () => {
    expect(roundHalfUp(1.5)).toBe(2);
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(-0.5)).toBe(0);
    expect(roundHalfUp(1.49)).toBe(1);
  });

  it('deviceWidth: 모든 입력에 1 이상 정수, 비율을 따로 받는다', () => {
    for (const r of RATIOS) {
      for (const w of WIDTHS) {
        const d = deviceWidth(w, r);
        expect(Number.isInteger(d), `w=${w} r=${r}`).toBe(true);
        expect(d).toBeGreaterThanOrEqual(1);
        expect(d).toBe(Math.max(1, Math.floor(w * r + 0.5)));
      }
    }
    // DPR 1.5의 1 CSS px 선은 2 장치 px(동점 위로)
    expect(deviceWidth(1, 1.5)).toBe(2);
    // 가로·세로 비율이 다르면 결과도 다르다(같은 CSS 굵기)
    expect(deviceWidth(1, 1.4)).toBe(1);
    expect(deviceWidth(1, 1.6)).toBe(2);
  });

  it('lineSpan: 모든 입력에 정수 시작·끝, 끝 - 시작 = deviceWidth', () => {
    for (const r of RATIOS) {
      for (const w of WIDTHS) {
        for (const c of CENTERS) {
          const s = lineSpan(c, w, r);
          const tag = `c=${c} w=${w} r=${r}`;
          expect(Number.isInteger(s.start), tag).toBe(true);
          expect(Number.isInteger(s.end), tag).toBe(true);
          expect(s.end - s.start, tag).toBe(deviceWidth(w, r));
          // 그려진 중심은 맞춘 중심에서 0.5 장치 px 안
          const snapped = snapCss(c * r);
          expect(Math.abs(drawnCenter(s) - snapped), tag).toBeLessThanOrEqual(0.5);
        }
      }
    }
  });

  it('lineSpan: 홀수 굵기는 픽셀 가운데, 짝수 굵기는 픽셀 경계에 그려진 중심이 온다', () => {
    // 홀수(1 장치 px): 중심 10.5 → [10, 11), 그려진 중심 10.5
    expect(lineSpan(10.5, 1, 1)).toEqual({ start: 10, end: 11 });
    expect(drawnCenter(lineSpan(10.5, 1, 1))).toBe(10.5);
    // 짝수(2 장치 px, DPR 1.5): 중심 10 CSS = 15 장치 → [14, 16), 그려진 중심 15
    expect(lineSpan(10, 1, 1.5)).toEqual({ start: 14, end: 16 });
    expect(drawnCenter(lineSpan(10, 1, 1.5)) % 1).toBe(0);
    for (const c of CENTERS) {
      expect(drawnCenter(lineSpan(c, 1, 1)) % 1).toBe(0.5);
      expect(drawnCenter(lineSpan(c, 1, 2)) % 1).toBe(0);
    }
  });

  it('lineSpan: 가로·세로 비율을 따로 받는다(1001×801, DPR 1.5)', () => {
    const rx = 1502 / 1001;
    const ry = 1202 / 801;
    // 같은 CSS 자리여도 축의 비율로 다른 장치 자리가 된다(아래쪽 y ≥ 700)
    const v = lineSpan(700.25, 1, rx);
    const h = lineSpan(700.25, 1, ry);
    expect(v.end - v.start).toBe(2);
    expect(h.end - h.start).toBe(2);
    expect(Number.isInteger(h.start)).toBe(true);
    expect(h.start).toBe(Math.floor(snapCss(700.25 * ry) - 1 + 0.5));
    expect(v.start).toBe(Math.floor(snapCss(700.25 * rx) - 1 + 0.5));
  });

  it('snapCss를 옮기고 table-box.ts가 같은 것을 다시 내보낸다', () => {
    expect(tableBox.snapCss).toBe(snapCss);
    expect(tableBox.EDGE_SNAP).toBe(EDGE_SNAP);
    expect(tableBox.SNAP_CSS_GLSL).toBe(SNAP_CSS_GLSL);
    expect(snapCss(1 / 128)).toBe(1 / 64);
    expect(snapCss(0.0078)).toBe(0);
  });

  it('GLSL 쌍둥이: floor(x + 0.5) 반올림을 쓰고 GLSL round는 쓰지 않는다', () => {
    expect(LINE_RULE_GLSL).toMatch(/floor\(\s*x\s*\+\s*0\.5\s*\)/);
    expect(LINE_RULE_GLSL).not.toMatch(/(^|[^A-Za-z_])round\(/);
    for (const name of ['roundHalfUp', 'deviceWidth', 'lineSpan', 'discDiameter']) {
      expect(LINE_RULE_GLSL).toContain(`${name}(`);
    }
    // 장치 좌표 × 1024가 mediump 범위를 넘을 수 있어 highp(table-box.ts 규칙)
    expect(LINE_RULE_GLSL).toContain('highp');
  });

  it('끝 기호 획 굵기는 장치 px 정수(rx)', () => {
    for (const r of RATIOS) {
      for (const z of [0.5, 0.75, 1, 1.3, 2]) {
        const stroke = deviceWidth(edgeWidthAt(z), r);
        expect(Number.isInteger(stroke)).toBe(true);
        expect(stroke).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('AC-VIEW-016 관계선 굵기', () => {
  it('design.md §5.3 표(배율 1)', () => {
    const table: [number, number, number, number][] = [
      [1, 1, 2, 2],
      [1.25, 1, 2, 2],
      [1.5, 2, 4, 3],
      [2, 2, 4, 3],
    ];
    for (const [r, base, selected, lineage] of table) {
      expect(edgeWidths(edgeWidthAt(1), r), `r=${r}`).toEqual({ base, selected, lineage });
    }
  });

  it('r {1, 1.25, 1.5, 2} × 배율 {0.25, 0.5, 1, 2, 4}의 모든 칸', () => {
    for (const r of [1, 1.25, 1.5, 2]) {
      for (const z of [0.25, 0.5, 1, 2, 4]) {
        const base = Math.max(1, Math.floor(edgeWidthAt(z) * r + 0.5));
        const got = edgeWidths(edgeWidthAt(z), r);
        expect(got, `r=${r} z=${z}`).toEqual({
          base,
          selected: 2 * base,
          lineage: base + Math.max(1, Math.floor(base / 2 + 0.5)),
        });
        expect(Number.isInteger(got.base)).toBe(true);
      }
    }
  });
});

describe('AC-VIEW-018 원 지름', () => {
  const D = NOTATION.junctionDiameter;

  it('1280×800, 배율 1에서 DPR 1·1.5·2 → 5·8·10 장치 px', () => {
    expect(discDiameter(D, 1, 1, edgeWidthAt(1))).toBe(5);
    expect(discDiameter(D, 1, 1.5, edgeWidthAt(1))).toBe(8);
    expect(discDiameter(D, 1, 2, edgeWidthAt(1))).toBe(10);
  });

  it('모든 입력에서 지름은 정수이고 홀짝이 세로선 보통 굵기(rx)와 같다', () => {
    for (const rx of RATIOS) {
      for (const z of [0.25, 0.5, 0.75, 1, 1.3, 2, 4]) {
        const d = discDiameter(D, z, rx, edgeWidthAt(z));
        const base = deviceWidth(edgeWidthAt(z), rx);
        const tag = `z=${z} rx=${rx}`;
        expect(Number.isInteger(d), tag).toBe(true);
        expect(d, tag).toBeGreaterThanOrEqual(1);
        expect(d % 2, tag).toBe(base % 2);
        // 같은 홀짝 가운데 5 × 배율 × rx에 가장 가까운 정수(1 이내)
        expect(Math.abs(d - D * z * rx), tag).toBeLessThanOrEqual(1);
      }
    }
  });

  it('같은 거리에 둘이면 큰 쪽', () => {
    // 6에 가장 가까운 홀수: 5·7 → 7
    expect(discDiameter(6, 1, 1, 1)).toBe(7);
    // 7에 가장 가까운 짝수(base 2): 6·8 → 8
    expect(discDiameter(7, 1, 1, 2)).toBe(8);
  });

  it('R3-2: 세로·가로 비율의 홀짝이 다르면 세로선(rx) 기준', () => {
    const rx = 1.4; // 세로선 보통 굵기 1(홀수)
    const ry = 1.6; // 가로선 보통 굵기 2(짝수)
    expect(deviceWidth(edgeWidthAt(1), rx)).toBe(1);
    expect(deviceWidth(edgeWidthAt(1), ry)).toBe(2);
    const d = discDiameter(D, 1, rx, edgeWidthAt(1));
    expect(d % 2).toBe(1);
    expect(d).toBe(7);
  });
});
