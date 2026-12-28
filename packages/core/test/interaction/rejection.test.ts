import { describe, expect, it } from 'vitest';
import {
  REJECTION_CLOSE_MS,
  REJECTION_GAP_PX,
  distanceToRect,
  placeRejection,
} from '../../src/interaction/rejection.js';

// T-041 거부 이유 표시 위치 (design.md §6.5, REQ-ENG-014). 기준점·문구 크기·캔버스 크기 → 문구 왼쪽 위(캔버스 기준 CSS px).
// 판정: 포인터·요소 기준은 문구 사각형의 가장 가까운 변이 기준점(사각형)에서 16px 이내, 가운데 기준은 문구 사각형이 중심점을 포함.

const canvas = { width: 800, height: 600 };
const bubble = { width: 220, height: 28 };
const rectAt = (p: { x: number; y: number }) => ({
  x: p.x,
  y: p.y,
  w: bubble.width,
  h: bubble.height,
});

describe('거부 이유 문구 위치', () => {
  it('닫힘 3초, 기준점과의 간격은 16px 안', () => {
    expect(REJECTION_CLOSE_MS).toBe(3000);
    expect(REJECTION_GAP_PX).toBeLessThan(16);
  });

  it('포인터 기준: 포인터 오른쪽 아래에 두고 가장 가까운 변이 16px 이내', () => {
    const at = placeRejection({ kind: 'pointer', x: 100, y: 120 }, bubble, canvas);
    expect(distanceToRect({ x: 100, y: 120 }, rectAt(at))).toBeLessThanOrEqual(16);
    expect(at.x).toBeGreaterThan(100);
  });

  it('포인터가 오른쪽·아래 끝 가까이면 반대쪽으로 둬서 캔버스 안에 남긴다', () => {
    const p = { x: 790, y: 590 };
    const at = placeRejection({ kind: 'pointer', ...p }, bubble, canvas);
    expect(at.x + bubble.width).toBeLessThanOrEqual(canvas.width);
    expect(at.y + bubble.height).toBeLessThanOrEqual(canvas.height);
    expect(distanceToRect(p, rectAt(at))).toBeLessThanOrEqual(16);
  });

  it('요소 기준: 요소 사각형 아래에 두고 가장 가까운 변이 16px 이내', () => {
    const el = { x: 300, y: 200, w: 160, h: 90 };
    const at = placeRejection({ kind: 'element', rect: el }, bubble, canvas);
    const r = rectAt(at);
    expect(r.y).toBeGreaterThanOrEqual(el.y + el.h);
    expect(r.y - (el.y + el.h)).toBeLessThanOrEqual(16);
  });

  it('요소가 아래 끝에 붙어 있으면 요소 위에 둔다', () => {
    const el = { x: 300, y: 560, w: 160, h: 40 };
    const at = placeRejection({ kind: 'element', rect: el }, bubble, canvas);
    expect(at.y + bubble.height).toBeLessThanOrEqual(el.y);
    expect(el.y - (at.y + bubble.height)).toBeLessThanOrEqual(16);
  });

  it('요소가 화면 밖이면 캔버스 안으로 잘라 둔다', () => {
    const at = placeRejection(
      { kind: 'element', rect: { x: -900, y: -900, w: 10, h: 10 } },
      bubble,
      canvas,
    );
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.y).toBeGreaterThanOrEqual(0);
  });

  it('가운데 기준: 문구 사각형이 캔버스 중심점을 포함한다', () => {
    const at = placeRejection({ kind: 'center' }, bubble, canvas);
    const r = rectAt(at);
    expect(r.x).toBeLessThanOrEqual(400);
    expect(r.x + r.w).toBeGreaterThanOrEqual(400);
    expect(r.y).toBeLessThanOrEqual(300);
    expect(r.y + r.h).toBeGreaterThanOrEqual(300);
  });

  it('점과 사각형 사이 거리(안이면 0)', () => {
    const r = { x: 10, y: 10, w: 10, h: 10 };
    expect(distanceToRect({ x: 15, y: 15 }, r)).toBe(0);
    expect(distanceToRect({ x: 0, y: 15 }, r)).toBe(10);
    expect(distanceToRect({ x: 23, y: 24 }, r)).toBe(5);
  });
});
