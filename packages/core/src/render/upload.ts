// 프레임 시작 일괄 업로드 (SPEC-ENGINE-001 T-011, design.md §2·§3.2, REQ-ENG-002).
// 렌더링 데이터 필드마다 GPU 버퍼 하나. 업로드 단계에서 필드의 더러운 구간만 bufferSubData로 올리고,
// 처음·용량 증가·압축 뒤에는 bufferData로 전체를 올린다. 그리기 단계는 이 함수들을 부르지 않는다.
import type { Field } from './render-data/field.js';

// @MX:NOTE: [AUTO] 필드 버퍼 하나가 한 프레임에 부르는 bufferSubData 상한 16. 구간이 이보다 많으면 가장 넓은 틈 15개만 남기고 묶는다
// 근거(M4 성능 조사 2): 전체 보기 근처 확대·축소에서 그리기 목록이 몇 자리씩 밀리면 필드 하나에 짧은 구간이 최대 2,880개
// 생겼고, ANGLE/D3D11에서는 호출마다 고정 비용이 커서 업로드가 프레임 시간을 넘겼다. 묶으면 올리는 바이트는 조금 늘지만 호출 수가 상수다.
// 드래그(AC-ENG-007: 테이블 1개 + 관계 5개)는 필드당 최대 6구간이라 이 규칙이 걸리지 않는다(바이트 그대로). 상한을 6 아래로 내리지 않는다.
export const UPLOAD_SPAN_LIMIT = 16;

export interface FieldBuffer {
  readonly field: Field;
  readonly buffer: WebGLBuffer;
  /** 맡은 필드의 바뀐 부분을 올린다(프레임 시작 업로드 단계 전용) */
  flush(): void;
}

export function createFieldBuffer(gl: WebGL2RenderingContext, field: Field): FieldBuffer {
  const buffer = gl.createBuffer() as WebGLBuffer;
  // 새 GPU 버퍼는 비어 있다: 필드가 이미 다른 버퍼로 올라가 깨끗해도 다음 업로드는 전체다(컨텍스트 복원 뒤 다시 만들 때, T-058)
  field.markReallocated();
  const per = field.components;
  const upload = (start: number, end: number): void => {
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      start * per * 4,
      field.array,
      start * per,
      (end - start) * per,
    );
  };
  return {
    field,
    buffer,
    flush() {
      if (!field.reallocated && field.dirty.empty) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (field.reallocated) {
        gl.bufferData(gl.ARRAY_BUFFER, field.array, gl.DYNAMIC_DRAW);
      } else {
        field.dirty.spans(UPLOAD_SPAN_LIMIT, upload);
      }
      field.markClean();
    },
  };
}

// @MX:WARN: [AUTO] 업로드 순서 규칙 — 이 함수는 프레임의 첫 그리기 호출 전에만 부른다
// @MX:REASON: REQ-ENG-002 — 첫 그리기 호출 뒤에 bufferData·bufferSubData가 나오면 AC-ENG-002가 깨진다(계측 uploadsAfterFirstDraw)
export function flushFieldBuffers(buffers: readonly FieldBuffer[]): void {
  for (const b of buffers) b.flush();
}
