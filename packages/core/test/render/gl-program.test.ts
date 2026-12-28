import { describe, expect, it } from 'vitest';
import { parseHexColor } from '../../src/render/colors.js';
import { compileProgram, createFieldVao, drawInstances } from '../../src/render/gl-program.js';
import { createF32Field, createU32Field } from '../../src/render/render-data/field.js';
import { createFieldBuffer } from '../../src/render/upload.js';
import { createFakeGL, GL } from '../support/fake-gl.js';

describe('셰이더 프로그램', () => {
  it('컴파일 실패는 정보 로그를 담은 오류로 알린다', () => {
    const gl = createFakeGL({ failCompile: true });
    expect(() => compileProgram(gl, 'vs', 'fs')).toThrow(
      /shader compile failed: fake compile error/,
    );
  });

  it('링크 실패는 정보 로그를 담은 오류로 알린다', () => {
    const gl = createFakeGL({ failLink: true });
    expect(() => compileProgram(gl, 'vs', 'fs')).toThrow(/program link failed: fake link error/);
  });
});

describe('필드 버퍼 VAO', () => {
  it('VAO를 만들 때는 업로드하지 않는다. 인스턴스가 0이면 그리지 않는다', () => {
    const gl = createFakeGL();
    const vao = createFieldVao(gl, [
      { location: 0, buffer: createFieldBuffer(gl, createF32Field(1, 2)) },
    ]);
    expect(gl.calls('bufferData')).toHaveLength(0);
    drawInstances(gl, vao, 0);
    expect(gl.calls('drawArraysInstanced')).toHaveLength(0);
    drawInstances(gl, vao, 2);
    expect(gl.calls('drawArraysInstanced')[0]?.args).toEqual([GL.TRIANGLE_STRIP, 0, 4, 2]);
  });

  it('여러 값을 담은 필드는 size·offset으로 나눠 묶는다(보폭 = 성분 수 × 4바이트)', () => {
    const gl = createFakeGL();
    const buffer = createFieldBuffer(gl, createF32Field(11, 1));
    createFieldVao(gl, [
      { location: 0, buffer, size: 4, offset: 0 },
      { location: 2, buffer, size: 3, offset: 8 },
    ]);
    expect(gl.calls('vertexAttribPointer').map((c) => c.args)).toEqual([
      [0, 4, GL.FLOAT, false, 44, 0],
      [2, 3, GL.FLOAT, false, 44, 32],
    ]);
  });

  it('Uint32 필드는 정수 속성으로 묶는다', () => {
    const gl = createFakeGL();
    createFieldVao(gl, [{ location: 5, buffer: createFieldBuffer(gl, createU32Field(1, 1)) }]);
    expect(gl.calls('vertexAttribIPointer')[0]?.args).toEqual([5, 1, GL.UNSIGNED_INT, 4, 0]);
  });
});

describe('색 토큰', () => {
  it('#RRGGBB만 읽는다', () => {
    expect(parseHexColor('#FF8000')).toEqual([1, 128 / 255, 0]);
    expect(parseHexColor('red')).toBeNull();
    expect(parseHexColor('#fff')).toBeNull();
  });
});
