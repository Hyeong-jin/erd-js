import { describe, expect, it } from 'vitest';
import {
  COLUMN_TEXT_PX,
  LOD_BANDS,
  columnTextPx,
  headerTextSize,
  lodBand,
  lodBandForColumnPx,
  lodPlan,
  zoomForColumnPx,
} from '../../src/render/lod.js';

// LOD 구간 (design.md §3.3). 기준은 화면상 컬럼 글자 크기(CSS px)다.

describe('LOD 구간', () => {
  it('결정값(2026-12-31): 멀리 < 4.8px(40%), 중간 4.8px 이상 6px 미만, 가까이 6px(50%) 이상', () => {
    expect(LOD_BANDS).toEqual({ middleFromPx: 4.8, nearFromPx: 6 });
  });

  it('컬럼 글자 크기는 100% 확대에서 12px이고 배율에 비례한다', () => {
    expect(COLUMN_TEXT_PX).toBe(12);
    expect(columnTextPx(1)).toBe(12);
    expect(columnTextPx(0.5)).toBe(6);
  });

  it.each([
    [4 / 12, 'far'],
    [0.399, 'far'],
    [0.4, 'middle'],
    [0.45, 'middle'],
    [0.499, 'middle'],
    [0.5, 'near'],
    [0.75, 'near'],
    [1, 'near'],
    [0.02, 'far'],
  ] as const)('배율 %f → %s', (zoom, band) => {
    expect(lodBand(zoom)).toBe(band);
  });
});

// T-021 LOD 단계 판정 정식화 (REQ-ENG-005, design.md §3.3). 단계별로 그리는 것을 한 표(lodPlan)로 정하고,
// 렌더러는 프레임마다 단계를 한 번만 정해 모든 파이프라인이 같은 표를 따른다(단계가 섞인 프레임 없음).
describe('LOD 단계 판정과 단계별 표현', () => {
  it.each([
    [4, 'far'],
    [5.5, 'middle'],
    [12, 'near'],
    [4.8, 'middle'],
    [6, 'near'],
  ] as const)('화면 컬럼 글자 %fpx → %s (AC-ENG-005의 세 확대 비율 포함)', (px, band) => {
    expect(lodBandForColumnPx(px)).toBe(band);
    expect(lodBand(zoomForColumnPx(px))).toBe(band);
  });

  it('컬럼 글자 크기에서 배율로: px ÷ 12', () => {
    expect(zoomForColumnPx(12)).toBe(1);
    expect(zoomForColumnPx(6)).toBe(0.5);
  });

  it('헤더 이름 글자 크기(월드): 가까이 13, 중간은 화면에서 9px 이상, 멀리는 그리지 않음(0)', () => {
    expect(headerTextSize(1)).toBe(13);
    expect(headerTextSize(4 / 12)).toBe(0);
    for (let px = 4.8; px < 5.95; px += 0.1) {
      const zoom = zoomForColumnPx(px);
      expect(headerTextSize(zoom) * zoom).toBeGreaterThanOrEqual(9);
    }
  });

  it('단계별 표현 표: 멀리는 테이블 이름만(행·기호 없음), 중간은 헤더 이름·행 막대, 가까이는 전부와 도킹 노치·줄기 갈림점(T-071)', () => {
    expect(lodPlan('far')).toEqual({
      band: 'far',
      rows: 'none',
      text: 'headers',
      edges: 'centers',
      endMarkers: false,
      notches: false,
      keyIcons: false,
      junctions: false,
    });
    expect(lodPlan('middle')).toEqual({
      band: 'middle',
      rows: 'bars',
      text: 'headers',
      edges: 'docked',
      endMarkers: true,
      notches: false,
      keyIcons: false,
      junctions: false,
    });
    expect(lodPlan('near')).toEqual({
      band: 'near',
      rows: 'full',
      text: 'all',
      edges: 'docked',
      endMarkers: true,
      notches: true,
      keyIcons: true,
      junctions: true,
    });
  });
});
