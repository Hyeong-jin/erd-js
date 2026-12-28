import { describe, expect, it } from 'vitest';
import {
  EXECUTION_ORDER,
  SESSION_MILESTONES,
  thresholdApplies,
  capTradeoff,
  finalJudgments,
  glyphBudgetVerdict,
  latestRecordFile,
  parseZoomP95,
  renderRecord,
  type CapPoint,
  type DeviceRecord,
  type GlyphVisit,
} from '../src/metrics.js';

// M8 일괄 측정(T-067): 기준 기기 한 번의 측정으로 M2·M3·M5·M6·M7·M8 기록을 만든다.
// 각 기록은 그 마일스톤의 합격선 적용 규칙(plan.md §F.1)으로만 판정하고, M8 기록에 최종 판정·재판정·상한 자료를 모은다.

const stats = (p95: number, max = p95 + 10) => ({ frames: 600, p50: 16.7, p95, max });

const cap = (zoom: number, edgesMin: number, edgesMax: number, drawn: number, hidden: number) =>
  ({
    zoom,
    edgesMin,
    edgesMax,
    drawn: { frames: 240, p50: 16.7, p95: drawn, max: drawn + 5 },
    hidden: { frames: 240, p50: 16.7, p95: hidden, max: hidden + 5 },
  }) satisfies CapPoint;

const POINTS: CapPoint[] = [
  cap(0.011, 11_800, 12_000, 48, 17),
  cap(0.03, 5_200, 5_600, 36, 17),
  cap(0.08, 2_400, 2_900, 30, 17),
  cap(0.2, 800, 950, 20, 17),
  cap(0.4, 150, 220, 17.5, 16.9),
];

const visit = (position: number, maxGenMs: number, missing = 0, nonWebFont = 0): GlyphVisit => ({
  position,
  visible: 1873,
  drawn: 1873 - missing,
  missing,
  generated: 1873,
  genFrames: 120,
  maxGenMs,
  overBudgetFrames: maxGenMs > 4 ? 1 : 0,
  nonWebFontGlyphs: nonWebFont,
});

const base: DeviceRecord = {
  milestone: 'M8',
  date: '2026-11-12',
  toolCommit: 'abc1234',
  gpu: {
    renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    vendor: 'Google Inc. (Intel)',
  },
  chromeVersion: '156.0.8078.80',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/156.0.0.0',
  platform: 'Windows 15.0.0',
  hardwareConcurrency: 8,
  devicePixelRatio: 1,
  window: { cssWidth: 1920, cssHeight: 1065, bufferWidth: 1920, bufferHeight: 1065 },
  data: { profile: 'mixed', seed: 20261105, tables: 10000, relationships: 12000 },
  scenarios: {
    panFit: stats(20),
    panColumn: stats(22),
    zoom: stats(31.5),
    dragFit: stats(25),
    dragColumn: stats(28),
    layoutPan: stats(30),
    viewNamesBoth: stats(24),
    viewDark: stats(23),
    shadowColumn: stats(40),
  },
  edit: { samples: 30, p50: 20, p95: 40, max: 55 },
  firstFrameMs: 1500,
  font: { family: 'Pretendard', source: '저장소 시험용 글꼴', loaded: true },
  layoutPanInfo: { beforeArrival: 600, arrivalMs: 420.5, applyFrameMs: 180.2 },
  fontRefit: {
    firstFrameMs: 1400,
    arrivalMs: 1012.3,
    refitFrameMs: 250.4,
    maxMs: 250.4,
    frames: 180,
  },
  farEdges: { currentCap: 5000, caps: [1000, 2000, 3000, 5000], points: POINTS },
  glyphBudget: { limitMs: 4, visits: [1, 2, 3, 4, 5, 6].map((k) => visit(k, 3.2)) },
  session: {
    milestones: SESSION_MILESTONES,
    previousM4Zoom: { file: 'M4-2026-11-09.md', p95: 36.2 },
  },
  dryRun: false,
};

describe('일괄 측정 마일스톤', () => {
  it('M2·M3·M5·M6·M7·M8 기록을 한 번에 만든다(실행 순서, M1·M4 기록은 이미 있음)', () => {
    expect(SESSION_MILESTONES).toEqual(['M3', 'M5', 'M2', 'M6', 'M7', 'M8']);
  });
});

