import { describe, expect, it } from 'vitest';
import { createDirtyRanges } from '../../src/render/render-data/dirty.js';
import { createF32Field, createU32Field } from '../../src/render/render-data/field.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import {
  createFieldBuffer,
  flushFieldBuffers,
  UPLOAD_SPAN_LIMIT,
} from '../../src/render/upload.js';
import { createFakeGL, GL } from '../support/fake-gl.js';

// T-011 더러운 구간 목록과 프레임 시작 일괄 업로드 (design.md §2·§3.2, REQ-ENG-002).

describe('더러운 구간 목록', () => {
  it('겹치거나 붙은 구간을 합치고 시작 순으로 돌려준다', () => {
    const d = createDirtyRanges();
    d.add(10, 12);
    d.add(0, 2);
    d.add(2, 4);
    d.add(11, 15);
    d.add(20, 21);
    expect(d.ranges()).toEqual([
      [0, 4],
      [10, 15],
      [20, 21],
    ]);
    expect(d.empty).toBe(false);
  });

  it('차례로 덧붙인 구간은 붙은 것끼리 합쳐지고, 순서가 섞여도 같은 결과다', () => {
    const inOrder = createDirtyRanges();
    const mixed = createDirtyRanges();
    const adds: [number, number][] = [
      [0, 2],
      [2, 3],
      [5, 6],
      [7, 9],
      [8, 12],
      [20, 21],
    ];
    for (const [s, e] of adds) inOrder.add(s, e);
    for (const [s, e] of [...adds].reverse()) mixed.add(s, e);
    const expected = [
      [0, 3],
      [5, 6],
      [7, 12],
      [20, 21],
    ];
    expect(inOrder.ranges()).toEqual(expected);
    expect(mixed.ranges()).toEqual(expected);
    expect(inOrder.count).toBe(4);
  });

  it('spans: 구간 수가 상한 이하면 구간 그대로 시작 순으로 넘긴다', () => {
    const d = createDirtyRanges();
    d.add(8, 9);
    d.add(0, 2);
    d.add(4, 5);
    const seen: [number, number][] = [];
    d.spans(3, (s, e) => seen.push([s, e]));
    expect(seen).toEqual([
      [0, 2],
      [4, 5],
      [8, 9],
    ]);
  });

  it('spans: 구간 수가 상한을 넘으면 가장 넓은 틈 (상한 − 1)개만 남기고 나머지 틈을 메워 상한 개로 묶는다', () => {
    const d = createDirtyRanges();
    // 틈: [2,3) 1칸, [4,10) 6칸, [11,12) 1칸, [13,30) 17칸, [31,33) 2칸
    for (const [s, e] of [
      [0, 2],
      [3, 4],
      [10, 11],
      [12, 13],
      [30, 31],
      [33, 34],
    ] as const)
      d.add(s, e);
    const seen: [number, number][] = [];
    d.spans(3, (s, e) => seen.push([s, e]));
    // 가장 넓은 틈 2개(17칸, 6칸)만 남는다
    expect(seen).toEqual([
      [0, 4],
      [10, 13],
      [30, 34],
    ]);
  });

  it('spans: 같은 넓이의 틈이면 앞쪽 틈을 남긴다(결정적)', () => {
    const d = createDirtyRanges();
    for (let k = 0; k < 5; k++) d.add(k * 3, k * 3 + 1);
    const seen: [number, number][] = [];
    d.spans(2, (s, e) => seen.push([s, e]));
    expect(seen).toEqual([
      [0, 1],
      [3, 13],
    ]);
  });

  it('빈 구간은 무시하고, clear로 비운다', () => {
    const d = createDirtyRanges();
    d.add(3, 3);
    expect(d.empty).toBe(true);
    d.add(1, 2);
    d.clear();
    expect(d.ranges()).toEqual([]);
  });
});

