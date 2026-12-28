// 성능 페이지 (SPEC-SITE-002 REQ-PERF-001~015, plan.md §D.1·§D.4). 스키마 모양·크기를 고르고 불러오면 벤치마크 데이터를
// 브라우저에서 만들어 위치를 채운 뒤 편집기를 만들고, 이동·확대, 편집, 자동 배치를 공개 API로만 잰다.
// 상태(단추 켜기·탭 숨김·늦은 결과 버리기)는 perf/run-state.ts 세션이, 측정은 perf/runners.ts가 맡는다.
// 데이터 준비는 메인 스레드에서 한다(plan.md R1 측정 결과: 워커 없음, progress.md §E.2 M1).
import { createErd } from '@erd-js/core';
import type { ErdEditor } from '@erd-js/core';
import { createButton, createCheckbox, createRadioGroup } from '../components/controls';
import { createDemoLayout, createStatusLine } from '../components/demo-block';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import type { ThemeName } from '../demos/engine-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';
import {
  PRESETS,
  PROFILES,
  createDatasetSource,
  type BenchmarkProfile,
  type DatasetTimings,
  type Preset,
} from '../perf/dataset';
import { probeEnvironment } from '../perf/environment';
import { METRICS, createRunSession, type Metric, type RunOutcome } from '../perf/run-state';
import {
  createLoadRunner,
  measureRefreshInterval,
  runAutoLayout,
  runEdits,
  runPanZoom,
  type EditTarget,
  type FrameClock,
  type PreparedLoad,
} from '../perf/runners';
import { formatMs, type IntervalStats, type LatencyStats } from '../perf/stats';

/** 결과 표의 줄 */
const ROWS = [
  'prepare',
  'load',
  'lowEnd',
  'pan',
  'zoom',
  'move',
  'addColumn',
  'undo',
  'layout',
] as const;
type Row = (typeof ROWS)[number];

/** 측정마다 채우는 결과 줄 */
const METRIC_ROWS: Readonly<Record<Metric, readonly Row[]>> = {
  panzoom: ['pan', 'zoom'],
  edits: ['move', 'addColumn', 'undo'],
  layout: ['layout'],
};

/** 불러오기 실행기에 넘기는 준비 결과: 위치를 채운 스키마 + 단계별 시간 + 편집 대상(부분 집합의 첫 테이블) */
interface PreparedBenchmark extends PreparedLoad {
  readonly timings: DatasetTimings;
  readonly target: EditTarget | null;
}

const totalMs = (timings: DatasetTimings): number =>
  (timings.generateMs ?? 0) + timings.subsetMs + timings.layoutMs;

