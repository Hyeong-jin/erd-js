// CI 대리 지표 기준선 항목 (SPEC-ENGINE-001 T-007, design.md §9.2, REQ-ENG-023).
// 결정적 지표 항목. CPU 프레임 시간 p95·불러오기 시간(+25% 허용)과 비교·실패 처리는 compare.ts(M8 T-066)다.

// @MX:NOTE: [AUTO] 결정적 지표 4종 — 허용 오차 0으로 비교할 대상(design.md §9.2). 글리프 관련 값은 M4에서 시험용 글꼴 파일을
// 저장소에 둘 때까지 설치된 글꼴에 따라 달라질 수 있다(기준선 파일의 environment 참고).
export const DETERMINISTIC_METRICS = [
  'drawCalls',
  'instances',
  'uploadBytes',
  'glyphsGenerated',
] as const;

export interface FrameLike {
  readonly drawCalls: number;
  readonly instances: number;
  readonly uploadBytes: number;
  readonly glyphsGenerated: number;
  readonly drawCallsByPipeline: Readonly<Record<string, number>>;
  readonly instancesByPipeline: Readonly<Record<string, number>>;
}

export interface BaselineEntry {
  readonly scenario: string;
  /** M8 여러 프레임 시나리오: 합산한 프레임 수(지표는 그 프레임들의 합). 한 프레임 시나리오(M1~M6)에는 없다 */
  readonly frames?: number;
  readonly drawCalls: number;
  readonly instances: number;
  readonly uploadBytes: number;
  readonly glyphsGenerated: number;
  readonly drawCallsByPipeline: Readonly<Record<string, number>>;
  readonly instancesByPipeline: Readonly<Record<string, number>>;
}

const sorted = (record: Readonly<Record<string, number>>): Record<string, number> =>
  // 객체 키는 겹치지 않으므로 같은 경우가 없다
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));

/** 프레임 요약에서 기준선 항목을 만든다 */
export function toBaselineEntry(scenario: string, frame: FrameLike): BaselineEntry {
  return {
    scenario,
    drawCalls: frame.drawCalls,
    instances: frame.instances,
    uploadBytes: frame.uploadBytes,
    glyphsGenerated: frame.glyphsGenerated,
    drawCallsByPipeline: sorted(frame.drawCallsByPipeline),
    instancesByPipeline: sorted(frame.instancesByPipeline),
  };
}
