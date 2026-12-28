// 기준 기기 측정 키트의 계산부 (SPEC-ENGINE-001 REQ-ENG-022, acceptance.md §0.2·AC-ENG-022, plan.md §F.1).
// 측정 페이지(page.ts)와 서버(serve.ts)가 함께 쓰는 순수 함수만 둔다. 브라우저·Node 어느 쪽에서도 돈다.

/** M9(T-097): 테이블별 층·끝 기호 선을 넣은 코드로 AC-ENG-022를 같은 조건으로 다시 재는 재판정. M8 뒤라 모든 합격선을 적용한다 */
export const EXECUTION_ORDER = ['M1', 'M3', 'M5', 'M4', 'M2', 'M6', 'M7', 'M8', 'M9'] as const;
export type Milestone = (typeof EXECUTION_ORDER)[number];

/** 최종 판정과 재판정·상한 자료를 모으는 마일스톤(M8 일괄 측정, M9 재판정) */
const isFinal = (m: Milestone): boolean => m === 'M8' || m === 'M9';

/**
 * M8 일괄 측정(T-067, Kickoff 결정·사용자 결정 2026-11-09): 기준 기기 한 번의 측정으로 함께 만드는 기록(실행 순서).
 * M1·M4 기록은 이미 있다. M4 확대·축소 열린 판정과 AC-ENG-006 (a)는 M8 기록에서 다시 판정한다
 */
export const SESSION_MILESTONES: readonly Milestone[] = ['M3', 'M5', 'M2', 'M6', 'M7', 'M8'];

export type MetricName =
  'panFit' | 'panColumn' | 'zoom' | 'firstFrame' | 'drag' | 'edit' | 'layoutPan';

// @MX:NOTE: [AUTO] 합격선과 적용 시작 마일스톤 — plan.md §F.1 표를 그대로 옮긴 값이다. 표가 바뀌면 여기와 시험을 함께 고친다.
// 시작 마일스톤은 실행 순서(EXECUTION_ORDER) 기준으로 그 뒤 모든 마일스톤에 적용된다.
const THRESHOLDS: Readonly<
  Record<MetricName, { start: Milestone; limitMs: number; label: string }>
> = {
  panFit: { start: 'M4', limitMs: 33, label: 'p95 ≤ 33 ms' },
  panColumn: { start: 'M4', limitMs: 33, label: 'p95 ≤ 33 ms' },
  zoom: { start: 'M4', limitMs: 33, label: 'p95 ≤ 33 ms' },
  firstFrame: { start: 'M4', limitMs: 2000, label: '≤ 2000 ms' },
  drag: { start: 'M2', limitMs: 33, label: 'p95 ≤ 33 ms' },
  edit: { start: 'M2', limitMs: 100, label: '≤ 100 ms' },
  layoutPan: { start: 'M7', limitMs: 33, label: 'p95 ≤ 33 ms' },
};

/** 이 마일스톤 기록에 지표의 합격선을 적용하는가 (plan.md §F.1) */
export function thresholdApplies(metric: MetricName, milestone: Milestone): boolean {
  return EXECUTION_ORDER.indexOf(milestone) >= EXECUTION_ORDER.indexOf(THRESHOLDS[metric].start);
}

/** nearest-rank 백분위. 빈 배열은 NaN */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

