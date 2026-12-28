import { describe, expect, it } from 'vitest';
import {
  EXECUTION_ORDER,
  classifyBrowser,
  classifyGpu,
  frameStats,
  latencyStats,
  percentile,
  renderRecord,
  thresholdApplies,
  type DeviceRecord,
} from '../src/metrics.js';

// 기준 기기 측정 키트의 계산부 (SPEC-ENGINE-001 T-006, acceptance.md §0.2, plan.md §F.1).

describe('프레임 간격 통계', () => {
  it('백분위는 nearest-rank 방식이다', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBeNaN();
  });

  it('rAF 시각에서 준비 프레임을 뺀 뒤 간격의 p50·p95·최대를 낸다', () => {
    // 준비 2프레임(간격 100) 뒤 16ms 간격 9개, 마지막 하나 50ms
    const times = [0, 100, 200, 216, 232, 248, 264, 280, 296, 312, 328, 344, 394];
    const stats = frameStats(times, 2);
    expect(stats.frames).toBe(10);
    expect(stats.p50).toBe(16);
    expect(stats.p95).toBe(50);
    expect(stats.max).toBe(50);
  });

  it('속성 편집 반영 지연(M2): 표본 수와 p50·p95·최대', () => {
    expect(latencyStats([30, 10, 20, 90, 40])).toEqual({ samples: 5, p50: 30, p95: 90, max: 90 });
    expect(latencyStats([])).toEqual({ samples: 0, p50: NaN, p95: NaN, max: NaN });
  });
});

describe('GPU 판정 (기준 기기 = 통합 GPU Intel UHD 620)', () => {
  it('Intel UHD 620 렌더러는 기준 기기 GPU다', () => {
    const r = classifyGpu(
      'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    );
    expect(r.ok).toBe(true);
  });

  it.each([
    'ANGLE (NVIDIA, NVIDIA GeForce MX150 (0x00001D10) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (NVIDIA, NVIDIA GeForce MX 150 Direct3D11)',
  ])('NVIDIA MX150 렌더러는 거부한다: %s', (renderer) => {
    const r = classifyGpu(renderer);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/MX150|외장/);
  });

  it('소프트웨어 렌더러와 읽을 수 없는 렌더러, 다른 GPU는 거부한다', () => {
    expect(
      classifyGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)').ok,
    ).toBe(false);
    expect(classifyGpu('').ok).toBe(false);
    expect(classifyGpu('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)').ok).toBe(false);
  });
});

describe('브라우저 판정 (최신 Chrome)', () => {
  it('Google Chrome 브랜드면 전체 버전을 돌려준다', () => {
    const r = classifyBrowser([
      { brand: 'Chromium', version: '142.0.7444.60' },
      { brand: 'Google Chrome', version: '142.0.7444.60' },
    ]);
    expect(r).toEqual({ ok: true, version: '142.0.7444.60' });
  });

  it('Edge나 브랜드 정보가 없는 브라우저는 거부한다', () => {
    expect(classifyBrowser([{ brand: 'Microsoft Edge', version: '142.0.0.0' }]).ok).toBe(false);
    expect(classifyBrowser(undefined).ok).toBe(false);
  });
});

describe('합격선 적용 시작 마일스톤 (plan.md §F.1, 실행 순서 기준)', () => {
  it('실행 순서는 M1 → M3 → M5 → M4 → M2 → M6 → M7 → M8 → M9(재판정, T-097)', () => {
    expect(EXECUTION_ORDER).toEqual(['M1', 'M3', 'M5', 'M4', 'M2', 'M6', 'M7', 'M8', 'M9']);
  });

  it.each([
    ['panFit', 'M1', false],
    ['panFit', 'M5', false],
    ['panFit', 'M4', true],
    ['panFit', 'M2', true],
    ['firstFrame', 'M4', true],
    ['drag', 'M4', false],
    ['drag', 'M2', true],
    ['edit', 'M6', true],
    ['layoutPan', 'M2', false],
    ['layoutPan', 'M8', true],
  ] as const)('%s @ %s → %s', (metric, milestone, applies) => {
    expect(thresholdApplies(metric, milestone)).toBe(applies);
  });
});

