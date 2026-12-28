import { describe, expect, it } from 'vitest';
import type { BaselineEntry } from '../src/baseline.js';
import {
  DECOR_RATIO_LIMIT,
  TOLERANCE,
  aggregateRuns,
  compare,
  decorRatios,
  environmentKey,
  resolveTimingMode,
  timingLimit,
  type BaselineFile,
  type RunResult,
} from '../src/compare.js';

// CI 대리 지표 허용 오차 비교 (SPEC-ENGINE-001 T-066, AC-ENG-023, design.md §9.2).
// 결정적 지표는 허용 오차 0(기준선과 다르면 실패), CPU 프레임 시간 p95와 불러오기 시간은 기준선의 +25%를 넘으면 시간 회귀다.
// 시간 회귀는 시간 비교 방식이 정한다(T-085, design.md §9.2 "시간 비교 방식"·D-23): 경고(기본)는 경고로만, 엄격은 실패.
// 기준선은 환경(플랫폼-아키텍처)별이다: 결정적 지표도 플랫폼마다 조금 다르다(M8a 리눅스 컨테이너 측정 — 글자 폭 측정 차이로 보이는
// 테이블·관계선 수가 달라짐). 그래서 CI 러너 환경의 값은 그 환경 항목과만 비교한다.

const entry = (scenario: string, over: Partial<BaselineEntry> = {}): BaselineEntry => ({
  scenario,
  drawCalls: 5,
  instances: 1000,
  uploadBytes: 4096,
  glyphsGenerated: 10,
  drawCallsByPipeline: { edge: 1, glyph: 1, row: 1, symbol: 1, 'table-box': 1 },
  instancesByPipeline: { edge: 30, glyph: 500, row: 400, symbol: 20, 'table-box': 50 },
  ...over,
});

const ENV = 'darwin-arm64';

const baseEntries = (): BaselineEntry[] => [
  entry('tables-10000/panFit', { frames: 60 }),
  entry('tables-10000/load', { frames: 1 }),
];

const baseline = (): BaselineFile => ({
  environments: {
    [ENV]: {
      environment: { platform: 'darwin', arch: 'arm64' },
      entries: baseEntries(),
      timing: {
        runs: 3,
        scenarios: {
          'tables-10000/panFit': { cpuP95Ms: 8 },
          'tables-10000/load': { loadMs: 400 },
        },
      },
    },
  },
});

/** 결정적 지표만 기록된 환경(시간 기준선 없음) */
const withoutTiming = (): BaselineFile => ({
  environments: {
    [ENV]: { environment: { platform: 'darwin', arch: 'arm64' }, entries: baseEntries() },
  },
});

const current = (
  over: { entries?: readonly BaselineEntry[]; timing?: RunResult['timing'] } = {},
): RunResult => ({
  entries: over.entries ?? baseEntries(),
  timing: over.timing ?? {
    'tables-10000/panFit': { cpuP95Ms: 8 },
    'tables-10000/load': { loadMs: 400 },
  },
});

describe('허용 오차 (design.md §9.2, AC-ENG-023)', () => {
  it('결정적 지표 0, CPU 프레임 시간 p95 +25%, 불러오기 시간 +25%', () => {
    expect(TOLERANCE).toEqual({ deterministic: 0, cpuP95Ms: 0.25, loadMs: 0.25 });
  });

  it('시간 지표 상한은 기준선 × 1.25다', () => {
    expect(timingLimit(8)).toBe(10);
    expect(timingLimit(400)).toBe(500);
  });

  it('환경 열쇠는 플랫폼-아키텍처다(CPU 시간 기준선은 같은 종류 기기끼리만 비교한다)', () => {
    expect(environmentKey('linux', 'x64')).toBe('linux-x64');
  });
});