describe('필드 버퍼 업로드', () => {
  it('처음과 용량이 커진 뒤에는 bufferData로 전체를 올린다', () => {
    const gl = createFakeGL();
    const field = createF32Field(1, 4);
    const buffer = createFieldBuffer(gl, field);
    buffer.flush();
    expect(gl.calls('bufferData')).toHaveLength(1);
    expect(gl.calls('bufferData')[0]?.args[0]).toBe(GL.ARRAY_BUFFER);
    expect(field.reallocated).toBe(false);
    buffer.flush();
    expect(gl.calls('bufferData')).toHaveLength(1);
    field.ensure(9);
    buffer.flush();
    expect(gl.calls('bufferData')).toHaveLength(2);
    expect(gl.calls('bufferSubData')).toHaveLength(0);
  });

  it('더러운 구간마다 bufferSubData 하나: 대상 위치·원본 위치·길이는 인스턴스 × 성분 수 기준', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const field = createU32Field(2, 10);
    const buffer = createFieldBuffer(gl, field);
    buffer.flush();
    field.markDirty(3, 5);
    field.markDirty(8, 9);
    recorder.beginFrame();
    buffer.flush();
    const frame = recorder.endFrame();
    const subs = (gl as ReturnType<typeof createFakeGL>).calls('bufferSubData');
    expect(subs.map((c) => [c.args[1], c.args[3], c.args[4]])).toEqual([
      [3 * 8, 3 * 2, 2 * 2],
      [8 * 8, 8 * 2, 1 * 2],
    ]);
    // 업로드 바이트 = 바뀐 인스턴스 3개 × 8바이트
    expect(frame.uploadBytes).toBe(24);
    expect(field.dirty.empty).toBe(true);
  });

  it(`더러운 구간이 UPLOAD_SPAN_LIMIT(${UPLOAD_SPAN_LIMIT})개를 넘으면 bufferSubData를 그 수 이하로 묶는다`, () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const field = createF32Field(1, 4_000);
    const buffer = createFieldBuffer(gl, field);
    buffer.flush();
    // 짝수 칸만 바뀜: 길이 1 구간 2,000개(시야가 몇 칸 밀릴 때 생기는 조각난 모양)
    for (let k = 0; k < 4_000; k += 2) field.markDirty(k, k + 1);
    recorder.beginFrame();
    buffer.flush();
    const frame = recorder.endFrame();
    const subs = frame.calls.filter((c) => c.name === 'bufferSubData');
    expect(subs).toHaveLength(UPLOAD_SPAN_LIMIT);
    // 묶은 구간이 바뀐 칸을 모두 덮는다: 첫 칸 0 ~ 마지막 칸 3,998(3,999칸)에서 남긴 틈 (상한 − 1)개(각 1칸)만 빠진다
    expect(frame.uploadBytes).toBe((3_999 - (UPLOAD_SPAN_LIMIT - 1)) * 4);
  });

  it(`더러운 구간이 UPLOAD_SPAN_LIMIT개 이하면 구간마다 하나씩 올리고 바이트를 늘리지 않는다(AC-ENG-007)`, () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const field = createF32Field(1, 4_000);
    const buffer = createFieldBuffer(gl, field);
    buffer.flush();
    for (let k = 0; k < UPLOAD_SPAN_LIMIT; k++) field.markDirty(k * 200, k * 200 + 1);
    recorder.beginFrame();
    buffer.flush();
    const frame = recorder.endFrame();
    expect(frame.calls.filter((c) => c.name === 'bufferSubData')).toHaveLength(UPLOAD_SPAN_LIMIT);
    expect(frame.uploadBytes).toBe(UPLOAD_SPAN_LIMIT * 4);
  });

  it('flushFieldBuffers는 버퍼 여럿을 차례로 올린다', () => {
    const gl = createFakeGL();
    const a = createFieldBuffer(gl, createF32Field(1, 2));
    const b = createFieldBuffer(gl, createF32Field(1, 2));
    flushFieldBuffers([a, b]);
    expect(gl.calls('bufferData')).toHaveLength(2);
  });
});
