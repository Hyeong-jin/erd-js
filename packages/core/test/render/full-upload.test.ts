import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { createFakeGL } from '../support/fake-gl.js';
import { smallSchema } from '../support/render-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// M8a T-066 시험 변경 "업로드를 매 프레임 전체로"(AC-ENG-023). 개발·시험 빌드 전용 렌더러 옵션 fullUpload:
// 켜면 프레임마다 모든 필드 버퍼를 bufferData로 전체 올린다. CI 대리 지표 회귀 감시가 이 변경을 잡는지 확인하는 데만 쓴다.

function setup(fullUpload: boolean | undefined) {
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const data = createRenderData(smallSchema);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, {
    data,
    glyphs,
    recorder,
    ...(fullUpload === undefined ? {} : { fullUpload }),
  });
  const input = {
    viewport: { x: -50, y: -50, zoom: 1 },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  };
  return { renderer, input };
}

const bufferUploads = (calls: readonly { kind: string; name: string }[]) =>
  calls.filter((c) => c.kind === 'upload' && c.name.startsWith('buffer'));

describe('시험 변경: 매 프레임 전체 업로드 (AC-ENG-023)', () => {
  it('기본(꺼짐)에서는 바뀐 것이 없는 둘째 프레임에 버퍼 업로드가 없다', () => {
    const { renderer, input } = setup(undefined);
    renderer.frame(input);
    const second = renderer.frame(input);
    expect(bufferUploads(second?.calls ?? [])).toEqual([]);
  });

  it('켜면 둘째 프레임에도 첫 프레임과 같은 수의 버퍼를 bufferData로 전체 올린다(첫 그리기 호출 전)', () => {
    const { renderer, input } = setup(true);
    const first = renderer.frame(input);
    const second = renderer.frame(input);
    const uploads = bufferUploads(second?.calls ?? []);
    expect(uploads.length).toBeGreaterThan(0);
    expect(uploads.every((c) => c.name === 'bufferData')).toBe(true);
    expect(uploads.length).toBe(
      bufferUploads(first?.calls ?? []).filter((c) => c.name === 'bufferData').length,
    );
    expect(second?.uploadsAfterFirstDraw).toBe(0);
  });

  it('꺼짐을 명시해도 기본과 같다', () => {
    const { renderer, input } = setup(false);
    renderer.frame(input);
    expect(bufferUploads(renderer.frame(input)?.calls ?? [])).toEqual([]);
  });
});
