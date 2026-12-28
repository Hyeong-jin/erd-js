import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createFakeGL, GL } from '../support/fake-gl.js';

// T-001 GL 계측 래퍼 (design.md §9.1, REQ-ENG-001·002·023).
// 프레임별로 그리기 호출 수, 인스턴스 수, 업로드 바이트, 호출 순서를 남긴다.

function setup() {
  const gl = createFakeGL();
  const recorder = createGLRecorder();
  const wrapped = instrumentGL(gl, recorder);
  return { gl, recorder, wrapped };
}

describe('GL 계측 래퍼', () => {
  it('프레임 하나의 그리기 호출 수와 인스턴스 수를 센다', () => {
    const { recorder, wrapped } = setup();
    recorder.beginFrame();
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 1000);
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 250);
    wrapped.drawArrays(GL.TRIANGLES, 0, 3);
    const frame = recorder.endFrame();
    expect(frame.drawCalls).toBe(3);
    expect(frame.instances).toBe(1251);
  });

  it('원래 메서드를 그대로 부른다(가짜 GL 기록에 같은 인자로 남는다)', () => {
    const { gl, recorder, wrapped } = setup();
    recorder.beginFrame();
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 7);
    recorder.endFrame();
    expect(gl.calls('drawArraysInstanced')[0]?.args).toEqual([GL.TRIANGLE_STRIP, 0, 4, 7]);
  });

  it('업로드 바이트를 bufferData·bufferSubData·texImage2D·texSubImage2D에서 합한다', () => {
    const { recorder, wrapped } = setup();
    recorder.beginFrame();
    wrapped.bufferData(GL.ARRAY_BUFFER, new Float32Array(10), GL.STATIC_DRAW); // 40
    wrapped.bufferData(GL.ARRAY_BUFFER, 64, GL.DYNAMIC_DRAW); // 64 (크기만 잡기)
    wrapped.bufferSubData(GL.ARRAY_BUFFER, 0, new Uint32Array(4)); // 16
    wrapped.bufferSubData(GL.ARRAY_BUFFER, 0, new Float32Array(10), 2, 3); // 3 × 4 = 12
    // R8 4×2 = 8
    wrapped.texImage2D(
      GL.TEXTURE_2D,
      0,
      GL.R8,
      4,
      2,
      0,
      GL.RED,
      GL.UNSIGNED_BYTE,
      new Uint8Array(8),
    );
    // RGBA 2×2 = 16
    wrapped.texSubImage2D(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      2,
      2,
      GL.RGBA,
      GL.UNSIGNED_BYTE,
      new Uint8Array(16),
    );
    const frame = recorder.endFrame();
    expect(frame.uploadBytes).toBe(40 + 64 + 16 + 12 + 8 + 16);
  });

  it('TexImageSource 형태의 텍스처 업로드는 원본 크기 × 4바이트로 센다', () => {
    const { recorder, wrapped } = setup();
    recorder.beginFrame();
    const source = { width: 3, height: 5 } as unknown as TexImageSource;
    wrapped.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA, GL.RGBA, GL.UNSIGNED_BYTE, source);
    expect(recorder.endFrame().uploadBytes).toBe(60);
  });

  it('호출 순서를 기록한다 — 첫 그리기 뒤 업로드가 있으면 찾아낼 수 있다', () => {
    const { recorder, wrapped } = setup();
    recorder.beginFrame();
    wrapped.bufferSubData(GL.ARRAY_BUFFER, 0, new Float32Array(1));
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 1);
    wrapped.texSubImage2D(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      1,
      1,
      GL.RED,
      GL.UNSIGNED_BYTE,
      new Uint8Array(1),
    );
    const frame = recorder.endFrame();
    expect(frame.calls.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'upload:bufferSubData',
      'draw:drawArraysInstanced',
      'upload:texSubImage2D',
    ]);
    expect(frame.uploadsAfterFirstDraw).toBe(1);
  });

  it('파이프라인 이름을 붙이면 파이프라인별 그리기 호출 수와 인스턴스 수를 나눠 센다', () => {
    const { recorder, wrapped } = setup();
    recorder.beginFrame();
    recorder.setPipeline('table-box');
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 10);
    recorder.setPipeline('glyph');
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 3);
    wrapped.drawArraysInstanced(GL.TRIANGLE_STRIP, 0, 4, 4);
    recorder.setPipeline(null);
    const frame = recorder.endFrame();
    expect(frame.drawCallsByPipeline).toEqual({ 'table-box': 1, glyph: 2 });
    expect(frame.instancesByPipeline).toEqual({ 'table-box': 10, glyph: 7 });
    expect(frame.calls[1]?.pipeline).toBe('glyph');
  });

  it('프레임 밖의 호출(초기화)은 프레임 기록에 넣지 않고 따로 센다', () => {
    const { recorder, wrapped } = setup();
    wrapped.bufferData(GL.ARRAY_BUFFER, new Uint8Array(5), GL.STATIC_DRAW);
    recorder.beginFrame();
    const frame = recorder.endFrame();
    expect(frame.uploadBytes).toBe(0);
    expect(recorder.outsideFrame.uploadBytes).toBe(5);
    expect(recorder.outsideFrame.drawCalls).toBe(0);
  });

  it('글리프 생성(글자와 글꼴 이름)과 아틀라스 가득 참을 프레임별로 기록한다', () => {
    const { recorder } = setup();
    recorder.beginFrame();
    recorder.recordGlyph('가', 'Pretendard');
    recorder.recordGlyph('A', 'system-ui');
    recorder.recordAtlasFull();
    const frame = recorder.endFrame();
    expect(frame.glyphsGenerated).toEqual([
      { char: '가', font: 'Pretendard' },
      { char: 'A', font: 'system-ui' },
    ]);
    expect(frame.atlasFull).toBe(1);
  });

  it('프레임 번호를 매기고 최근 프레임 기록을 상한 개수까지만 보관한다', () => {
    const gl = createFakeGL();
    const recorder = createGLRecorder({ maxFrames: 2 });
    instrumentGL(gl, recorder);
    for (let i = 0; i < 3; i++) {
      recorder.beginFrame();
      recorder.endFrame();
    }
    expect(recorder.frames.map((f) => f.index)).toEqual([2, 3]);
    recorder.reset();
    expect(recorder.frames).toEqual([]);
  });

  it('endFrame을 beginFrame 없이 부르면 오류를 낸다', () => {
    const { recorder } = setup();
    expect(() => recorder.endFrame()).toThrow(/beginFrame/);
  });
});