describe('측정 기록 파일', () => {
  const record: DeviceRecord = {
    milestone: 'M1',
    date: '2026-11-08',
    toolCommit: 'abc1234',
    gpu: {
      renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      vendor: 'Google Inc. (Intel)',
    },
    chromeVersion: '142.0.7444.60',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0',
    platform: 'Windows',
    hardwareConcurrency: 8,
    devicePixelRatio: 1.25,
    window: { cssWidth: 1536, cssHeight: 730, bufferWidth: 1920, bufferHeight: 913 },
    data: { profile: 'mixed', seed: 20261105, tables: 10000, relationships: 12000 },
    scenarios: {
      panFit: { frames: 600, p50: 16.7, p95: 33.4, max: 50.1 },
      panColumn: { frames: 600, p50: 16.6, p95: 18.2, max: 20 },
      zoom: { frames: 600, p50: 16.7, p95: 25, max: 40 },
    },
    firstFrameMs: 812.4,
    dryRun: false,
  };

  it('기기 정보(WEBGL_debug_renderer_info), Chrome 버전, 지표값을 담는다 (acceptance.md §0.2)', () => {
    const md = renderRecord(record);
    expect(md).toContain('# 기준 기기 측정 기록 — M1');
    expect(md).toContain('Intel(R) UHD Graphics 620');
    expect(md).toContain('142.0.7444.60');
    expect(md).toMatch(/\| 전체 보기 패닝 \| 600 \| 16\.7 \| 33\.4 \| 50\.1 \| 판정 없음/);
    expect(md).toContain('812.4');
  });

  it('M1은 합격 판정 없이 기록만 하고, 실행할 수 없는 시나리오는 "해당 없음"과 이유를 적는다', () => {
    const md = renderRecord(record);
    expect(md).not.toMatch(/\| (합격|불합격) \|/);
    expect(md).toMatch(/\| 테이블 드래그 \| 해당 없음 — .*M2/);
    expect(md).toMatch(/\| 자동 배치 중 패닝 \| 해당 없음 — .*M7/);
    expect(md).toMatch(/\| 속성 편집 반영 \| 해당 없음 — .*M2/);
  });

  it('시작 마일스톤에 이른 지표는 합격선으로 판정한다', () => {
    const md = renderRecord({ ...record, milestone: 'M4' });
    expect(md).toMatch(
      /\| 전체 보기 패닝 \| 600 \| 16\.7 \| 33\.4 \| 50\.1 \| 불합격 \(p95 ≤ 33 ms\) \|/,
    );
    expect(md).toMatch(/\| 컬럼 수준 확대 패닝 \| 600 \| .* \| 합격 \(p95 ≤ 33 ms\) \|/);
    expect(md).toMatch(/불러오기 → 첫 프레임 \| 812\.4 ms \| 합격 \(≤ 2000 ms\)/);
  });

  it('M4부터는 글리프 글꼴 상태(웹 글꼴을 불러왔는지)를 기록에 남긴다 — 글리프 생성 비용이 프레임 시간에 들어간다', () => {
    const md = renderRecord({
      ...record,
      milestone: 'M4',
      font: { family: 'Pretendard', source: '저장소 시험용 글꼴', loaded: true },
    });
    expect(md).toContain('# 기준 기기 측정 기록 — M4');
    expect(md).not.toContain('예비 측정');
    expect(md).toContain('- 글리프 글꼴: Pretendard (저장소 시험용 글꼴) — 웹 글꼴 불러옴');
    const missing = renderRecord({
      ...record,
      milestone: 'M4',
      font: { family: 'Pretendard', source: '저장소 시험용 글꼴', loaded: false },
    });
    expect(missing).toContain('— 웹 글꼴 못 불러옴(대체 글꼴로 생성)');
    expect(renderRecord(record)).not.toContain('- 글리프 글꼴:');
  });

  it('시험 실행(dry run) 기록은 기준 기기 기록이 아니라고 맨 위에 적는다', () => {
    expect(renderRecord({ ...record, dryRun: true })).toMatch(
      /^> 시험 실행.*기준 기기 기록이 아니다/m,
    );
  });

  it('GPU 판정 줄은 렌더러 문자열을 실제로 판정한 결과다(통과로 미리 적지 않는다)', () => {
    expect(renderRecord(record)).toContain('- GPU 판정: 통과 — 통합 GPU(Intel UHD Graphics 620)');
    const soft = renderRecord({
      ...record,
      dryRun: true,
      gpu: { renderer: 'ANGLE (Google, SwiftShader Device)', vendor: 'Google' },
    });
    expect(soft).toContain('- GPU 판정: 거부 — 소프트웨어 렌더러');
    expect(soft).not.toContain('통과 — 통합 GPU');
  });

  it('M2부터: 테이블 드래그(전체 보기·컬럼 수준 확대)와 속성 편집 반영(최대값 판정)을 기록·판정한다', () => {
    const md = renderRecord({
      ...record,
      milestone: 'M2',
      scenarios: {
        ...record.scenarios,
        dragFit: { frames: 600, p50: 16.7, p95: 30, max: 40 },
        dragColumn: { frames: 600, p50: 16.7, p95: 34, max: 50 },
      },
      edit: { samples: 30, p50: 20, p95: 48.2, max: 61.5 },
    });
    expect(md).toMatch(
      /\| 테이블 드래그 — 전체 보기 \| 600 \| 16\.7 \| 30 \| 40 \| 합격 \(p95 ≤ 33 ms\) \|/,
    );
    expect(md).toMatch(
      /\| 테이블 드래그 — 컬럼 수준 확대 \| 600 \| 16\.7 \| 34 \| 50 \| 불합격 \(p95 ≤ 33 ms\) \|/,
    );
    expect(md).toMatch(
      /\| 속성 편집 반영 \(명령 → 다음 프레임, 30회 중 최대\) \| 61\.5 ms \(p50 20, p95 48\.2\) \| 합격 \(≤ 100 ms\) \|/,
    );
    expect(md).not.toMatch(/테이블 드래그 \| 해당 없음/);
    expect(md).not.toMatch(/속성 편집 반영 \| 해당 없음/);
  });

  it('M2 이전 기록에 드래그·편집 값이 있으면 판정 없이 기록만 한다', () => {
    const md = renderRecord({
      ...record,
      milestone: 'M4',
      scenarios: { ...record.scenarios, dragFit: { frames: 10, p50: 16, p95: 17, max: 18 } },
      edit: { samples: 3, p50: 10, p95: 12, max: 140 },
    });
    expect(md).toMatch(
      /\| 테이블 드래그 — 전체 보기 \| 10 \| .* \| 판정 없음 \(합격선 적용은 M2부터\) \|/,
    );
    expect(md).toMatch(/\| 테이블 드래그 — 컬럼 수준 확대 \| 해당 없음 — 측정하지 못함/);
    expect(md).toMatch(/\| 140 ms .* \| 판정 없음 \(합격선 적용은 M2부터\) \|/);
  });

  it('M2 이후 기록에 드래그·편집 값이 없으면 "측정하지 못함"으로 적는다(생기기 전 이유가 아님)', () => {
    const md = renderRecord({ ...record, milestone: 'M2' });
    expect(md).toMatch(/\| 테이블 드래그 \| 해당 없음 — 측정하지 못함/);
    expect(md).toMatch(/\| 속성 편집 반영 \| 해당 없음 — 측정하지 못함/);
  });

  it('장치 픽셀 비율 1 비교 실행(저사양 상한 1)은 기록만 하고, 없으면 이유를 적는다', () => {
    const withLowEnd = renderRecord({
      ...record,
      scenarios: {
        ...record.scenarios,
        panFitLowEnd: { frames: 600, p50: 16.7, p95: 20, max: 30 },
        panColumnLowEnd: { frames: 600, p50: 16.7, p95: 17, max: 19 },
      },
    });
    expect(withLowEnd).toMatch(
      /\| 전체 보기 패닝 — 저사양 DPR 상한 1 \| 600 \| 16\.7 \| 20 \| 30 \| 기록만/,
    );
    expect(renderRecord({ ...record, devicePixelRatio: 1 })).toMatch(
      /\| 전체 보기 패닝 — 저사양 DPR 상한 1 \| 해당 없음 — 장치 픽셀 비율이 1/,
    );
  });
});
