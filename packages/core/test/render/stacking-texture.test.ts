import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createStacking } from '../../src/render/stacking.js';
import { createRankTexture, rankUploadRects } from '../../src/render/stacking-texture.js';
import { createFakeGL } from '../support/fake-gl.js';

// T-086(RED)·T-088 순위 텍스처 (design.md §2 "순위 텍스처"·구간 묶기, §3.7 "올리기의 업로드", REQ-ENG-002).
// R32F, 테이블 칸마다 4 B. 바뀐 칸만 texSubImage2D로 올리고, 구간(칸 번호가 이어진 바뀐 칸, 텍스처 행 경계에서 끊음)이
// 16개를 넘으면 가장 넓은 틈 15개만 남기고 묶는다. 묶은 구간이 행 경계를 넘으면 걸친 행 전체(너비 W)를 사각형 하나로 올린다.

function setup(width: number, tables: number) {
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const stacking = createStacking();
  for (let k = 0; k < tables; k++) stacking.place(k);
  const texture = createRankTexture(gl, { width, recorder });
  const frame = () => {
    recorder.beginFrame();
    texture.upload(stacking, tables);
    return recorder.endFrame();
  };
  return { recorder, stacking, texture, frame };
}

const texCalls = (f: ReturnType<ReturnType<typeof setup>['frame']>) =>
  f.calls.filter((c) => c.name === 'texSubImage2D');

describe('순위 텍스처 업로드 사각형(순수 계산)', () => {
  it('구간 16개 이하는 묶지 않는다: 칸 수 × 4 B', () => {
    const slots = Array.from({ length: 16 }, (_, k) => k * 2);
    const rects = rankUploadRects(slots, 1024);
    expect(rects).toHaveLength(16);
    expect(rects.reduce((n, r) => n + r.width * r.height, 0)).toBe(16);
  });

  it('한 행 안 떨어진 칸 17개(틈 모두 1칸)는 16회, 18칸(72 B)으로 묶는다', () => {
    const slots = Array.from({ length: 17 }, (_, k) => k * 2);
    const rects = rankUploadRects(slots, 1024);
    expect(rects.length).toBeLessThanOrEqual(16);
    expect(rects.reduce((n, r) => n + r.width * r.height, 0) * 4).toBe(72);
  });

  it('이어진 칸도 행 경계에서 끊는다(묶기 전 구간은 늘 한 행 안)', () => {
    const rects = rankUploadRects([6, 7, 8, 9], 8);
    expect(rects).toEqual([
      { x: 6, y: 0, width: 2, height: 1 },
      { x: 0, y: 1, width: 2, height: 1 },
    ]);
  });

  it('묶은 구간이 행 경계를 넘으면 걸친 행 전체를 사각형 하나로 올린다', () => {
    // W = 4, 칸 0, 2, 4, …, 32(17개, 틈 모두 1칸): 마지막 틈(칸 31)을 메운 구간 [30, 33)이 행 7·8에 걸친다
    const slots = Array.from({ length: 17 }, (_, k) => k * 2);
    const rects = rankUploadRects(slots, 4);
    expect(rects.length).toBeLessThanOrEqual(16);
    const wide = rects.filter((r) => r.height > 1);
    expect(wide).toEqual([{ x: 0, y: 7, width: 4, height: 2 }]);
    const cells = rects.reduce((n, r) => n + r.width * r.height, 0);
    expect(cells).toBe(15 + 8); // 묶지 않은 칸 15개 + 걸친 두 행 8칸
  });
});

describe('순위 텍스처(가짜 GL)', () => {
  it('첫 프레임은 전체, 그 뒤 올리기 하나는 texSubImage2D 1회 4 B다. 계측 기록에 순위 업로드 바이트와 칸별 값이 남는다', () => {
    const { stacking, frame } = setup(256, 100);
    const first = frame();
    expect(first.uploadBytesByPipeline.rank).toBeGreaterThanOrEqual(100 * 4);
    stacking.raise([10]);
    const f = frame();
    expect(texCalls(f)).toHaveLength(1);
    expect(f.uploadBytesByPipeline.rank).toBe(4);
    expect(f.rankUploads).toEqual([[10, 100]]);
  });

  it('바뀐 것이 없으면 업로드 0', () => {
    const { frame } = setup(256, 10);
    frame();
    const f = frame();
    expect(texCalls(f)).toHaveLength(0);
    expect(f.uploadBytesByPipeline.rank ?? 0).toBe(0);
  });

  it('떨어진 칸 17개를 한 번에 올리면 호출 16회 이하, 72 B', () => {
    const { stacking, frame } = setup(1024, 40);
    frame();
    stacking.raise(Array.from({ length: 17 }, (_, k) => k * 2));
    const f = frame();
    expect(texCalls(f).length).toBeLessThanOrEqual(16);
    expect(f.uploadBytesByPipeline.rank).toBe(72);
  });

  it('작은 W에서 묶은 구간이 행 경계를 넘으면 걸친 행 전체 사각형 바이트', () => {
    const { stacking, frame } = setup(4, 40);
    frame();
    stacking.raise(Array.from({ length: 17 }, (_, k) => k * 2));
    const f = frame();
    expect(texCalls(f).length).toBeLessThanOrEqual(16);
    expect(f.uploadBytesByPipeline.rank).toBe((15 + 8) * 4);
  });

  it('칸 수가 텍스처 용량을 넘으면 키워 전체를 다시 올린다', () => {
    const { stacking, texture, recorder } = setup(4, 4);
    recorder.beginFrame();
    texture.upload(stacking, 4);
    recorder.endFrame();
    for (let k = 4; k < 20; k++) stacking.place(k);
    recorder.beginFrame();
    texture.upload(stacking, 20);
    const f = recorder.endFrame();
    expect(texture.height * texture.width).toBeGreaterThanOrEqual(20);
    expect(f.rankUploads.length).toBeGreaterThanOrEqual(20);
  });
});