describe('글리프 계측 (M4, design.md §9.1·AC-ENG-006)', () => {
  it('프레임의 글리프 생성 시간 합, 아틀라스 비우기 수, 프레임 끝 glyphPending을 남긴다', () => {
    const recorder = createGLRecorder();
    recorder.beginFrame();
    recorder.recordGlyphTime(1.5);
    recorder.recordGlyphTime(2);
    recorder.recordAtlasClear();
    recorder.recordGlyphPending(true);
    const frame = recorder.endFrame();
    expect(frame.glyphGenMs).toBe(3.5);
    expect(frame.atlasCleared).toBe(1);
    expect(frame.glyphPending).toBe(true);
  });

  it('알리지 않은 프레임은 생성 시간 0, 비우기 0, glyphPending null이다', () => {
    const recorder = createGLRecorder();
    recorder.beginFrame();
    const frame = recorder.endFrame();
    expect(frame).toMatchObject({ glyphGenMs: 0, atlasCleared: 0, glyphPending: null, time: null });
  });

  it('시계를 넣으면 프레임 시작 시각을 남긴다(글꼴 대기 시간 판정용)', () => {
    let t = 100;
    const recorder = createGLRecorder({ now: () => t });
    recorder.beginFrame();
    t = 150;
    expect(recorder.endFrame().time).toBe(100);
  });

  it('프레임 밖의 글리프 계측은 버린다', () => {
    const recorder = createGLRecorder();
    recorder.recordGlyphTime(3);
    recorder.recordAtlasClear();
    recorder.recordGlyphPending(true);
    recorder.beginFrame();
    expect(recorder.endFrame()).toMatchObject({
      glyphGenMs: 0,
      atlasCleared: 0,
      glyphPending: null,
    });
  });
});