describe('기준선 비교', () => {
  it('변경 없는 측정은 통과한다', () => {
    const result = compare(baseline(), current(), ENV);
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('그리기 호출을 프레임마다 하나 늘린 시험 변경은 실패한다(합계 +60, 파이프라인별 표에 새 키)', () => {
    const extra = baseEntries().map((e) =>
      entry(e.scenario, {
        frames: e.frames as number,
        drawCalls: e.drawCalls + (e.frames as number),
        drawCallsByPipeline: {
          ...e.drawCallsByPipeline,
          'regression-extra-draw': e.frames as number,
        },
      }),
    );
    const result = compare(baseline(), current({ entries: extra }), ENV);
    expect(result.ok).toBe(false);
    expect(result.failures).toContainEqual(
      expect.objectContaining({
        scenario: 'tables-10000/panFit',
        metric: 'drawCalls',
        baseline: 5,
        current: 65,
        kind: 'changed',
      }),
    );
    expect(result.failures).toContainEqual(
      expect.objectContaining({
        scenario: 'tables-10000/panFit',
        metric: 'drawCallsByPipeline.regression-extra-draw',
        baseline: null,
        current: 60,
      }),
    );
  });

  it('업로드를 매 프레임 전체로 바꾼 시험 변경은 실패한다(업로드 바이트)', () => {
    const full = baseEntries().map((e) =>
      entry(e.scenario, { frames: e.frames as number, uploadBytes: 9_999_999 }),
    );
    const result = compare(baseline(), current({ entries: full }), ENV);
    expect(result.failures.map((f) => `${f.scenario} ${f.metric}`)).toEqual([
      'tables-10000/panFit uploadBytes',
      'tables-10000/load uploadBytes',
    ]);
  });

  it('결정적 지표는 줄어도 실패한다(허용 오차 0: 의도한 변화는 같은 커밋에서 기준선을 고친다)', () => {
    const fewer = [
      entry('tables-10000/panFit', { frames: 60, glyphsGenerated: 9 }),
      baseEntries()[1] as BaselineEntry,
    ];
    const result = compare(baseline(), current({ entries: fewer }), ENV);
    expect(result.failures).toEqual([
      expect.objectContaining({
        metric: 'glyphsGenerated',
        baseline: 10,
        current: 9,
        kind: 'changed',
      }),
    ]);
  });

  it('인스턴스 수와 프레임 수도 결정적 지표로 비교한다', () => {
    const changed = [
      entry('tables-10000/panFit', { frames: 59, instances: 1001 }),
      baseEntries()[1] as BaselineEntry,
    ];
    const metrics = compare(baseline(), current({ entries: changed }), ENV).failures.map(
      (f) => f.metric,
    );
    expect(metrics).toEqual(['frames', 'instances']);
  });

  it('엄격 방식: CPU 프레임 시간 p95가 기준선 +25% 이내면 통과, 넘으면 실패한다', () => {
    const at = compare(
      baseline(),
      current({
        timing: { 'tables-10000/panFit': { cpuP95Ms: 10 }, 'tables-10000/load': { loadMs: 400 } },
      }),
      ENV,
      { timing: 'strict' },
    );
    expect(at.warnings).toEqual([]);
    expect(at.ok).toBe(true);
    const over = compare(
      baseline(),
      current({
        timing: {
          'tables-10000/panFit': { cpuP95Ms: 10.01 },
          'tables-10000/load': { loadMs: 400 },
        },
      }),
      ENV,
      { timing: 'strict' },
    );
    expect(over.failures).toEqual([
      expect.objectContaining({
        scenario: 'tables-10000/panFit',
        metric: 'cpuP95Ms',
        baseline: 8,
        current: 10.01,
        limit: 10,
        kind: 'regression',
      }),
    ]);
  });

  it('엄격 방식: 불러오기 시간이 기준선 +25%를 넘으면 실패한다. 빨라진 것은 실패가 아니다', () => {
    const slow = compare(
      baseline(),
      current({
        timing: { 'tables-10000/panFit': { cpuP95Ms: 2 }, 'tables-10000/load': { loadMs: 500.5 } },
      }),
      ENV,
      { timing: 'strict' },
    );
    expect(slow.failures).toEqual([
      expect.objectContaining({
        metric: 'loadMs',
        baseline: 400,
        current: 500.5,
        limit: 500,
        kind: 'regression',
      }),
    ]);
  });

  it('기준선에 있는 시나리오가 측정에 없으면 실패한다', () => {
    const result = compare(
      baseline(),
      current({ entries: [baseEntries()[0] as BaselineEntry] }),
      ENV,
    );
    expect(result.failures).toContainEqual(
      expect.objectContaining({ scenario: 'tables-10000/load', metric: '*', kind: 'missing' }),
    );
  });

  it('기준선에 없는 시나리오를 측정하면 실패한다(기준선을 같은 커밋에서 갱신해야 한다)', () => {
    const extra = [...baseEntries(), entry('tables-10000/new', { frames: 1 })];
    const result = compare(baseline(), current({ entries: extra }), ENV);
    expect(result.failures).toEqual([
      expect.objectContaining({ scenario: 'tables-10000/new', metric: '*', kind: 'unexpected' }),
    ]);
  });

  it('측정에 같은 시나리오 이름이 두 번 나오면 실패한다(이름 충돌은 한쪽 값을 가린다)', () => {
    const dup = [...baseEntries(), entry('tables-10000/panFit', { frames: 60 })];
    const result = compare(baseline(), current({ entries: dup }), ENV);
    expect(result.failures).toEqual([
      expect.objectContaining({
        scenario: 'tables-10000/panFit',
        metric: 'duplicate',
        kind: 'unexpected',
      }),
    ]);
  });

  it('이 환경의 기준선이 아예 없으면 실패다(비교할 것이 없는 감시는 통과가 아니다). 경고 방식이어도 같다', () => {
    for (const timing of ['warn', 'strict'] as const) {
      const result = compare(baseline(), current(), 'linux-x64', { timing });
      expect(result.ok).toBe(false);
      expect(result.failures).toEqual([
        expect.objectContaining({ scenario: '*', metric: '*', kind: 'no-baseline' }),
      ]);
    }
  });

  it('다른 환경의 기준선과는 비교하지 않는다', () => {
    const other: BaselineFile = {
      environments: {
        ...baseline().environments,
        'linux-x64': {
          environment: {},
          entries: [entry('tables-10000/panFit', { frames: 60, drawCalls: 99 })],
        },
      },
    };
    expect(compare(other, current(), ENV).ok).toBe(true);
  });

  it('결정적 지표만 잰 측정(timing null)은 시간 비교를 하지 않는다', () => {
    const result = compare(baseline(), { entries: baseEntries(), timing: null }, ENV);
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('엄격 방식: 시간 기준선에 있는 시나리오의 시간 측정이 없으면 실패한다', () => {
    const result = compare(
      baseline(),
      current({ timing: { 'tables-10000/panFit': { cpuP95Ms: 8 } } }),
      ENV,
      { timing: 'strict' },
    );
    expect(result.failures).toEqual([
      expect.objectContaining({ scenario: 'tables-10000/load', metric: 'loadMs', kind: 'missing' }),
    ]);
  });
});

describe('시간 비교 방식 (T-085, design.md §9.2 "시간 비교 방식"·D-23, AC-ENG-023 (3)~(5))', () => {
  /** 시간 값만 한도를 넘고(panFit 8 → 10.47, +31%) 결정적 지표는 기준선과 같은 입력. PR #4 run 43017901357과 같은 모양 */
  const timingOnlyOver = (): RunResult =>
    current({
      timing: {
        'tables-10000/panFit': { cpuP95Ms: 10.47 },
        'tables-10000/load': { loadMs: 400 },
      },
    });
  const regression = expect.objectContaining({
    scenario: 'tables-10000/panFit',
    metric: 'cpuP95Ms',
    baseline: 8,
    current: 10.47,
    limit: 10,
    kind: 'regression',
  });

  it('같은 입력을 경고 방식은 통과(경고 1개 이상), 엄격 방식은 실패로 판정한다', () => {
    const warn = compare(baseline(), timingOnlyOver(), ENV, { timing: 'warn' });
    expect(warn.ok).toBe(true);
    expect(warn.failures).toEqual([]);
    expect(warn.warnings.length).toBeGreaterThanOrEqual(1);
    expect(warn.warnings).toEqual([regression]);

    const strict = compare(baseline(), timingOnlyOver(), ENV, { timing: 'strict' });
    expect(strict.ok).toBe(false);
    expect(strict.failures).toEqual([regression]);
    expect(strict.warnings).toEqual([]);
  });

  it('옵션을 주지 않으면 경고 방식이다(CI 작업은 옵션 없이 check를 부른다)', () => {
    const result = compare(baseline(), timingOnlyOver(), ENV);
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([regression]);
  });

  it('시간 기준선이 없으면 경고 방식은 경고, 엄격 방식은 실패다', () => {
    const missing = expect.objectContaining({
      scenario: '*',
      metric: 'timing',
      kind: 'no-timing-baseline',
    });
    const warn = compare(withoutTiming(), current(), ENV, { timing: 'warn' });
    expect(warn.ok).toBe(true);
    expect(warn.failures).toEqual([]);
    expect(warn.warnings).toEqual([missing]);
    expect(compare(withoutTiming(), current(), ENV).warnings).toEqual([missing]);

    const strict = compare(withoutTiming(), current(), ENV, { timing: 'strict' });
    expect(strict.ok).toBe(false);
    expect(strict.failures).toEqual([missing]);
    expect(strict.warnings).toEqual([]);
  });

  it('결정적 지표가 다르면 두 방식 모두 실패다(시간 회귀가 함께 있어도 시간 쪽만 경고로 간다)', () => {
    const changedEntries = [
      entry('tables-10000/panFit', { frames: 60, drawCalls: 6 }),
      baseEntries()[1] as BaselineEntry,
    ];
    const input = current({
      entries: changedEntries,
      timing: timingOnlyOver().timing,
    });
    const changed = expect.objectContaining({ metric: 'drawCalls', kind: 'changed' });

    const warn = compare(baseline(), input, ENV, { timing: 'warn' });
    expect(warn.ok).toBe(false);
    expect(warn.failures).toEqual([changed]);
    expect(warn.warnings).toEqual([regression]);

    const strict = compare(baseline(), input, ENV, { timing: 'strict' });
    expect(strict.ok).toBe(false);
    expect(strict.failures).toEqual([changed, regression]);

    // 시간 기준선이 없는 환경에서도 결정적 지표 차이는 실패다
    for (const timing of ['warn', 'strict'] as const) {
      const noTiming = compare(withoutTiming(), current({ entries: changedEntries }), ENV, {
        timing,
      });
      expect(noTiming.ok).toBe(false);
      expect(noTiming.failures).toContainEqual(changed);
    }
  });

  it('시간 시나리오 목록 차이(기준선에 있는데 시간 측정 없음, 기준선에 없는 시간 측정)는 경고 방식에서 경고, 엄격 방식에서 실패다', () => {
    const input = current({
      timing: { 'tables-10000/panFit': { cpuP95Ms: 8 }, 'tables-10000/new': { cpuP95Ms: 1 } },
    });
    const diffs = [
      expect.objectContaining({ scenario: 'tables-10000/load', metric: 'loadMs', kind: 'missing' }),
      expect.objectContaining({
        scenario: 'tables-10000/new',
        metric: 'timing',
        kind: 'unexpected',
      }),
    ];
    const warn = compare(baseline(), input, ENV);
    expect(warn.ok).toBe(true);
    expect(warn.warnings).toEqual(diffs);
    const strict = compare(baseline(), input, ENV, { timing: 'strict' });
    expect(strict.ok).toBe(false);
    expect(strict.failures).toEqual(diffs);
  });

  it('결정적 시나리오 목록 차이는 두 방식 모두 실패다', () => {
    const extra = [...baseEntries(), entry('tables-10000/new', { frames: 1 })];
    for (const timing of ['warn', 'strict'] as const) {
      const result = compare(baseline(), current({ entries: extra }), ENV, { timing });
      expect(result.ok).toBe(false);
      expect(result.failures).toEqual([
        expect.objectContaining({ scenario: 'tables-10000/new', metric: '*', kind: 'unexpected' }),
      ]);
    }
  });
});

describe('시간 비교 방식 옵션 읽기 (check.ts --timing, 예전 --missing-timing)', () => {
  it('아무 옵션도 없으면 경고 방식이다', () => {
    expect(resolveTimingMode({})).toEqual({ mode: 'warn' });
  });

  it('--timing warn|strict를 그대로 쓴다', () => {
    expect(resolveTimingMode({ timing: 'warn' })).toEqual({ mode: 'warn' });
    expect(resolveTimingMode({ timing: 'strict' })).toEqual({ mode: 'strict' });
  });

  it('--timing에 다른 값이면 오류다', () => {
    expect(() => resolveTimingMode({ timing: 'fail' })).toThrow(/--timing must be warn or strict/);
  });

  it('예전 --missing-timing은 별칭으로 받고 안내 문구를 낸다: fail → strict, warn → warn', () => {
    const fail = resolveTimingMode({ missingTiming: 'fail' });
    expect(fail.mode).toBe('strict');
    expect(fail.notice).toMatch(/--missing-timing is deprecated.*--timing strict/);
    const warn = resolveTimingMode({ missingTiming: 'warn' });
    expect(warn.mode).toBe('warn');
    expect(warn.notice).toMatch(/--missing-timing is deprecated.*--timing warn/);
  });

  it('--missing-timing에 다른 값이면 오류다', () => {
    expect(() => resolveTimingMode({ missingTiming: 'strict' })).toThrow(
      /--missing-timing must be fail or warn/,
    );
  });

  it('--timing과 --missing-timing을 함께 주면 오류다(어느 쪽을 따를지 모호함)', () => {
    expect(() => resolveTimingMode({ timing: 'warn', missingTiming: 'fail' })).toThrow(
      /use --timing only/,
    );
  });
});

describe('여러 번 실행한 결과 묶기', () => {
  const run = (cpu: number, load: number, uploadBytes = 4096): RunResult => ({
    entries: [entry('s/pan', { frames: 60, uploadBytes }), entry('s/load', { frames: 1 })],
    timing: { 's/pan': { cpuP95Ms: cpu }, 's/load': { loadMs: load } },
  });

  it('시간 지표는 실행별 값의 중앙값이다', () => {
    const merged = aggregateRuns([run(9, 410), run(7, 390), run(8, 500)]);
    expect(merged.timing).toEqual({ 's/pan': { cpuP95Ms: 8 }, 's/load': { loadMs: 410 } });
    expect(merged.samples).toEqual({
      's/pan': { cpuP95Ms: [9, 7, 8] },
      's/load': { loadMs: [410, 390, 500] },
    });
  });

  it('짝수 번이면 가운데 두 값의 평균이다', () => {
    expect(aggregateRuns([run(6, 400), run(10, 500)]).timing?.['s/pan']).toEqual({ cpuP95Ms: 8 });
  });

  it('결정적 지표가 실행마다 다르면 오류다(결정적이지 않은 시나리오)', () => {
    expect(() => aggregateRuns([run(8, 400), run(8, 400, 4100)])).toThrow(
      /s\/pan.*uploadBytes.*4096.*4100/,
    );
  });

  it('실행이 없으면 오류다', () => {
    expect(() => aggregateRuns([])).toThrow();
  });
});

// SPEC-PLUGIN-002 M3 장식 장면(AC-PLG2-014, design.md §6.4): decor-* 항목은 환경 칸에 없으면 건너뛰고(실패 아님) 이름을 남긴다.
// 칸에 있으면 다른 항목과 같은 규칙이다. 같은 실행 안 비율은 세 번 잰 비율의 가운데 값으로 판정한다
describe('장식 장면 — AC-PLG2-014', () => {
  const decor = [
    entry('decor-5000/plain', { frames: 240 }),
    entry('decor-5000/decorated', { frames: 240 }),
  ];

  it('환경 칸에 없는 decor-* 항목은 건너뛰고 skipped에 남긴다(결정적·시간 모두 실패·경고 아님)', () => {
    const r = compare(
      baseline(),
      current({
        entries: [...baseEntries(), ...decor],
        timing: {
          'tables-10000/panFit': { cpuP95Ms: 8 },
          'tables-10000/load': { loadMs: 400 },
          'decor-5000/plain': { cpuP95Ms: 3 },
          'decor-5000/decorated': { cpuP95Ms: 3.1 },
        },
      }),
      ENV,
    );
    expect(r.ok).toBe(true);
    expect(r.failures).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.skipped).toEqual(['decor-5000/plain', 'decor-5000/decorated']);
  });

  it('환경 칸에 있는 decor-* 항목은 기존 규칙(값이 다르면 실패)이고, decor-가 아닌 새 항목은 여전히 unexpected다', () => {
    const file = baseline();
    const env = file.environments[ENV];
    if (!env) throw new Error('no env');
    const withDecor: BaselineFile = {
      environments: { [ENV]: { ...env, entries: [...baseEntries(), ...decor] } },
    };
    const changed = compare(
      withDecor,
      current({
        entries: [
          ...baseEntries(),
          decor[0] as BaselineEntry,
          entry('decor-5000/decorated', { frames: 240, drawCalls: 6 }),
        ],
      }),
      ENV,
    );
    expect(changed.failures.map((f) => [f.scenario, f.metric, f.kind])).toEqual([
      ['decor-5000/decorated', 'drawCalls', 'changed'],
    ]);
    const other = compare(
      baseline(),
      current({ entries: [...baseEntries(), entry('tables-10000/newThing', { frames: 240 })] }),
      ENV,
    );
    expect(other.failures.map((f) => f.kind)).toEqual(['unexpected']);
    expect(other.skipped).toEqual([]);
  });

  it('decorRatios: 크기마다 실행별 비율과 가운데 값, 1.25 이하면 통과', () => {
    const r = decorRatios(
      {
        'decor-5000/plain': { cpuP95Ms: [2, 2, 2] },
        'decor-5000/decorated': { cpuP95Ms: [2.2, 3, 2.4] },
        'decor-10000/plain': { cpuP95Ms: [4, 4, 4] },
        'decor-10000/decorated': { cpuP95Ms: [6, 5.2, 4.8] },
      },
      [5000, 10000, 20000],
    );
    expect(r.map((x) => x.size)).toEqual([5000, 10000]);
    expect(r[0]?.ratios.map((v) => Math.round(v * 100) / 100)).toEqual([1.1, 1.5, 1.2]);
    expect(r[0]?.median).toBeCloseTo(1.2);
    expect(r[0]?.ok).toBe(true);
    expect(r[1]?.median).toBeCloseTo(1.3);
    expect(r[1]?.ok).toBe(false);
    expect(DECOR_RATIO_LIMIT).toBe(1.25);
  });
});