const performancePage: PageModule = {
  mount(container, { t, lang }) {
    const count = new Intl.NumberFormat(lang);
    const env = probeEnvironment();
    const source = createDatasetSource();

    // 페이지가 예약한 프레임을 모두 기억해 정리 때 취소한다(정리 뒤에는 어떤 프레임 콜백도 돌지 않는다)
    const frames = new Set<number>();
    const clock: FrameClock = {
      nextFrame: () =>
        new Promise((resolve) => {
          const id = requestAnimationFrame((time) => {
            frames.delete(id);
            resolve(time);
          });
          frames.add(id);
        }),
      now: () => performance.now(),
    };

    const frame = createErdFrame({ label: t('perf.editorLabel'), size: 'panel' });
    const empty = document.createElement('p');
    empty.className = 'frame-empty';
    empty.textContent = t('perf.empty');
    frame.root.append(empty);
    /** 편집기 테마: 페이지 색 계획(밝음·어두움)을 따른다(SPEC-SITE-003 F-06) */
    let theme: ThemeName = 'light';
    /** 불러오기·측정 중에 색 계획이 바뀌어 아직 지금 편집기에 걸지 않았다 */
    let themePending = false;
    // 테마는 편집기를 만들 때 옵션으로만 더한다(그리는 일은 같다). 측정 실행기(perf/runners.ts)는 그대로 둔다
    const loader = createLoadRunner<ErdEditor>({
      createErd: (host, options) => {
        // 새 편집기는 지금 테마로 만들어지므로 미룬 적용은 필요 없다
        themePending = false;
        return createErd(host, { ...options, theme });
      },
      clock,
    });
    const isBusy = (): boolean => ['preparing', 'loading', 'running'].includes(session.state.phase);
    const session = createRunSession(() => syncControls());

    let profile: BenchmarkProfile = 'mixed';
    let preset: Preset = PRESETS[0];
    let lowEnd = false;
    /** 지금 편집기가 불러온 데이터의 편집 대상 */
    let target: EditTarget | null = null;
    /** 마지막으로 잰 화면 갱신 간격(ms). 재는 중이거나 가려진 뒤에는 null */
    let refresh: number | null = null;
    let refreshRun: AbortController | null = null;
    /** 가려졌던 적이 있어 다시 보일 때 화면 갱신 간격을 다시 재야 한다 */
    let refreshStale = false;

    const metricName = (metric: Metric): string => t(`perf.run.${metric}`);
    const ms = (value: number): string => formatMs(value);

    // ── 화면 요소 ──────────────────────────────────────────────────────────────────────────

    const status = createStatusLine();
    status.classList.add('perf-status');
    const setStatus = (text: string): void => {
      status.textContent = text;
    };

    const unavailable = document.createElement('p');
    unavailable.className = 'demo-note perf-unavailable';
    unavailable.textContent = t('perf.unavailable');
    unavailable.hidden = env.webgl2;

    const profileGroup = createRadioGroup<BenchmarkProfile>({
      legend: t('perf.profile.legend'),
      name: 'perf-profile',
      options: PROFILES.map((value) => ({ value, label: t(`perf.profile.${value}`) })),
      value: profile,
      onChange: (value) => {
        profile = value;
      },
    }) as HTMLFieldSetElement;
    const presetGroup = createRadioGroup<`${Preset}`>({
      legend: t('perf.preset.legend'),
      name: 'perf-preset',
      options: PRESETS.map((n) => ({
        value: `${n}`,
        label: fill(t('perf.preset.option'), { count: count.format(n) }),
      })),
      value: `${preset}`,
      onChange: (value) => {
        preset = Number(value) as Preset;
      },
    }) as HTMLFieldSetElement;
    const lowEndBox = createCheckbox({
      label: t('perf.lowEnd.label'),
      checked: lowEnd,
      onChange: (checked) => {
        lowEnd = checked;
      },
    });
    const lowEndInput = lowEndBox.querySelector('input') as HTMLInputElement;
    const loadButton = createButton(t('perf.load.button'), () => void load());
    const runButtons = new Map<Metric, HTMLButtonElement>(
      METRICS.map((metric) => [metric, createButton(metricName(metric), () => void run(metric))]),
    );

    // 결과 표: 줄마다 이름(dt)과 값(dd)
    const resultValues = new Map<Row, HTMLElement>();
    const results = document.createElement('dl');
    results.className = 'perf-table perf-results';
    for (const row of ROWS) {
      const dt = document.createElement('dt');
      dt.textContent = t(`perf.result.${row}`);
      const dd = document.createElement('dd');
      dd.textContent = t('perf.result.notMeasured');
      resultValues.set(row, dd);
      results.append(dt, dd);
    }
    const setRow = (row: Row, text: string): void => {
      (resultValues.get(row) as HTMLElement).textContent = text;
    };
    const setRows = (rows: readonly Row[], text: string): void => {
      for (const row of rows) setRow(row, text);
    };

    // 환경 패널: GPU 이름(탐침 캔버스), 기기 픽셀 비율, 화면 갱신 간격
    const refreshValue = document.createElement('dd');
    const envPanel = document.createElement('dl');
    envPanel.className = 'perf-table perf-env';
    const envRow = (label: string, value: HTMLElement | string): void => {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = typeof value === 'string' ? document.createElement('dd') : value;
      if (typeof value === 'string') dd.textContent = value;
      envPanel.append(dt, dd);
    };
    envRow(t('perf.env.renderer'), env.renderer ?? t('perf.env.unavailable'));
    envRow(t('perf.env.dpr'), String(env.devicePixelRatio));
    envRow(t('perf.env.refresh'), refreshValue);
    const renderRefresh = (): void => {
      refreshValue.textContent =
        refresh === null
          ? t('perf.env.measuring')
          : fill(t('perf.status.milliseconds'), { value: ms(refresh) });
    };

    // ── 단추 상태 ──────────────────────────────────────────────────────────────────────────

    /** 상태 기계가 허락하는 단추만 켠다. WebGL2가 없으면 모두 끈다(REQ-PERF-012), 진행 중에도 모두 끈다(REQ-PERF-013) */
    function syncControls(): void {
      const controls = session.controls();
      const busy = isBusy();
      const canLoad = env.webgl2 && controls.load;
      loadButton.disabled = !canLoad;
      profileGroup.disabled = !canLoad;
      presetGroup.disabled = !canLoad;
      lowEndInput.disabled = !canLoad;
      for (const button of runButtons.values()) button.disabled = !(env.webgl2 && controls.run);
      if (busy) layout.setAttribute('aria-busy', 'true');
      else layout.removeAttribute('aria-busy');
      // 불러오기·측정이 끝나면 그동안 바뀐 색 계획을 건다(재는 구간에 다시 그리기를 넣지 않는다)
      if (!busy && themePending) {
        themePending = false;
        loader.editor?.setTheme(theme);
      }
    }

    /** 색 계획이 바뀌었다: 아무것도 돌지 않으면 바로, 돌고 있으면 끝난 뒤 건다. 다음에 만들 편집기는 새 값으로 만든다 */
    const followTheme = (next: ThemeName): void => {
      theme = next;
      if (isBusy()) themePending = true;
      else loader.editor?.setTheme(next);
    };

    // ── 불러오기 ──────────────────────────────────────────────────────────────────────────

    async function load(): Promise<void> {
      if (!env.webgl2 || !session.dispatch({ type: 'load' })) return;
      const { token } = session.state;
      const { signal } = session;
      const chosen = { profile, preset, lowEnd };
      target = null;
      setRows(['prepare', 'load'], t('perf.result.measuring'));
      setRow('lowEnd', t(chosen.lowEnd ? 'perf.result.lowEndOn' : 'perf.result.lowEndOff'));
      setRows(['pan', 'zoom', 'move', 'addColumn', 'undo', 'layout'], t('perf.result.notMeasured'));
      setStatus(fill(t('perf.status.preparing'), { count: count.format(chosen.preset) }));
      // 준비는 동기로 메인 스레드를 막는다: 바쁨 표시가 먼저 그려지도록 두 프레임 기다린 뒤 시작한다(plan.md R1)
      await clock.nextFrame();
      await clock.nextFrame();
      if (signal.aborted) return;
      try {
        const outcome = await loader.load<PreparedBenchmark>({
          host: frame.host,
          lowEnd: chosen.lowEnd,
          signal,
          prepare: () => {
            const { schema, timings } = source.prepare(chosen.profile, chosen.preset);
            // 준비가 메인 스레드를 막는 동안 온 visibilitychange는 아직 처리되지 않았다: 돌아온 직후 직접 본다(plan.md §D.1)
            if (document.visibilityState === 'hidden') onVisibility();
            if (session.dispatch({ type: 'prepared', token }))
              setStatus(fill(t('perf.status.loading'), { count: count.format(chosen.preset) }));
            const first = schema.tables[0];
            return {
              schema,
              timings,
              prepareMs: totalMs(timings),
              target: first?.position ? { tableId: first.id, position: first.position } : null,
            };
          },
        });
        if (outcome.kind !== 'done' || !session.dispatch({ type: 'loaded', token })) return;
        const { timings } = outcome.prepared;
        target = outcome.prepared.target;
        setRow(
          'prepare',
          fill(t('perf.result.prepareValue'), {
            total: ms(outcome.prepareMs),
            generate:
              timings.generateMs === null
                ? t('perf.status.reused')
                : fill(t('perf.status.milliseconds'), { value: ms(timings.generateMs) }),
            subset: ms(timings.subsetMs),
            layout: ms(timings.layoutMs),
          }),
        );
        setRow('load', fill(t('perf.status.milliseconds'), { value: ms(outcome.loadMs) }));
        setStatus(fill(t('perf.status.loaded'), { count: count.format(chosen.preset) }));
      } catch (error) {
        if (!session.dispatch({ type: 'loadFailed', token })) return;
        setRows(['prepare', 'load'], t('perf.result.notMeasured'));
        setStatus(fill(t('perf.status.loadFailed'), { message: String(error) }));
      }
    }

    // ── 측정 ──────────────────────────────────────────────────────────────────────────────

    /** 끝난 측정: 상태 기계에 알릴 결과와, 받아들여졌을 때만 화면에 보일 내용 */
    interface Measured {
      readonly outcome: RunOutcome;
      readonly show: () => void;
    }
    /** 실패한 측정. 편집 거부는 적용한 편집을 되돌렸다고 알리고, 그 밖의 오류는 오류 이름만 알린다 */
    const failed = (metric: Metric, code: string, rejected: boolean): Measured => ({
      outcome: 'failed',
      show: () => {
        setRows(METRIC_ROWS[metric], fill(t('perf.result.failed'), { code }));
        const message = rejected ? 'perf.status.runFailed' : 'perf.status.runError';
        setStatus(fill(t(message), { metric: metricName(metric), code }));
      },
    });
    const done = (metric: Metric, fillRows: () => void): Measured => ({
      outcome: 'done',
      show: () => {
        fillRows();
        setStatus(fill(t('perf.status.finished'), { metric: metricName(metric) }));
      },
    });

    /** 측정 하나를 돌린다. 취소(숨김·정리)는 null: 결과를 내지 않는다 */
    async function measure(
      metric: Metric,
      editor: ErdEditor,
      signal: AbortSignal,
    ): Promise<Measured | null> {
      const timing = { clock, signal };
      if (metric === 'panzoom') {
        const outcome = await runPanZoom(editor, {
          ...timing,
          width: frame.host.clientWidth,
          height: frame.host.clientHeight,
          reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        });
        if (outcome.kind !== 'done') return null;
        return done(metric, () => {
          setRow('pan', frameText(outcome.pan));
          setRow('zoom', frameText(outcome.zoom));
        });
      }
      if (metric === 'edits') {
        if (!target) return failed(metric, 'NO_TABLE', false);
        const outcome = await runEdits(editor, target, timing);
        if (outcome.kind === 'cancelled') return null;
        if (outcome.kind === 'failed') return failed(metric, outcome.code, true);
        return done(metric, () => {
          setRow('move', latencyText(outcome.move));
          setRow('addColumn', latencyText(outcome.addColumn));
          setRow('undo', latencyText(outcome.undo));
        });
      }
      const outcome = await runAutoLayout(editor, timing);
      if (outcome.kind === 'cancelled') return null;
      if (outcome.kind === 'timedout') {
        return {
          outcome: 'timedout',
          show: () => {
            setRow('layout', t('perf.result.timedOut'));
            setStatus(t('perf.status.timedOut'));
          },
        };
      }
      return done(metric, () =>
        setRow('layout', fill(t('perf.status.milliseconds'), { value: ms(outcome.ms) })),
      );
    }

    async function run(metric: Metric): Promise<void> {
      const editor = loader.editor;
      if (!env.webgl2 || !editor || !session.dispatch({ type: 'run', metric })) return;
      const { token } = session.state;
      const { signal } = session;
      setRows(METRIC_ROWS[metric], t('perf.result.measuring'));
      setStatus(fill(t('perf.status.running'), { metric: metricName(metric) }));
      let measured: Measured | null;
      try {
        measured = await measure(metric, editor, signal);
      } catch (error) {
        measured = failed(metric, error instanceof Error ? error.name : 'ERROR', false);
      }
      // 취소된 측정과 늦게 끝난 측정은 버린다: 숨김이면 이미 무효로 보였고, 정리면 아무것도 하지 않는다
      if (measured && session.dispatch({ type: 'finish', token, outcome: measured.outcome }))
        measured.show();
    }

    const frameText = (stats: IntervalStats): string =>
      fill(t('perf.result.frames'), {
        mean: ms(stats.mean),
        p95: ms(stats.p95),
        fps: ms(stats.fps),
        refresh: refresh === null ? '—' : ms(refresh),
      });
    const latencyText = (stats: LatencyStats): string =>
      fill(t('perf.result.latency'), { mean: ms(stats.mean), p95: ms(stats.p95) });

    // ── 화면 갱신 간격과 탭 숨김 ────────────────────────────────────────────────────────────

    /** 쉬는 프레임으로 화면 갱신 간격을 잰다. 가려지면 멈추고, 다시 보일 때 처음부터 잰다 */
    const sampleRefresh = (): void => {
      refreshRun?.abort();
      const controller = new AbortController();
      refreshRun = controller;
      refresh = null;
      refreshStale = false;
      renderRefresh();
      void measureRefreshInterval({ clock, signal: controller.signal }).then((value) => {
        if (controller.signal.aborted || value === null) return;
        refresh = value;
        renderRefresh();
      });
    };

    /** 가려지면 진행 중인 불러오기·측정을 무효로 하고 숫자 대신 무효를 보인다(REQ-PERF-014) */
    function onVisibility(): void {
      if (document.visibilityState !== 'hidden') {
        if (refreshStale) sampleRefresh();
        return;
      }
      refreshRun?.abort();
      refreshStale = true;
      const { phase, metric } = session.state;
      if (!session.dispatch({ type: 'hidden' })) return;
      if (metric !== null && phase === 'running') {
        setRows(METRIC_ROWS[metric], t('perf.result.invalidated'));
        setStatus(fill(t('perf.status.runInvalidated'), { metric: metricName(metric) }));
      } else {
        setRows(['prepare', 'load'], t('perf.result.invalidated'));
        setStatus(t('perf.status.loadInvalidated'));
      }
    }
    document.addEventListener('visibilitychange', onVisibility);

    // ── 배치 ──────────────────────────────────────────────────────────────────────────────

    const section = (id: string, title: string, ...children: HTMLElement[]): HTMLElement => {
      const element = document.createElement('section');
      element.className = 'demo-block';
      element.setAttribute('aria-labelledby', id);
      const heading = document.createElement('h2');
      heading.id = id;
      heading.textContent = title;
      element.append(heading, ...children);
      return element;
    };
    const paragraph = (className: string, text: string): HTMLParagraphElement => {
      const p = document.createElement('p');
      p.className = className;
      p.textContent = text;
      return p;
    };
    const controls = (...children: HTMLElement[]): HTMLElement => {
      const bar = document.createElement('div');
      bar.className = 'demo-controls';
      bar.append(...children);
      return bar;
    };

    const approximation = paragraph('perf-approximation', t('perf.results.approximation'));
    const layout = createDemoLayout(
      [frame.root],
      [
        section(
          'perf-data',
          t('perf.data.title'),
          paragraph('demo-block-text', t('perf.data.description')),
          unavailable,
          controls(profileGroup, presetGroup),
          controls(lowEndBox, loadButton),
          status,
        ),
        section(
          'perf-run',
          t('perf.run.title'),
          paragraph('demo-block-text', t('perf.run.description')),
          controls(...runButtons.values()),
        ),
        section(
          'perf-results',
          t('perf.results.title'),
          approximation,
          results,
          paragraph('demo-hint', t('perf.result.layoutNote')),
        ),
        section('perf-env', t('perf.env.title'), envPanel),
        section(
          'perf-method',
          t('perf.method.title'),
          paragraph('demo-block-text perf-method', t('perf.method.text')),
        ),
      ],
    );

    layout.classList.add('perf-layout');
    container.append(
      createPageHead({
        title: t('page.performance.title'),
        description: t('page.performance.description'),
      }),
      paragraph('demo-note perf-disclaimer', t('perf.disclaimer')),
      layout,
    );

    const stopTheme = THEME_DEMOS.follow.run({ setTheme: followTheme });
    syncControls();
    renderRefresh();
    if (document.visibilityState === 'hidden') refreshStale = true;
    else sampleRefresh();

    // @MX:WARN: [AUTO] 정리 — 편집기를 한 번 해제하고, 정리 뒤 끝나는 준비·측정 결과는 버린다(세션 dispose가 신호를 끊는다).
    // @MX:REASON: 해제를 빠뜨리면 WebGL 컨텍스트가 새어 브라우저 한도(8~16개)를 넘는다(plan.md R7). 남은 프레임·리스너는 정리 뒤 페이지를 건드린다(REQ-PERF-015).
    return () => {
      stopTheme();
      session.dispose();
      loader.dispose();
      refreshRun?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      for (const id of frames) cancelAnimationFrame(id);
      frames.clear();
      // 보관한 1만 개 스키마도 놓아 준다
      source.clear();
    };
  },
};

export default performancePage;
