import { describe, expect, it } from 'vitest';
import { DETERMINISTIC_METRICS, toBaselineEntry } from '../src/baseline.js';

// CI 대리 지표 기준선 (SPEC-ENGINE-001 T-007, design.md §9.2, REQ-ENG-023).
// M1은 결정적 지표의 첫 기준선만 만든다. 허용 오차 비교와 CI 연결은 M8(T-065·T-066)이다.

const frame = {
  index: 3,
  drawCalls: 4,
  instances: 1234,
  uploadBytes: 4096,
  uploadsAfterFirstDraw: 0,
  drawCallsByPipeline: { 'table-box': 1, row: 1, edge: 1, glyph: 1 },
  instancesByPipeline: { 'table-box': 10, row: 100, edge: 30, glyph: 1094 },
  glyphsGenerated: 57,
  atlasFull: 0,
};

describe('기준선 항목', () => {
  it('결정적 지표는 그리기 호출·인스턴스·업로드 바이트·글리프 생성 수다 (design.md §9.2)', () => {
    expect(DETERMINISTIC_METRICS).toEqual([
      'drawCalls',
      'instances',
      'uploadBytes',
      'glyphsGenerated',
    ]);
  });

  it('프레임 요약에서 시나리오 이름과 결정적 지표, 파이프라인별 값만 남긴다(프레임 번호 같은 실행 정보는 버린다)', () => {
    expect(toBaselineEntry('tables-1000/column', frame)).toEqual({
      scenario: 'tables-1000/column',
      drawCalls: 4,
      instances: 1234,
      uploadBytes: 4096,
      glyphsGenerated: 57,
      drawCallsByPipeline: { edge: 1, glyph: 1, row: 1, 'table-box': 1 },
      instancesByPipeline: { edge: 30, glyph: 1094, row: 100, 'table-box': 10 },
    });
  });

  it('파이프라인 키는 이름순으로 정렬해 기준선 파일 차이가 순서에 흔들리지 않게 한다', () => {
    const entry = toBaselineEntry('s', { ...frame, drawCallsByPipeline: { row: 1, edge: 1 } });
    expect(Object.keys(entry.drawCallsByPipeline)).toEqual(['edge', 'row']);
  });
});