describe('멀리 단계 관계선 상한의 비용과 보이는 범위', () => {
  it('상한마다 관계선이 보이는 배율 범위와 그때 가장 나쁜 p95를 낸다', () => {
    const rows = capTradeoff(POINTS, [1000, 2000, 3000, 5000], 33);
    expect(rows.map((r) => r.cap)).toEqual([1000, 2000, 3000, 5000]);
    // 상한 1,000: 0.2·0.4만 보인다(edgesMax ≤ 1,000)
    expect(rows[0]).toMatchObject({
      shown: 2,
      partial: 0,
      lowestShownZoom: 0.2,
      worstShownP95: 20,
    });
    // 상한 2,000: 같은 둘. 0.08은 2,400~2,900이라 숨김
    expect(rows[1]).toMatchObject({ shown: 2, lowestShownZoom: 0.2, worstHiddenP95: 17 });
    // 상한 3,000: 0.08까지 보인다
    expect(rows[2]).toMatchObject({
      shown: 3,
      lowestShownZoom: 0.08,
      worstShownP95: 30,
      withinLimit: true,
    });
    // 상한 5,000: 0.03은 5,200~5,600이라 숨김, 결과는 3,000과 같다
    expect(rows[3]).toMatchObject({ shown: 3, lowestShownZoom: 0.08 });
  });

  it('패닝 중 선 수가 상한을 오가면 "일부"로 세고, 그 지점의 그린 비용을 가장 나쁜 값에 넣는다', () => {
    const rows = capTradeoff(POINTS, [5400], 33);
    expect(rows[0]).toMatchObject({ shown: 3, partial: 1, worstShownP95: 36, withinLimit: false });
  });

  it('보이는 지점이 없으면 배율·비용을 비운다', () => {
    const rows = capTradeoff(POINTS, [100], 33);
    expect(rows[0]).toMatchObject({
      shown: 0,
      lowestShownZoom: null,
      worstShownP95: null,
      withinLimit: true,
    });
  });
});

describe('AC-ENG-006 (a) 기준 기기 재판정', () => {
  it('모든 위치에서 프레임당 생성 ≤ 4 ms, 누락 0, 웹 글꼴 아닌 생성 0이면 합격', () => {
    expect(
      glyphBudgetVerdict(
        [1, 2, 3].map((k) => visit(k, 3.9)),
        4,
      ),
    ).toEqual({ ok: true });
  });

  it('하나라도 4 ms를 넘거나 누락·대체 글꼴 생성이 있으면 불합격과 이유', () => {
    const r = glyphBudgetVerdict(
      [visit(1, 3.9), visit(2, 4.3), visit(3, 2, 5), visit(4, 2, 0, 2)],
      4,
    );
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('P2 4.3 ms');
    expect(r.reason).toContain('P3 누락 5');
    expect(r.reason).toContain('P4 웹 글꼴 아닌 생성 2');
  });

  it('방문 기록이 없으면 판정할 수 없다', () => {
    expect(glyphBudgetVerdict([], 4)).toEqual({ ok: false, reason: '방문 기록 없음' });
  });
});

describe('이전 M4 기록의 확대·축소 p95 읽기', () => {
  it('기록 표의 확대·축소 반복 행에서 p95를 읽는다', () => {
    const md = [
      '| 시나리오 | 간격 수 | p50 | p95 | 최대 | 판정 |',
      '| 전체 보기 패닝 | 600 | 16.7 | 27.7 | 51.6 | 합격 (p95 ≤ 33 ms) |',
      '| 확대·축소 반복 | 600 | 16.7 | 36.2 | 79.3 | 불합격 (p95 ≤ 33 ms) |',
    ].join('\n');
    expect(parseZoomP95(md)).toBe(36.2);
    expect(parseZoomP95('| 확대·축소 반복 | 해당 없음 — 측정하지 못함 | | | | |')).toBeNull();
  });
});