export interface FrameStats {
  /** 간격 수 */
  readonly frames: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

/** requestAnimationFrame 시각 목록에서 앞쪽 준비 프레임(warmup개)을 빼고 간격 통계를 낸다 */
export function frameStats(timestamps: readonly number[], warmup: number): FrameStats {
  const used = timestamps.slice(warmup);
  const intervals: number[] = [];
  for (let i = 1; i < used.length; i++)
    intervals.push((used[i] as number) - (used[i - 1] as number));
  return {
    frames: intervals.length,
    p50: percentile(intervals, 50),
    p95: percentile(intervals, 95),
    max: intervals.length === 0 ? Number.NaN : Math.max(...intervals),
  };
}

/** 지연 표본 통계(속성 편집 반영, M2) */
export interface LatencyStats {
  readonly samples: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

/** 지연 표본(ms) → 표본 수와 p50·p95·최대 */
export function latencyStats(values: readonly number[]): LatencyStats {
  return {
    samples: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: values.length === 0 ? Number.NaN : Math.max(...values),
  };
}

export interface Verdict {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * WEBGL_debug_renderer_info 렌더러 문자열로 기준 기기 GPU인지 판정한다.
 * 기준 기기(ThinkPad T580)는 Intel UHD 620과 NVIDIA MX150을 함께 가진다. 통합 GPU 실행만 기준 기록으로 받는다.
 * CPU 모델로 GPU를 추정하지 않는다 — 판정 근거는 이 문자열뿐이다.
 */
export function classifyGpu(renderer: string): Verdict {
  if (renderer.trim() === '') {
    return { ok: false, reason: 'WEBGL_debug_renderer_info 렌더러 문자열을 읽을 수 없음' };
  }
  if (/nvidia|geforce|mx\s*150/i.test(renderer)) {
    return {
      ok: false,
      reason: '외장 GPU(NVIDIA MX150)로 실행됨 — Chrome을 통합 GPU(절전)로 바꾼 뒤 다시 측정',
    };
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) {
    return { ok: false, reason: '소프트웨어 렌더러로 실행됨 — 하드웨어 가속을 켠 뒤 다시 측정' };
  }
  if (!/intel.*uhd.*620/i.test(renderer)) {
    return { ok: false, reason: '기준 기기 GPU(Intel UHD Graphics 620)가 아님' };
  }
  return { ok: true };
}

export interface BrandVersion {
  readonly brand: string;
  readonly version: string;
}

/** navigator.userAgentData의 fullVersionList로 Chrome인지 판정한다 (AC-ENG-022 "최신 Chrome") */
export function classifyBrowser(
  brands: readonly BrandVersion[] | undefined,
): Verdict & { version?: string } {
  const chrome = brands?.find((b) => b.brand === 'Google Chrome');
  if (!chrome) return { ok: false, reason: 'Google Chrome이 아님 — Chrome에서 다시 측정' };
  return { ok: true, version: chrome.version };
}

export interface DeviceRecord {
  readonly milestone: Milestone;
  /** 기기 현지 날짜 YYYY-MM-DD */
  readonly date: string;
  readonly toolCommit: string;
  readonly gpu: { readonly renderer: string; readonly vendor: string };
  readonly chromeVersion: string;
  readonly userAgent: string;
  readonly platform: string;
  readonly hardwareConcurrency: number;
  readonly devicePixelRatio: number;
  readonly window: {
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly bufferWidth: number;
    readonly bufferHeight: number;
  };
  readonly data: {
    readonly profile: string;
    readonly seed: number;
    readonly tables: number;
    readonly relationships: number;
  };
  /**
   * panFitLowEnd·panColumnLowEnd: 장치 픽셀 비율이 1보다 클 때 저사양 상한 1로 다시 잰 비교 실행(기록만).
   * dragFit·dragColumn(M2): 전체 보기·컬럼 수준 확대에서 포인터로 테이블을 끄는 동안의 rAF 간격
   */
  readonly scenarios: Readonly<Partial<Record<ScenarioKey, FrameStats>>>;
  /** 속성 편집 반영(M2): 공개 API execute(테이블 논리명 변경)부터 그 변경을 그린 다음 프레임까지(ms) */
  readonly edit?: LatencyStats;
  /** createErd 호출부터 첫 프레임까지(ms) */
  readonly firstFrameMs: number | null;
  /** 글리프 글꼴(M4부터): 측정 페이지가 웹 글꼴로 내준 글꼴과 불러왔는지 */
  readonly font?: { readonly family: string; readonly source: string; readonly loaded: boolean };
  /** 자동 배치 중 패닝(M7)의 배치 결과 도착·반영 */
  readonly layoutPanInfo?: LayoutPanInfo;
  /** 웹 글꼴이 늦게 와 모든 테이블 크기를 다시 맞추는 비용(M6, 기록만) */
  readonly fontRefit?: FontRefit;
  /** 멀리 단계 관계선 상한 조정 자료(M8, design.md §3.3) */
  readonly farEdges?: FarEdgeSweep;
  /** AC-ENG-006 (a) 기준 기기 재판정 자료(M8) */
  readonly glyphBudget?: { readonly limitMs: number; readonly visits: readonly GlyphVisit[] };
  /**
   * 깊이 버퍼 비트 수(M9, design.md §3.7): 초기화 때 읽은 DEPTH_BITS와 깊이 계산에 쓴 B_eff = min(DEPTH_BITS, 24).
   * 판정 묶음(배포 빌드)에는 계측 래퍼가 없으므로 진단 묶음(개발 빌드)의 GL 계측 기록에서 읽는다
   */
  readonly depthBits?: { readonly read: number; readonly effective: number };
  /** M8 일괄 측정(T-067)으로 만든 기록이면 함께 만든 마일스톤과 이전 M4 확대·축소 기록 */
  readonly session?: {
    readonly milestones: readonly Milestone[];
    readonly previousM4Zoom?: { readonly file: string; readonly p95: number } | null;
  };
  /** 측정 중 바뀐 창 크기(innerWidth×innerHeight, 측정 시작 크기부터 차례로). 바뀌지 않았으면 없음 */
  readonly windowChanges?: readonly string[];
  /** 측정 중 시나리오가 실패한 이유(그 시나리오는 "측정하지 못함"으로 남는다) */
  readonly errors?: readonly string[];
  readonly dryRun: boolean;
}

/** 측정 페이지가 서버에 보내는 일괄 측정 결과. 서버가 마일스톤마다 milestone·toolCommit·session을 채워 기록 파일을 쓴다 */
export type SessionPayload = Omit<DeviceRecord, 'toolCommit' | 'milestone' | 'session'> & {
  readonly milestones: readonly Milestone[];
};

/**
 * 프레임 시나리오 키. panFitLowEnd·panColumnLowEnd는 저사양 DPR 상한 1 비교(기록만), dragFit·dragColumn은 M2 테이블 드래그,
 * layoutPan은 M7 자동 배치 중 패닝, viewNamesBoth·viewDark는 M6 보기 옵션 비교(기록만), shadowColumn은 그림자 켬(기록만, design.md §11)
 */
export type ScenarioKey =
  | 'panFit'
  | 'panColumn'
  | 'zoom'
  | 'panFitLowEnd'
  | 'panColumnLowEnd'
  | 'dragFit'
  | 'dragColumn'
  | 'layoutPan'
  | 'viewNamesBoth'
  | 'viewDark'
  | 'shadowColumn';

export interface LayoutPanInfo {
  /** 배치 결과가 워커에서 오기 전에 잰 간격 수 */
  readonly beforeArrival: number;
  /** 마운트부터 배치 결과 도착까지(ms). 측정 구간 안에 오지 않았으면 null */
  readonly arrivalMs: number | null;
  /** 측정이 끝난 뒤 붙잡아 둔 결과를 엔진에 넘긴 프레임의 간격(ms, 기록만) */
  readonly applyFrameMs: number | null;
}

export interface FontRefit {
  /** createErd 호출부터 첫 프레임까지(ms) — 아직 웹 글꼴이 없을 때 */
  readonly firstFrameMs: number;
  /** 마운트부터 웹 글꼴 도착까지(ms). 측정 구간 안에 오지 않았으면 null */
  readonly arrivalMs: number | null;
  /** 글꼴 도착 뒤 몇 프레임 안의 가장 긴 간격(ms) = 모든 테이블 크기·관계선을 다시 맞춘 프레임 */
  readonly refitFrameMs: number | null;
  /** 측정 구간 전체의 가장 긴 간격(ms)과 간격 수 */
  readonly maxMs: number;
  readonly frames: number;
}

/** 멀리 단계 배율 지점 하나: 관계선을 그린 상태(상한 없음)와 숨긴 상태(상한 0)의 패닝 */
export interface CapPoint {
  readonly zoom: number;
  /** 패닝 중 화면과 겹친 멀리 선분 수의 최소·최대 */
  readonly edgesMin: number;
  readonly edgesMax: number;
  readonly drawn: FrameStats;
  readonly hidden: FrameStats;
}

export interface FarEdgeSweep {
  /** 지금 엔진 상한(FAR_EDGE_CAP) */
  readonly currentCap: number;
  /** 비교할 상한 후보 */
  readonly caps: readonly number[];
  readonly points: readonly CapPoint[];
}

/** AC-ENG-006 (a) 위치 하나의 방문 결과 */
export interface GlyphVisit {
  readonly position: number;
  /** 그 위치에서 보여야 할 서로 다른 글자 수 */
  readonly visible: number;
  /** glyphPending이 꺼진 뒤 그린 서로 다른 글자 수 */
  readonly drawn: number;
  readonly missing: number;
  readonly generated: number;
  readonly genFrames: number;
  /** 프레임당 글리프 생성 시간의 최대(ms) */
  readonly maxGenMs: number;
  readonly overBudgetFrames: number;
  /** 웹 글꼴이 아닌 글꼴로 만든 글리프 수(웹 글꼴 도착 전 생성 0 판정) */
  readonly nonWebFontGlyphs: number;
}

export interface CapRow {
  readonly cap: number;
  readonly total: number;
  /** 패닝 내내 관계선을 그린 지점 수 */
  readonly shown: number;
  /** 패닝 중 선 수가 상한을 오가 일부 프레임만 그린 지점 수 */
  readonly partial: number;
  /** 관계선을 (일부라도) 그리는 가장 낮은 배율 */
  readonly lowestShownZoom: number | null;
  /** 그리는 지점의 그린 상태 p95 최대 */
  readonly worstShownP95: number | null;
  /** 숨기는 지점의 숨긴 상태 p95 최대 */
  readonly worstHiddenP95: number | null;
  readonly withinLimit: boolean;
}

/**
 * 상한 후보마다 관계선이 보이는 배율 범위와 비용. 엔진은 프레임마다 "화면과 겹친 멀리 선분 수 > 상한"이면 그리지 않으므로
 * (design.md §3.3) 지점별 그린 상태·숨긴 상태 측정값을 상한마다 골라 모으면 그 상한에서의 비용이 된다.
 */
export function capTradeoff(
  points: readonly CapPoint[],
  caps: readonly number[],
  limitMs = 33,
): CapRow[] {
  const maxOf = (values: number[]): number | null => (values.length ? Math.max(...values) : null);
  return caps.map((cap) => {
    const drawnSome = points.filter((p) => p.edgesMin <= cap);
    const hiddenSome = points.filter((p) => p.edgesMax > cap);
    const worstShownP95 = maxOf(drawnSome.map((p) => p.drawn.p95));
    return {
      cap,
      total: points.length,
      shown: drawnSome.filter((p) => p.edgesMax <= cap).length,
      partial: drawnSome.filter((p) => p.edgesMax > cap).length,
      lowestShownZoom: drawnSome.length ? Math.min(...drawnSome.map((p) => p.zoom)) : null,
      worstShownP95,
      worstHiddenP95: maxOf(hiddenSome.map((p) => p.hidden.p95)),
      withinLimit: worstShownP95 === null || worstShownP95 <= limitMs,
    };
  });
}

/** AC-ENG-006 (a): 모든 위치에서 프레임당 생성 ≤ limitMs, 누락 0, 웹 글꼴이 아닌 생성 0 */
export function glyphBudgetVerdict(visits: readonly GlyphVisit[], limitMs: number): Verdict {
  if (visits.length === 0) return { ok: false, reason: '방문 기록 없음' };
  const problems: string[] = [];
  for (const v of visits) {
    if (v.maxGenMs > limitMs) problems.push(`P${v.position} ${fmt(v.maxGenMs)} ms`);
    if (v.missing > 0) problems.push(`P${v.position} 누락 ${v.missing}`);
    if (v.nonWebFontGlyphs > 0)
      problems.push(`P${v.position} 웹 글꼴 아닌 생성 ${v.nonWebFontGlyphs}`);
  }
  return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join(', ') };
}

/** 파일 이름 목록에서 그 마일스톤의 가장 늦은 기록(<마일스톤>-<날짜>[-<순번>].md, kit.ts recordPath 규칙). 없으면 null */
export function latestRecordFile(names: readonly string[], milestone: Milestone): string | null {
  const pattern = new RegExp(`^${milestone}-(\\d{4}-\\d{2}-\\d{2})(?:-(\\d+))?\\.md$`);
  let best: { name: string; date: string; n: number } | null = null;
  for (const name of names) {
    const m = pattern.exec(name);
    if (!m) continue;
    const date = m[1] as string;
    const n = m[2] === undefined ? 1 : Number(m[2]);
    if (best === null || date > best.date || (date === best.date && n > best.n)) {
      best = { name, date, n };
    }
  }
  return best?.name ?? null;
}

/** 기록 파일(M4) 표의 "확대·축소 반복" 행 p95. 측정하지 못한 행이면 null */
export function parseZoomP95(markdown: string): number | null {
  const m = /^\| 확대·축소 반복 \| \d+ \| [\d.]+ \| ([\d.]+) \|/m.exec(markdown);
  return m ? Number(m[1]) : null;
}

export type JudgmentKey =
  | 'panFit'
  | 'panColumn'
  | 'zoom'
  | 'firstFrame'
  | 'dragFit'
  | 'dragColumn'
  | 'edit'
  | 'layoutPan'
  | 'glyphBudget';

export interface Judgment {
  readonly key: JudgmentKey;
  readonly label: string;
  /** 판정에 쓴 값(ms). 측정하지 못했으면 null */
  readonly valueMs: number | null;
  readonly status: 'pass' | 'fail' | 'missing';
  readonly rule: string;
}

/** M8 최종 판정 항목: plan.md §F.1 지표 8개(모든 합격선 적용) + AC-ENG-006 (a) 기준 기기 재판정 */
export function finalJudgments(r: DeviceRecord): Judgment[] {
  const judge = (
    key: JudgmentKey,
    label: string,
    metric: MetricName,
    valueMs: number | null | undefined,
  ): Judgment => {
    const t = THRESHOLDS[metric];
    const v = valueMs ?? null;
    return {
      key,
      label,
      valueMs: v,
      status: v === null || !Number.isFinite(v) ? 'missing' : v <= t.limitMs ? 'pass' : 'fail',
      rule: t.label,
    };
  };
  const s = r.scenarios;
  const items = [
    judge('panFit', '전체 보기 패닝 p95', 'panFit', s.panFit?.p95),
    judge('panColumn', '컬럼 수준 확대 패닝 p95', 'panColumn', s.panColumn?.p95),
    judge('zoom', '확대·축소 반복 p95', 'zoom', s.zoom?.p95),
    judge('firstFrame', '불러오기 → 첫 프레임', 'firstFrame', r.firstFrameMs),
    judge('dragFit', '테이블 드래그 — 전체 보기 p95', 'drag', s.dragFit?.p95),
    judge('dragColumn', '테이블 드래그 — 컬럼 수준 확대 p95', 'drag', s.dragColumn?.p95),
    judge('edit', '속성 편집 반영 (최대)', 'edit', r.edit?.max),
    judge('layoutPan', '자동 배치 중 패닝 p95', 'layoutPan', s.layoutPan?.p95),
  ];
  const visits = r.glyphBudget?.visits ?? [];
  const limit = r.glyphBudget?.limitMs ?? 4;
  items.push({
    key: 'glyphBudget',
    label: 'AC-ENG-006 (a) 프레임당 글리프 생성 (최대)',
    valueMs: visits.length ? Math.max(...visits.map((v) => v.maxGenMs)) : null,
    status:
      visits.length === 0 ? 'missing' : glyphBudgetVerdict(visits, limit).ok ? 'pass' : 'fail',
    rule: `≤ ${limit} ms, 누락 0`,
  });
  return items;
}

const fmt = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—');

function verdict(metric: MetricName, milestone: Milestone, valueMs: number): string {
  const t = THRESHOLDS[metric];
  if (!thresholdApplies(metric, milestone)) return `판정 없음 (합격선 적용은 ${t.start}부터)`;
  return `${valueMs <= t.limitMs ? '합격' : '불합격'} (${t.label})`;
}

const NOT_APPLICABLE: Readonly<
  Record<'drag' | 'layoutPan' | 'edit', { label: string; reason: string }>
> = {
  drag: { label: '테이블 드래그', reason: '드래그 상호작용은 M2에서 생긴다' },
  layoutPan: { label: '자동 배치 중 패닝', reason: '자동 배치 워커 연동은 M7에서 생긴다' },
  edit: { label: '속성 편집 반영', reason: '편집 흐름(명령 실행·부분 갱신)은 M2에서 생긴다' },
};

function gpuLine(renderer: string): string {
  const v = classifyGpu(renderer);
  return v.ok ? '통과 — 통합 GPU(Intel UHD Graphics 620)' : `거부 — ${v.reason ?? ''}`;
}

/** acceptance.md §0.2 기록 파일(bench/engine-device/reports/<마일스톤>-<날짜>.md) 본문 */
export function renderRecord(r: DeviceRecord): string {
  const lines: string[] = [];
  if (r.dryRun) {
    lines.push(
      '> 시험 실행(--dry-run) 결과다. 기준 기기 기록이 아니다. AC-ENG-022 판정에 쓰지 않는다.',
      '',
    );
  }
  const prelim = r.milestone === 'M1' ? ' (예비 측정, 합격 판정 없음)' : '';
  lines.push(
    `# 기준 기기 측정 기록 — ${r.milestone}${prelim}`,
    '',
    `- 날짜: ${r.date}`,
    `- 마일스톤: ${r.milestone}`,
    `- 측정 도구: bench/engine-device (커밋 ${r.toolCommit}), 엔진은 배포 빌드 설정(계측 래퍼 없음)으로 묶음`,
    `- 근거: SPEC-ENGINE-001 acceptance.md §0.2, AC-ENG-022, plan.md §F.1`,
    ...sessionLines(r),
    '',
    '## 기기',
    '',
    `- WEBGL_debug_renderer_info 렌더러: \`${r.gpu.renderer}\``,
    `- WEBGL_debug_renderer_info 벤더: \`${r.gpu.vendor}\``,
    `- GPU 판정: ${gpuLine(r.gpu.renderer)}`,
    `- Chrome 버전: ${r.chromeVersion}`,
    `- 사용자 에이전트: \`${r.userAgent}\``,
    `- 플랫폼: ${r.platform}, 논리 코어 ${r.hardwareConcurrency}`,
    `- 장치 픽셀 비율 ${r.devicePixelRatio}, 캔버스 CSS ${r.window.cssWidth}×${r.window.cssHeight}, 드로잉 버퍼 ${r.window.bufferWidth}×${r.window.bufferHeight}`,
    ...bufferLines(r),
    ...depthBitsLines(r),
    ...(r.font
      ? [
          `- 글리프 글꼴: ${r.font.family} (${r.font.source}) — ${r.font.loaded ? '웹 글꼴 불러옴' : '웹 글꼴 못 불러옴(대체 글꼴로 생성)'}`,
        ]
      : []),
    '',
    '## 데이터',
    '',
    `- 벤치마크 ${r.data.profile} 프로필, 시드 ${r.data.seed}, 테이블 ${r.data.tables.toLocaleString('en-US')}개, 관계 ${r.data.relationships.toLocaleString('en-US')}개, 위치는 SPEC-CORE-001 자동 배치(layoutSchema)`,
    '',
    '## 지표 — requestAnimationFrame 간격(ms)',
    '',
    '| 시나리오 | 간격 수 | p50 | p95 | 최대 | 판정 |',
    '|----------|---------|-----|-----|------|------|',
  );
  const scenarioRows: [MetricName & ('panFit' | 'panColumn' | 'zoom'), string][] = [
    ['panFit', '전체 보기 패닝'],
    ['panColumn', '컬럼 수준 확대 패닝'],
    ['zoom', '확대·축소 반복'],
  ];
  for (const [key, label] of scenarioRows) {
    const s = r.scenarios[key];
    if (!s) {
      lines.push(`| ${label} | 해당 없음 — 측정하지 못함 | | | | |`);
      continue;
    }
    lines.push(
      `| ${label} | ${s.frames} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${verdict(key, r.milestone, s.p95)} |`,
    );
  }
  const lowEndRows: ['panFitLowEnd' | 'panColumnLowEnd', string][] = [
    ['panFitLowEnd', '전체 보기 패닝 — 저사양 DPR 상한 1'],
    ['panColumnLowEnd', '컬럼 수준 확대 패닝 — 저사양 DPR 상한 1'],
  ];
  for (const [key, label] of lowEndRows) {
    const s = r.scenarios[key];
    if (s) {
      lines.push(
        `| ${label} | ${s.frames} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | 기록만 (픽셀 비용·DPR 상한 기본값 판단 자료) |`,
      );
    } else {
      const why =
        r.devicePixelRatio > 1 ? '측정하지 못함' : '장치 픽셀 비율이 1이라 비교할 것이 없음';
      lines.push(`| ${label} | 해당 없음 — ${why} | | | | |`);
    }
  }
  /** 값이 없는 지표의 이유: 시작 마일스톤 전이면 "생기기 전", 이후면 측정 실패 */
  const missing = (key: 'drag' | 'layoutPan' | 'edit'): string =>
    thresholdApplies(key, r.milestone) ? '측정하지 못함' : NOT_APPLICABLE[key].reason;
  const dragRows: ['dragFit' | 'dragColumn', string][] = [
    ['dragFit', '테이블 드래그 — 전체 보기'],
    ['dragColumn', '테이블 드래그 — 컬럼 수준 확대'],
  ];
  if (dragRows.some(([key]) => r.scenarios[key])) {
    for (const [key, label] of dragRows) {
      const s = r.scenarios[key];
      lines.push(
        s
          ? `| ${label} | ${s.frames} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)} | ${verdict('drag', r.milestone, s.p95)} |`
          : `| ${label} | 해당 없음 — 측정하지 못함 | | | | |`,
      );
    }
  } else {
    lines.push(`| ${NOT_APPLICABLE.drag.label} | 해당 없음 — ${missing('drag')} | | | | |`);
  }
  const layoutPan = r.scenarios.layoutPan;
  lines.push(
    layoutPan
      ? `| ${NOT_APPLICABLE.layoutPan.label} | ${statsCells(layoutPan)} | ${verdict('layoutPan', r.milestone, layoutPan.p95)} |`
      : `| ${NOT_APPLICABLE.layoutPan.label} | 해당 없음 — ${missing('layoutPan')} | | | | |`,
  );
  if (!r.edit) {
    lines.push(`| ${NOT_APPLICABLE.edit.label} | 해당 없음 — ${missing('edit')} | | | | |`);
  }
  lines.push(
    '',
    '## 지표 — 시간(ms)',
    '',
    '| 지표 | 값 | 판정 |',
    '|------|----|------|',
    r.firstFrameMs === null
      ? '| 불러오기 → 첫 프레임 | 해당 없음 — 측정하지 못함 | |'
      : `| 불러오기 → 첫 프레임 | ${fmt(r.firstFrameMs)} ms | ${verdict('firstFrame', r.milestone, r.firstFrameMs)} |`,
    // 속성 편집 반영은 "편집 하나가 100 ms 안에 보인다"(REQ-ENG-022)라 표본의 최대값으로 판정한다
    ...(r.edit
      ? [
          `| 속성 편집 반영 (명령 → 다음 프레임, ${r.edit.samples}회 중 최대) | ${fmt(r.edit.max)} ms (p50 ${fmt(r.edit.p50)}, p95 ${fmt(r.edit.p95)}) | ${verdict('edit', r.milestone, r.edit.max)} |`,
        ]
      : []),
    '',
  );
  if (r.layoutPanInfo && layoutPan) lines.push(...layoutPanLines(r.layoutPanInfo), '');
  const late = r.milestone === 'M6' || isFinal(r.milestone);
  if (late) lines.push(...viewOptionLines(r), ...fontRefitLines(r.fontRefit));
  if (isFinal(r.milestone)) {
    lines.push(...shadowLines(r), ...farEdgeLines(r.farEdges), ...glyphBudgetLines(r.glyphBudget));
    lines.push(...finalLines(r));
  }
  lines.push(
    '## 참고',
    '',
    '- 간격은 측정 페이지가 매 requestAnimationFrame마다 화면을 옮기며 잰 시각 차이다. 앞쪽 준비 프레임은 뺐다.',
    '- 합격선 적용 시작 마일스톤 이전 기록은 존재만 확인한다(plan.md §F.1, AC-ENG-022).',
    ...(r.errors ?? []).map((e) => `- 측정 중 오류: ${e}`),
    '',
  );
  return lines.join('\n');
}

const statsCells = (s: FrameStats): string =>
  `${s.frames} | ${fmt(s.p50)} | ${fmt(s.p95)} | ${fmt(s.max)}`;
const int = (n: number): string => n.toLocaleString('en-US');
const zoomText = (z: number): string => String(Number(z.toPrecision(2)));
const msOr = (v: number | null, none: string): string => (v === null ? none : `${fmt(v)} ms`);

/**
 * 드로잉 버퍼 규칙(엔진 drawingBufferSize: CSS 크기 × 픽셀 비율, 반올림)과 상한. 판정 시나리오는 저사양 옵션 없이 붙이므로
 * 엔진 픽셀 비율 = 장치 픽셀 비율이다. 일괄 측정은 CSS와 버퍼를 측정 시작 때 같은 순간에 읽는다
 */
function bufferLines(r: DeviceRecord): string[] {
  const out: string[] = [];
  if (r.session) {
    const w = Math.max(1, Math.round(r.window.cssWidth * r.devicePixelRatio));
    const h = Math.max(1, Math.round(r.window.cssHeight * r.devicePixelRatio));
    const match =
      w === r.window.bufferWidth && h === r.window.bufferHeight
        ? '버퍼가 규칙과 맞음'
        : `버퍼가 규칙과 다름(기대 ${w}×${h})`;
    out.push(
      `- 드로잉 버퍼 규칙: CSS 크기 × 엔진 픽셀 비율 ${r.devicePixelRatio}(장치 픽셀 비율 ${r.devicePixelRatio}, 저사양 상한 없음). 캔버스 CSS와 드로잉 버퍼는 측정 시작 때 같은 순간에 읽었다 — ${match}`,
    );
  }
  if (r.windowChanges && r.windowChanges.length > 0) {
    out.push(
      `- 주의: 측정 중 창 크기가 바뀌었다(${r.windowChanges.join(' → ')}). 시나리오마다 화면 크기가 달랐을 수 있으니 창을 최대화한 채 다시 재는 것이 좋다.`,
    );
  }
  return out;
}

/** 깊이 버퍼 비트 수 줄. 값이 있으면 어느 기록에나 적고, 없으면 M9 기록에만 "측정하지 못함"으로 남긴다 */
function depthBitsLines(r: DeviceRecord): string[] {
  if (r.depthBits) {
    return [
      `- 깊이 버퍼 비트 수: 읽은 DEPTH_BITS ${r.depthBits.read}, 쓴 B_eff ${r.depthBits.effective} (진단 묶음의 GL 계측 기록)`,
    ];
  }
  return r.milestone === 'M9' ? ['- 깊이 버퍼 비트 수: 측정하지 못함'] : [];
}

function sessionLines(r: DeviceRecord): string[] {
  if (!r.session) return [];
  if (r.milestone === 'M9') {
    return [
      '- 측정 방식: M9 재판정(T-097). 테이블별 층·끝 기호 선을 넣은 M9 코드로 AC-ENG-022 시나리오를 M8과 같은 조건(1920×1080, 장치 픽셀 비율 1, 그림자 끔)으로 다시 쟀고, plan.md §F.1의 모든 합격선으로 판정한다.',
    ];
  }
  return [
    `- 측정 방식: M8 일괄 측정(T-067). 기준 기기 한 번의 측정으로 ${r.session.milestones.join('·')} 기록을 함께 만들었다(Kickoff 결정, 사용자 결정 2026-11-09). 값은 모두 위 측정 도구 커밋의 코드로 잰 것이고, 이 기록은 그 가운데 ${r.milestone}의 합격선 적용 규칙(plan.md §F.1)으로만 판정한다.`,
  ];
}

function layoutPanLines(info: LayoutPanInfo): string[] {
  return [
    `- 자동 배치 중 패닝: 위치 없는 데이터로 새 에디터를 붙이고, 워커의 배치 결과를 측정이 끝날 때까지 붙잡아 둔 채 전체 보기에서 잰다(CI 대리 지표 layoutPan과 같은 방식). 배치 결과 도착 ${msOr(info.arrivalMs, '측정 구간 안에 오지 않음')}(마운트부터), 도착 전 간격 ${info.beforeArrival}개, 붙잡아 둔 결과를 넘긴 프레임 간격 ${msOr(info.applyFrameMs, '잴 수 없음')}(기록만).`,
  ];
}

function recordOnlyRows(rows: [FrameStats | undefined, string][]): string[] {
  return rows.map(([s, label]) =>
    s
      ? `| ${label} | ${statsCells(s)} | 기록만 |`
      : `| ${label} | 해당 없음 — 측정하지 못함 | | | | |`,
  );
}

const FRAME_TABLE_HEAD = [
  '| 시나리오 | 간격 수 | p50 | p95 | 최대 | 판정 |',
  '|----------|---------|-----|-----|------|------|',
];

function viewOptionLines(r: DeviceRecord): string[] {
  return [
    '## 보기 옵션 (기록만)',
    '',
    '컬럼 수준 확대 패닝과 같은 움직임을 보기 옵션만 바꿔 다시 잰 비교 자료다. plan.md §F.1의 판정 대상(기본 보기)이 아니다.',
    '',
    ...FRAME_TABLE_HEAD,
    ...recordOnlyRows([
      [r.scenarios.viewNamesBoth, '컬럼 수준 확대 패닝 — 이름 모드 both'],
      [r.scenarios.viewDark, '컬럼 수준 확대 패닝 — 어두운 테마'],
    ]),
    '',
  ];
}

function fontRefitLines(f: FontRefit | undefined): string[] {
  const head = [
    '## 웹 글꼴 늦게 도착 — 테이블 크기 다시 맞추기 (기록만)',
    '',
    '웹 글꼴을 1초 늦게 내주는 글꼴 이름으로 새 에디터를 붙였다. 첫 프레임은 대체 글꼴 폭으로 그리고, 글꼴이 오면 모든 테이블 크기와 관계선을 한 번 다시 맞춘다(M6a 알려진 문제 4). 합격선이 없는 항목이라 기록만 한다.',
    '',
  ];
  if (!f) return [...head, '- 해당 없음 — 측정하지 못함', ''];
  return [
    ...head,
    '| 지표 | 값 |',
    '|------|----|',
    `| 불러오기 → 첫 프레임 | ${fmt(f.firstFrameMs)} ms |`,
    `| 마운트 → 웹 글꼴 도착 | ${msOr(f.arrivalMs, '측정 구간 안에 오지 않음')} |`,
    `| 글꼴 도착 뒤 다시 맞춘 프레임 간격 | ${msOr(f.refitFrameMs, '잴 수 없음')} |`,
    `| 측정 구간 가장 긴 간격 (간격 ${f.frames}개) | ${fmt(f.maxMs)} ms |`,
    '',
  ];
}

function shadowLines(r: DeviceRecord): string[] {
  return [
    '## 그림자 켬 (기록만, 판정하지 않음)',
    '',
    '판정은 그림자 끔(기본값)으로 한다. 켠 상태의 프레임 시간은 기록만 한다(design.md §11, T-067).',
    '',
    ...FRAME_TABLE_HEAD,
    ...recordOnlyRows([[r.scenarios.shadowColumn, '컬럼 수준 확대 패닝 — 그림자 켬']]),
    '',
  ];
}

function farEdgeLines(sweep: FarEdgeSweep | undefined): string[] {
  const head = [
    `## 멀리 단계 관계선 상한 (지금 ${int(sweep?.currentCap ?? 5000)}, design.md §3.3)`,
    '',
  ];
  if (!sweep || sweep.points.length === 0) return [...head, '- 해당 없음 — 측정하지 못함', ''];
  const rows = capTradeoff(sweep.points, sweep.caps, THRESHOLDS.panFit.limitMs);
  const shownText = (row: CapRow): string =>
    `${row.shown} / ${row.total}${row.partial ? ` (일부 ${row.partial})` : ''}`;
  const best = rows.filter((row) => row.withinLimit && row.lowestShownZoom !== null);
  const widest = best.reduce<CapRow | null>(
    (acc, row) =>
      acc === null || (row.lowestShownZoom as number) < (acc.lowestShownZoom as number) ? row : acc,
    null,
  );
  return [
    ...head,
    '진단 묶음(개발 빌드 연결, 계측 래퍼 없음)으로 멀리 단계 배율 지점마다 관계선을 그린 상태(상한 없음)와 숨긴 상태(상한 0)의 패닝을 잰다. 엔진은 프레임마다 "화면과 겹친 멀리 선분 수 > 상한"이면 그리지 않으므로, 상한 후보마다 지점별 상태를 골라 모은 값이 그 상한의 비용이다. 상한은 사용자가 이 표를 보고 정한다.',
    '',
    '| 상한 | 관계선을 그리는 지점 | 그리는 가장 낮은 배율 | 그릴 때 가장 나쁜 p95 | 숨길 때 가장 나쁜 p95 | 33 ms 대비 |',
    '|------|----------------------|-----------------------|-----------------------|-----------------------|------------|',
    ...rows.map(
      (row) =>
        `| ${int(row.cap)} | ${shownText(row)} | ${row.lowestShownZoom === null ? '—' : zoomText(row.lowestShownZoom)} | ${row.worstShownP95 === null ? '—' : fmt(row.worstShownP95)} | ${row.worstHiddenP95 === null ? '—' : fmt(row.worstHiddenP95)} | ${row.withinLimit ? '합격선 안' : '합격선 밖'} |`,
    ),
    '',
    widest
      ? `- 합격선 안에서 관계선을 가장 낮은 배율부터 그리는 후보: ${int(widest.cap)} (같은 결과인 후보 가운데 가장 작은 값)`
      : '- 합격선 안에서 관계선을 그리는 후보가 없다.',
    '',
    '| 배율 | 멀리 선분 수 (패닝 중 최소~최대) | 그림 p95 | 숨김 p95 | 그림 최대 | 숨김 최대 |',
    '|------|----------------------------------|----------|----------|-----------|-----------|',
    ...sweep.points.map(
      (p) =>
        `| ${zoomText(p.zoom)} | ${int(p.edgesMin)}~${int(p.edgesMax)} | ${fmt(p.drawn.p95)} | ${fmt(p.hidden.p95)} | ${fmt(p.drawn.max)} | ${fmt(p.hidden.max)} |`,
    ),
    '',
  ];
}

function glyphBudgetLines(g: DeviceRecord['glyphBudget']): string[] {
  const head = [
    '## AC-ENG-006 (a) 기준 기기 재판정',
    '',
    '진단 묶음(개발 빌드 연결, GL 계측 래퍼 켬)으로 AC-ENG-006 시험 데이터(한글 10,000·한자 500·이모지 50자)를 붙이고, 컬럼 수준 확대에서 P1~P6을 차례로 방문해 glyphPending이 꺼질 때까지 프레임마다 글리프 생성 시간을 잰다(packages/core/e2e/glyph.spec.ts (a)와 같은 절차). 개발 기기에서 부하에 따라 4 ms를 넘던 열린 판정을 기준 기기에서 다시 본다.',
    '',
  ];
  if (!g || g.visits.length === 0) return [...head, '- 판정: 측정하지 못함', ''];
  const v = glyphBudgetVerdict(g.visits, g.limitMs);
  return [
    ...head,
    '| 위치 | 보여야 할 글자 | 그린 글자 | 누락 | 생성 수 | 생성 프레임 | 프레임당 최대 생성 ms | 4 ms 초과 프레임 | 웹 글꼴 아닌 생성 |',
    '|------|----------------|-----------|------|---------|-------------|-----------------------|------------------|-------------------|',
    ...g.visits.map(
      (x) =>
        `| P${x.position} | ${int(x.visible)} | ${int(x.drawn)} | ${x.missing} | ${int(x.generated)} | ${x.genFrames} | ${fmt(x.maxGenMs)} | ${x.overBudgetFrames} | ${x.nonWebFontGlyphs} |`,
    ),
    '',
    v.ok
      ? `- 판정: 합격 (프레임당 글리프 생성 ≤ ${g.limitMs} ms, 누락 0)`
      : `- 판정: 불합격 — ${v.reason ?? ''}`,
    '',
  ];
}

const STATUS_TEXT = { pass: '합격', fail: '불합격', missing: '측정하지 못함' } as const;

function finalLines(r: DeviceRecord): string[] {
  const items = finalJudgments(r);
  const plan = items.filter((i) => i.key !== 'glyphBudget');
  const glyph = items.find((i) => i.key === 'glyphBudget');
  const failed = plan.filter((i) => i.status === 'fail').length;
  const missingCount = plan.filter((i) => i.status === 'missing').length;
  const overall =
    failed + missingCount === 0
      ? `합격 (§F.1 지표 ${plan.length}개 모두 합격)`
      : `불합격 (${[failed ? `불합격 ${failed}개` : '', missingCount ? `측정하지 못함 ${missingCount}개` : ''].filter(Boolean).join(', ')})`;
  const zoom = items.find((i) => i.key === 'zoom');
  const prev = r.session?.previousM4Zoom;
  const prevText = prev
    ? ` (이전 기록 ${prev.file} ${fmt(prev.p95)} ms ${prev.p95 <= THRESHOLDS.zoom.limitMs ? '합격' : '불합격'})`
    : '';
  return [
    `## ${r.milestone} 최종 판정`,
    '',
    `plan.md §F.1의 모든 합격선을 적용한다(실행 순서상 ${r.milestone}은 모든 시작 마일스톤 뒤). 그림자 켬·보기 옵션·저사양 비교·상한 자료는 판정에 넣지 않는다.`,
    '',
    '| 지표 | 값 | 판정 |',
    '|------|----|------|',
    ...items.map(
      (i) =>
        `| ${i.label} | ${i.valueMs === null ? '—' : `${fmt(i.valueMs)} ms`} | ${STATUS_TEXT[i.status]}${i.status === 'missing' ? '' : ` (${i.rule})`} |`,
    ),
    '',
    `- M4 확대·축소 재판정: ${zoom?.valueMs === null || zoom === undefined ? '이번 측정 없음' : `이번 p95 ${fmt(zoom.valueMs)} ms → ${STATUS_TEXT[zoom.status]}`}${prevText}`,
    `- AC-ENG-022 최종: ${overall}`,
    `- AC-ENG-006 (a) 기준 기기: ${glyph ? STATUS_TEXT[glyph.status] : '측정하지 못함'}`,
    '',
  ];
}