describe('일괄 측정 기록 파일', () => {
  it('모든 기록에 일괄 측정이라는 설명이 있다', () => {
    for (const m of SESSION_MILESTONES) {
      expect(renderRecord({ ...base, milestone: m })).toContain('M8 일괄 측정(T-067)');
    }
  });

  it('M3·M5 기록은 같은 값을 판정 없이 남긴다(합격선 적용 시작 전)', () => {
    const md = renderRecord({ ...base, milestone: 'M3' });
    expect(md).not.toMatch(/\| (합격|불합격) \(/);
    expect(md).toMatch(
      /\| 자동 배치 중 패닝 \| 600 \| .* \| 판정 없음 \(합격선 적용은 M7부터\) \|/,
    );
    expect(md).toMatch(/\| 테이블 드래그 — 전체 보기 \| 600 .* 판정 없음 \(합격선 적용은 M2부터\)/);
  });

  it('M7부터 자동 배치 중 패닝을 판정하고, 배치 결과 도착·반영 정보를 함께 적는다', () => {
    const md = renderRecord({ ...base, milestone: 'M7' });
    expect(md).toMatch(
      /\| 자동 배치 중 패닝 \| 600 \| 16\.7 \| 30 \| 40 \| 합격 \(p95 ≤ 33 ms\) \|/,
    );
    expect(md).toContain('배치 결과 도착 420.5 ms');
    expect(md).toContain('붙잡아 둔 결과를 넘긴 프레임 간격 180.2 ms');
    expect(renderRecord({ ...base, milestone: 'M6' })).toMatch(
      /\| 자동 배치 중 패닝 \| 600 .* 판정 없음 \(합격선 적용은 M7부터\)/,
    );
  });

  it('M6·M8 기록에 보기 옵션 비교와 웹 글꼴 늦게 도착(테이블 크기 다시 맞추기)을 기록만으로 남긴다', () => {
    for (const m of ['M6', 'M8'] as const) {
      const md = renderRecord({ ...base, milestone: m });
      expect(md).toContain('## 보기 옵션 (기록만)');
      expect(md).toMatch(
        /\| 컬럼 수준 확대 패닝 — 이름 모드 both \| 600 \| 16\.7 \| 24 \| 34 \| 기록만 \|/,
      );
      expect(md).toMatch(/\| 컬럼 수준 확대 패닝 — 어두운 테마 \| 600 .* \| 기록만 \|/);
      expect(md).toContain('## 웹 글꼴 늦게 도착 — 테이블 크기 다시 맞추기 (기록만)');
      expect(md).toContain('| 글꼴 도착 뒤 다시 맞춘 프레임 간격 | 250.4 ms |');
    }
    const m3 = renderRecord({ ...base, milestone: 'M3' });
    expect(m3).not.toContain('## 보기 옵션');
    expect(m3).not.toContain('## 웹 글꼴 늦게 도착');
  });

  it('M8 기록: 그림자 켬은 기록만 하고 판정하지 않는다(design.md §11)', () => {
    const md = renderRecord(base);
    expect(md).toContain('## 그림자 켬 (기록만, 판정하지 않음)');
    expect(md).toMatch(
      /\| 컬럼 수준 확대 패닝 — 그림자 켬 \| 600 \| 16\.7 \| 40 \| 50 \| 기록만 \|/,
    );
    expect(renderRecord({ ...base, milestone: 'M6' })).not.toContain('그림자 켬');
  });

  it('M8 기록: 상한 후보별 비용·보이는 범위 표와 측정한 배율 지점을 남긴다', () => {
    const md = renderRecord(base);
    expect(md).toContain('## 멀리 단계 관계선 상한 (지금 5,000, design.md §3.3)');
    expect(md).toMatch(/\| 1,000 \| 2 \/ 5 \| 0\.2 \| 20 \| 17 \| 합격선 안 \|/);
    expect(md).toMatch(/\| 3,000 \| 3 \/ 5 \| 0\.08 \| 30 \| 17 \| 합격선 안 \|/);
    expect(md).toMatch(/\| 0\.011 \| 11,800~12,000 \| 48 \| 17 \|/);
    expect(renderRecord({ ...base, milestone: 'M6' })).not.toContain('## 멀리 단계 관계선 상한');
  });

  it('M8 기록: 진단 묶음이 없어도 제목의 지금 상한은 5,000이다(T-084, design.md §3.3 D-15)', () => {
    const { farEdges, ...noSweep } = base;
    expect(farEdges?.currentCap).toBe(5000);
    const md = renderRecord(noSweep);
    expect(md).toContain('## 멀리 단계 관계선 상한 (지금 5,000, design.md §3.3)');
    expect(md).toContain('- 해당 없음 — 측정하지 못함');
  });

  it('M8 기록: AC-ENG-006 (a)를 위치별 값과 함께 재판정한다', () => {
    const md = renderRecord(base);
    expect(md).toContain('## AC-ENG-006 (a) 기준 기기 재판정');
    expect(md).toMatch(/\| P1 \| 1,873 \| 1,873 \| 0 \| 1,873 \| 120 \| 3\.2 \| 0 \| 0 \|/);
    expect(md).toContain('- 판정: 합격 (프레임당 글리프 생성 ≤ 4 ms, 누락 0)');
  });

  it('M8 기록: 최종 판정 표에 §F.1 지표 모두와 M4 확대·축소 재판정, AC-ENG-006 (a)를 모은다', () => {
    const md = renderRecord(base);
    expect(md).toContain('## M8 최종 판정');
    expect(md).toMatch(/\| 확대·축소 반복 p95 \| 31\.5 ms \| 합격 \(p95 ≤ 33 ms\) \|/);
    expect(md).toContain(
      'M4 확대·축소 재판정: 이번 p95 31.5 ms → 합격 (이전 기록 M4-2026-11-09.md 36.2 ms 불합격)',
    );
    expect(md).toContain('- AC-ENG-022 최종: 합격 (§F.1 지표 8개 모두 합격)');
    expect(md).toContain('- AC-ENG-006 (a) 기준 기기: 합격');
  });

  it('M8 기록: 불합격이나 측정하지 못한 지표가 있으면 최종 불합격과 그 수를 적는다', () => {
    const scenarios = { ...base.scenarios, zoom: stats(36) };
    delete scenarios.layoutPan;
    const md = renderRecord({ ...base, scenarios });
    expect(md).toContain('M4 확대·축소 재판정: 이번 p95 36 ms → 불합격');
    expect(md).toContain('- AC-ENG-022 최종: 불합격 (불합격 1개, 측정하지 못함 1개)');
  });

  it('최종 판정 항목: §F.1 지표 8개 + AC-ENG-006 (a)', () => {
    const items = finalJudgments(base);
    expect(items.map((i) => i.key)).toEqual([
      'panFit',
      'panColumn',
      'zoom',
      'firstFrame',
      'dragFit',
      'dragColumn',
      'edit',
      'layoutPan',
      'glyphBudget',
    ]);
    expect(items.every((i) => i.status === 'pass')).toBe(true);
    const withoutBoth: DeviceRecord = { ...base };
    delete (withoutBoth as { glyphBudget?: unknown }).glyphBudget;
    delete (withoutBoth as { edit?: unknown }).edit;
    const failing = finalJudgments(withoutBoth);
    expect(failing.find((i) => i.key === 'edit')?.status).toBe('missing');
    expect(failing.find((i) => i.key === 'glyphBudget')?.status).toBe('missing');
  });
});

describe('이전 기록 파일 고르기', () => {
  it('같은 마일스톤 기록 가운데 날짜·순번이 가장 늦은 파일을 고른다', () => {
    const names = [
      'M4-2026-11-08.md',
      'M4-2026-11-09.md',
      'M4-2026-11-09-2.md',
      'M1-2026-11-10.md',
      'README.md',
    ];
    expect(latestRecordFile(names, 'M4')).toBe('M4-2026-11-09-2.md');
    expect(latestRecordFile(['M4-2026-11-09-2.md', 'M4-2026-11-09-10.md'], 'M4')).toBe(
      'M4-2026-11-09-10.md',
    );
    expect(latestRecordFile(names, 'M7')).toBeNull();
  });
});

describe('측정 중 오류', () => {
  it('실패한 시나리오의 이유를 참고에 남긴다', () => {
    const md = renderRecord({ ...base, errors: ['관계선 상한: glyph visit did not settle'] });
    expect(md).toContain('- 측정 중 오류: 관계선 상한: glyph visit did not settle');
  });
});

describe('캔버스와 드로잉 버퍼 크기 (같은 순간에 읽음)', () => {
  it('일괄 측정 기록은 드로잉 버퍼 규칙과 상한(저사양 상한 없음)을 적는다', () => {
    const md = renderRecord(base);
    expect(md).toContain(
      '- 드로잉 버퍼 규칙: CSS 크기 × 엔진 픽셀 비율 1(장치 픽셀 비율 1, 저사양 상한 없음). 캔버스 CSS와 드로잉 버퍼는 측정 시작 때 같은 순간에 읽었다 — 버퍼가 규칙과 맞음',
    );
  });

  it('드로잉 버퍼가 CSS × 픽셀 비율과 다르면 그렇다고 적는다', () => {
    const md = renderRecord({
      ...base,
      window: { cssWidth: 1920, cssHeight: 945, bufferWidth: 1433, bufferHeight: 820 },
    });
    expect(md).toContain('버퍼가 규칙과 다름(기대 1920×945)');
  });

  it('측정 중 창 크기가 바뀌었으면 바뀐 크기를 경고로 남긴다', () => {
    const md = renderRecord({ ...base, windowChanges: ['1433×820', '1920×945'] });
    expect(md).toContain(
      '- 주의: 측정 중 창 크기가 바뀌었다(1433×820 → 1920×945). 시나리오마다 화면 크기가 달랐을 수 있으니 창을 최대화한 채 다시 재는 것이 좋다.',
    );
    expect(renderRecord(base)).not.toContain('- 주의: 측정 중 창 크기');
  });
});

// M9 재판정(T-097): M9 코드로 AC-ENG-022 시나리오를 같은 조건으로 다시 잰다. 깊이 버퍼 비트 수(읽은 DEPTH_BITS와 쓴 B_eff)는
// 판정 묶음(배포 빌드, 계측 래퍼 없음)이 아니라 진단 묶음(개발 빌드)의 GL 계측 기록에서 읽어 기록 파일에 쓴다(design.md §3.7).
describe('M9 재판정 기록 (T-097)', () => {
  const m9: DeviceRecord = {
    ...base,
    milestone: 'M9',
    session: { milestones: ['M9'], previousM4Zoom: null },
    depthBits: { read: 24, effective: 24 },
  };

  it('마일스톤 M9는 실행 순서 맨 끝(M8 뒤)이라 §F.1 합격선을 모두 적용한다', () => {
    expect(EXECUTION_ORDER.at(-1)).toBe('M9');
    expect(EXECUTION_ORDER.indexOf('M9')).toBe(EXECUTION_ORDER.indexOf('M8') + 1);
    expect(thresholdApplies('layoutPan', 'M9')).toBe(true);
    expect(thresholdApplies('drag', 'M9')).toBe(true);
  });

  it('기록 파일에 깊이 버퍼 비트 수(읽은 DEPTH_BITS와 쓴 B_eff)가 들어간다', () => {
    const md = renderRecord(m9);
    expect(md).toContain(
      '- 깊이 버퍼 비트 수: 읽은 DEPTH_BITS 24, 쓴 B_eff 24 (진단 묶음의 GL 계측 기록)',
    );
    const wide = renderRecord({ ...m9, depthBits: { read: 32, effective: 24 } });
    expect(wide).toContain('읽은 DEPTH_BITS 32, 쓴 B_eff 24');
  });

  it('깊이 비트 수를 읽지 못했으면 M9 기록에 측정하지 못함으로 남긴다', () => {
    const missing: DeviceRecord = { ...m9 };
    delete (missing as { depthBits?: unknown }).depthBits;
    expect(renderRecord(missing)).toContain('- 깊이 버퍼 비트 수: 측정하지 못함');
  });

  it('M9 기록은 M9 재판정이라고 밝히고 최종 판정·재판정·상한 자료를 M8과 같이 모은다', () => {
    const md = renderRecord(m9);
    expect(md).toContain('# 기준 기기 측정 기록 — M9');
    expect(md).toContain('- 측정 방식: M9 재판정(T-097)');
    expect(md).not.toContain('M8 일괄 측정(T-067)');
    expect(md).toContain('## M9 최종 판정');
    expect(md).toContain('- AC-ENG-022 최종: 합격 (§F.1 지표 8개 모두 합격)');
    expect(md).toContain('## AC-ENG-006 (a) 기준 기기 재판정');
    expect(md).toContain('## 그림자 켬 (기록만, 판정하지 않음)');
    expect(md).toContain('## 보기 옵션 (기록만)');
  });
});
